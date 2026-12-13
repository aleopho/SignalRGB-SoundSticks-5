import json,os
import sys,asyncio,time,logging
from pathlib import Path
from logging.handlers import RotatingFileHandler
root=Path(__file__).resolve().parent
sys.path.insert(0,str(root/"ble"))
from bleak import BleakClient,BleakScanner
logging.basicConfig(level=logging.INFO,handlers=[RotatingFileHandler(root/"bridge.log",maxBytes=100000,backupCount=1)],format="%(asctime)s %(message)s")
N="65786365-6c70-6f69-6e74-2e636f6d0001"
W=N[:-1]+"2"
names=["Adaptive","Smooth","Performance","Native Hybrid"]
def status(state,canvas,**extra):
    data=dict(time=time.time(),state=state,mode=names[canvas.mode],cap=canvas.cap,
              floor=canvas.floor,window=canvas.window,rgb=canvas.rgb.hex() if canvas.rgb else "",**extra)
    try:
        tmp=root/"status.tmp"
        tmp.write_text(json.dumps(data))
        os.replace(tmp,root/"status.json")
    except OSError:pass

class Canvas(asyncio.DatagramProtocol):
    changed=None
    rgb=None
    tone=None
    seen=0
    fire=True
    cap=100
    baseline=None
    window=2
    floor=1
    mode=0
    confirmed=None
    stamp=None
    samples=0
    distinct=0
    def datagram_received(self,data,addr):
        if addr[0]=="127.0.0.1" and len(data) in (6,8,11,13,17) and data[:3]==b"HK5":
            self.stamp=int.from_bytes(data[13:17],"little") if len(data)==17 else None
            self.samples+=1
            self.distinct+=self.rgb!=data[3:6]
            self.rgb=data[3:6]
            self.tone=data[8:11] if len(data)>=11 else None
            if len(data)>=8:self.fire,self.cap=bool(data[6]),min(100,max(1,data[7]))
            self.floor=min(self.cap,max(1,data[11])) if len(data)>=13 else 1
            self.mode=data[12] if len(data)>=13 and data[12]<4 else 0
            self.changed.set()
            self.seen=time.monotonic()
    def active(self):
        return time.monotonic()-self.seen<2 and self.rgb is not None
async def stream(canvas):
    status("Suche",canvas)
    d=await BleakScanner.find_device_by_filter(lambda d,a:(a.local_name or d.name)=="SoundSticks 5",timeout=12)
    if not canvas.active():return
    if not d:raise RuntimeError("Not visible")
    async with BleakClient(d,timeout=20,winrt={"use_cached_services":False}) as c:
        logging.info("GATT writable %s",[(ch.uuid,ch.properties) for service in c.services for ch in service.characteristics if any("write" in x for x in ch.properties)])
        ack=asyncio.Event()
        inflight=[]
        ages=[]
        latencies=[]
        received=[]
        recent=[]
        info=asyncio.Event()
        values={}
        latency=30.0
        next_frame=0.0
        last_report=0.0
        def notify(_,data):
            nonlocal latency
            if data==bytes.fromhex("aa00023300") and inflight:
                stamp=time.monotonic()
                latencies.append(round((stamp-inflight.pop(0))*1000))
                latency+=.15*(latencies[-1]-latency)
                received.append(stamp)
                recent.append(stamp)
                del recent[:-120]
                ack.set()
            if data[:2]!=b"\xaa\x32":return
            full=False
            i=4
            while i+2<=len(data):
                k,l=data[i:i+2]
                v=bytes(data[i+2:i+2+l])
                i+=2+l
                if not canvas.confirmed:logging.info("Status field %02x length=%d%s",k,l," "+v.hex() if k in (79,84,69) else "")
                if k==69 and l==1:values["level"]=v[0]
                if k==84 and len(v)==5 and 16<=v[0]<=21:
                    values[v[0]]=v[1:]
                    if v[0]==21:full=True
                if k in (153,79) and l==1:values[k]=v[0]
            if full:info.set()
        await c.start_notify(N,notify)
        async def read():
            info.clear()
            await c.write_gatt_char(W,bytes.fromhex("aa310100"),response=True)
            await asyncio.wait_for(info.wait(),3)
        await read()
        if values.get(79) not in (20,21) or values[21][0]!=192 or values.get(153)!=1:
            status("Licht aus oder anderes Profil",canvas)
            logging.info("Waiting for Fireplace or static lighting")
            return
        if not canvas.active():return
        if canvas.baseline is None:
            canvas.baseline=(values[21][1:],values[79],values["level"])
        original,initial,ceiling=canvas.baseline
        mode=values[79]
        if ceiling<1: return
        fast="write-without-response" in c.services.get_characteristic(W).properties
        async def drain(limit=0):
            while len(inflight)>limit:
                ack.clear()
                try:
                    await asyncio.wait_for(ack.wait(),.35)
                except asyncio.TimeoutError:
                    canvas.window=1
                    logging.warning("Missing acknowledgement, returning to serial mode")
                    raise
        async def send(payload):
            serial=not fast or payload[0]==79 or canvas.window==1
            await drain(0 if serial else 1)
            msg=bytes([170,51,len(payload)+1,0])+payload
            inflight.append(time.monotonic())
            try:
                await c.write_gatt_char(W,msg,response=serial)
                if serial:await drain()
            except Exception:
                canvas.window=1
                raise
        async def hue(rgb):
            await send(bytes.fromhex("540515c0")+rgb)
        async def dim(level):
            await send(bytes([69,1,level]))
        async def select(new):
            nonlocal mode
            await send(bytes([79,1,new]))
            await asyncio.sleep(.075)
            await read()
            if values[79]!=new:raise RuntimeError("Profile change unconfirmed")
            mode=new
            logging.info("Confirmed profile %02x",mode)
        last_hue=values[21][1:]
        last_level=None
        pending=None
        since=time.monotonic()
        combined=canvas.confirmed is not False
        verified=canvas.confirmed is not None
        hues=0
        pairs=0
        frames=0
        logging.info("Connected profile=%02x brightness=%d",mode,ceiling)
        try:
            while canvas.active() and c.is_connected and values.get(153)==1 and values.get(79)==mode:
                try:await asyncio.wait_for(canvas.changed.wait(),1)
                except asyncio.TimeoutError:continue
                # Never queue old colors. Sample the latest datagram after waiting.
                # SignalRGB already paces the stream. Only limit bursts and congested links.
                period=.005 if latency<36 else min(.04,latency*.00036)
                pause=next_frame-time.monotonic()
                if pause>.001:await asyncio.sleep(pause)
                await drain(canvas.window-1)
                if not canvas.active():break
                next_frame=time.monotonic()+period
                canvas.changed.clear()
                raw=canvas.rgb
                peak=max(raw)
                level=max(canvas.floor,round(canvas.cap*peak/255))
                rgb=canvas.tone or (bytes(round(x*255/peak) for x in raw) if peak>2 else last_hue)
                want=profile(raw,mode) if canvas.fire and canvas.mode!=2 else 21
                # Fade to the new hue while waiting for a stable orange.
                if canvas.mode==3 and canvas.fire and peak>=8 and raw[0]>raw[1]>raw[2]:
                    if .06<=(raw[1]-raw[2])/(raw[0]-raw[2])<=.81 and raw[2]<raw[0]*.35:want=20
                now=time.monotonic()
                if want==mode:
                    pending=None
                elif pending!=want:
                    pending=want
                    began=now
                elif now-began>=((.06 if want==20 else .17) if canvas.mode==3 else (.12 if want==20 else .10)):
                    await select(want)
                    last_level=None
                    last_hue=values[21][1:]
                    pending=None
                    continue
                change=mode==21 and peak>2 and max(abs(a-b) for a,b in zip(rgb,last_hue))!=0
                bright=level!=last_level
                if (change or bright) and canvas.stamp is not None:
                    age=(int(time.time()*1000)-canvas.stamp)&0xffffffff
                    if age<2000:ages.append(age)
                if change and bright and combined:
                    await send(bytes.fromhex("540515c0")+rgb+bytes([69,1,level]))
                    pairs+=1
                    if not verified:
                        await drain()
                        await asyncio.sleep(.15)
                        await read()
                        combined=values[21][1:]==rgb and abs(values["level"]-level)<=2
                        verified=True
                        canvas.confirmed=combined
                        if not combined:canvas.window=1
                        logging.info("Combined=%s expected=%s/%d read=%s/%d",combined,rgb.hex(),level,values[21][1:].hex(),values["level"])
                if not (change and bright and combined):
                    if change:await hue(rgb)
                    if bright:await dim(level)
                if change:
                    last_hue=rgb
                    hues+=1
                if bright:last_level=level
                if change or bright:
                    frames+=1
                if now-last_report>=1:
                    status("Verbunden",canvas,profile=mode,level=level,ms=round(latency),
                           rate=sum(t>now-1 for t in recent),pending=len(inflight),tone=last_hue.hex())
                    last_report=now
                if now-since>=6:
                    latencies.sort()
                    gaps=sorted(round((b-a)*1000) for a,b in zip(received,received[1:]))
                    logging.info("samples=%d distinct=%d frames=%d window=%d ack/s=%.1f median_ms=%d gap50=%d gap95=%d outstanding=%d profile=%02x",canvas.samples,canvas.distinct,frames,canvas.window,len(received)/(now-since),latencies[len(latencies)//2] if latencies else 0,gaps[len(gaps)//2] if gaps else 0,gaps[int(len(gaps)*.95)] if gaps else 0,len(inflight),mode)
                    canvas.samples=canvas.distinct=0
                    if ages:
                        ages.sort()
                        logging.info("render_to_dispatch_ms median=%d p95=%d",ages[len(ages)//2],ages[int(.95*len(ages))])
                        ages.clear()
                    latencies.clear()
                    received.clear()
                    since=now
                    frames=pairs=hues=0
        finally:
            if c.is_connected and values.get(79)==mode and values.get(153)==1:
                await drain()
                if last_hue!=original:await hue(original)
                if mode!=initial:await select(initial)
                await dim(ceiling)
                await drain()
                canvas.baseline=None
                logging.info("Restored")
                status("Freigegeben",canvas)
            elif c.is_connected:
                canvas.baseline=None
def profile(raw,mode):
    r,g,b=raw
    if max(raw)<8:return mode
    if not r>g>b:return 21
    ratio=(g-b)/(r-b)
    lo,hi,white=(.05,.82,.38) if mode==20 else (.08,.74,.28)
    return 20 if lo<=ratio<=hi and b<=r*white else 21
async def main():
    canvas=Canvas()
    canvas.changed=asyncio.Event()
    transport,_=await asyncio.get_running_loop().create_datagram_endpoint(lambda:canvas,local_addr=("127.0.0.1",49651))
    while True:
        while not canvas.active():
            status("Freigegeben",canvas)
            await asyncio.sleep(1)
        try:await stream(canvas)
        except Exception as e:
            logging.warning("%r",e)
            status("Neuverbindung",canvas)
        await asyncio.sleep(3 if canvas.active() else .3)
if __name__=="__main__":asyncio.run(main())
