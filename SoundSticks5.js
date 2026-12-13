import udp from "@SignalRGB/udp";
export function Name(){return "Harman Kardon SoundSticks 5";}
export function Publisher(){return "Local";}
export function Type(){return "network";}
export function Version(){return "2.0.4";}
export function Size(){return [3,1];}
export function LedNames(){return ["Links","Subwoofer","Rechts"];}
export function LedPositions(){return [[0,0],[1,0],[2,0]];}
export function DefaultPosition(){return [160,80];}
export function DefaultScale(){return 15;}
export function DiscoveryService(){
 const hk={id:"hkss5local",name:"Harman Kardon SoundSticks 5",ip:"127.0.0.1",port:49651,connected:true};
 let announced=false;
 this.Initialize=function(){service.addController(hk);};
 this.Update=function(){if(!announced){service.announceController(hk);announced=true;}};
}
export function ControllableParameters(){
 const combo=(property,label,values,d)=>({property,label,values,type:"combobox",group:"lighting",default:d});
 const flag=(property,label,d,group="settings")=>({property,label,type:"boolean",group,default:String(d)});
 const num=(property,label,min,max,d,group="settings")=>({property,label,type:"number",min:String(min),max:String(max),default:String(d),group});
 return [
  combo("HKMode","Wiedergabe",["Adaptive","Smooth","Performance","Native Hybrid"],"Adaptive"),
  combo("HKZone","Farbquelle",["Mix","Mitte","Links","Rechts","Dominant"],"Mix"),
  num("SmoothMs","Glättung (ms)",0,250,45,"lighting"),
  num("MaxLight","Maximale Helligkeit (%)",1,100,100,"lighting"),
  num("HKFloor","Mindesthelligkeit (%)",1,100,1,"lighting"),
  flag("UseFire","Kaminfeuer bei Orange",true,"lighting"),
  flag("HKNight","Nachtmodus",false,"lighting"),
  num("HKNightCap","Nachtlimit (%)",1,100,20,"lighting"),
  flag("ReleaseBLE","Bluetooth für HK One freigeben",false),
  flag("HKIdle","Bei 30 s Schwarz freigeben",false),
  combo("SendHz","Bluetooth-Takt (Hz)",["12","20","30","60"],"60"),
  num("HKSat","Sättigung (%)",0,160,100),
  num("HKGamma","Gamma (100 = neutral)",50,220,100),
  num("HKRed","Weißabgleich · Rot (%)",50,150,100),
  num("HKGreen","Weißabgleich · Grün (%)",50,150,100),
  num("HKBlue","Weißabgleich · Blau (%)",50,150,100),
  num("HKHueR","Farbton · Rot (50 = neutral)",0,100,50),
  num("HKHueO","Farbton · Orange (50 = neutral)",0,100,50),
  num("HKHueG","Farbton · Grün (50 = neutral)",0,100,50),
  num("HKHueB","Farbton · Blau (50 = neutral)",0,100,50),
  num("HKHueV","Farbton · Violett (50 = neutral)",0,100,50)
 ];
}
const clip=(x,lo=0,hi=255)=>Math.max(lo,Math.min(hi,x));
function source(points,choice){
 const pick=["Links","Mitte","Rechts"].indexOf(choice);
 if(pick>=0)return points[pick];
 const p=points.map(v=>Math.max(...v));
 const strongest=p[1]>=Math.max(p[0],p[2])?1:p[0]>p[2]?0:2;
 if(choice==="Dominant")return points[strongest];
 // The center has twice the weight. Use RMS intensity so narrow highlights survive.
 const weights=[1,2,1];
 const peak=Math.sqrt(p.reduce((a,x,i)=>a+x*x*weights[i],0)/4);
 if(!peak)return [0,0,0];
 const mix=[0,1,2].map(j=>points.reduce((a,v,i)=>a+v[j]*weights[i]*p[i],0));
 const max=Math.max(...mix);
 // Preserve saturation lost to cancellation between different canvas hues.
 const low=Math.min(...mix),span=max-low;
 const sum=p.reduce((a,x,i)=>a+x*x*weights[i],0);
 const sat=points.reduce((a,v,i)=>a+(p[i]-Math.min(...v))*p[i]*weights[i],0)/sum;
 const ref=span<max*.08?points[strongest]:mix;
 const hi=Math.max(...ref),range=hi-Math.min(...ref);
 return ref.map(x=>Math.round(peak*(1-sat*(hi-x)/Math.max(1,range))));
}
function adjust(c,sat,gamma,gain,offsets){
 const top=Math.max(...c),low=Math.min(...c),range=top-low;
 if(!top)return [0,0,0];
 let v=c;
 if(range && (sat!==100 || offsets.some(x=>x!==50))){
  const [r,g,b]=c;
  let h=(60*(r===top?(g-b)/range:g===top?2+(b-r)/range:4+(r-g)/range)+360)%360;
  const knots=[0,30,120,240,285,360];
  let j=0;
  while(h>knots[j+1])j++;
  const f=(h-knots[j])/(knots[j+1]-knots[j]);
  const offset=(offsets[j]-50)*(1-f)+(offsets[(j+1)%5]-50)*f;
  h=(h+360+offset*.4)%360;
  const chroma=Math.min(top,range*sat/100);
  v=[5,3,1].map(n=>{const k=(n+h/60)%6;return top-chroma*clip(Math.min(k,4-k),0,1);});
 }
 const scale=Math.pow(top/255,gamma/100-1);
 return v.map((x,i)=>Math.round(clip(x*gain[i]*scale/100)));
}
let blackSince=0,lastInput=null,motion=0;
function timing(c,dt,mode,ms){
 const speed=lastInput && dt<400?Math.max(...c.map((v,i)=>Math.abs(v-lastInput[i])))/Math.max(1,dt):0;
 lastInput=c;
 motion=dt>400?0:motion+(speed-motion)*(1-Math.exp(-dt/65));
 if(!ms)return 0;
 if(mode==="Performance")return ms*.37;
 if(mode==="Smooth")return ms*1.65;
 return ms*(.56-.17*clip(motion/1.5,0,1));
}
let nextSend=0;
let sock,last=0,level=0,stage=0,held=null;
let huePos=0,hueStage=0,saturation=0,satStage=0,whiteAge=0;
export function Initialize(){
 sock=udp.createSocket();
 device.setFrameRateTarget(60);
 device.setName(Name());

}
let priorColor=null, priorSpeed=[0,0,0];
function track(c,dt,enabled){
 const speed=c.map((v,i)=>priorColor && dt<=40 ? (v-priorColor[i])/dt : 0);
 const out=c.map((v,i)=>{
  const d=speed[i],prev=priorSpeed[i];
  if(!enabled || d*prev<=0 || Math.abs(d-prev)>.32 || Math.abs(d)>1.4)return v;
  // Only compensate persistent motion, never a single step.
  return clip(v+clip(14*Math.sign(d)*Math.min(Math.abs(d),Math.abs(prev)),-10,10));
 });
 priorColor=c;priorSpeed=speed;
 return out;
}
function smooth(c,dt,ms,fast){
 const peak=Math.max(...c),range=peak-Math.min(...c);
 const reset=!held || dt>400 || !ms;
 const sat=peak?range/peak:saturation;
 // Reject isolated white samples before they affect either brightness or hue.
 if(!reset && level>5 && saturation>.42 && sat<.20 && peak>=14){
  whiteAge+=Math.min(dt,25);
  if(whiteAge<48)return held.map(x=>Math.round(x*level/255));
 }else whiteAge=0;
 const t=Math.min(dt,32);
 const a=reset?1:1-Math.exp(-t/(ms*(fast ? .56:.76)));
 stage+=a*(peak-stage);
 level+=a*(stage-level);
 if(reset || peak>=8 || level<3){
  const [r,g,b]=c;
  let h=range?60*(r===peak?(g-b)/range:g===peak?2+(b-r)/range:4+(r-g)/range):hueStage;
  const delta=((h-hueStage)%360+540)%360-180;
  if(reset || saturation<.025 || level<3)huePos=hueStage=h;
  else {
   const limit=1800*t/Math.max(45,ms);
   hueStage+=clip(a*delta,-limit/10,limit/10);
   huePos+=a*(hueStage-huePos);
  }
  satStage+=a*(sat-satStage);
  saturation+=a*(satStage-saturation);
 }
 const h=(huePos%360+360)%360;
 held=[5,3,1].map(n=>{const k=(n+h/60)%6;return 255*(1-saturation*clip(Math.min(k,4-k),0,1));});
 return held.map(x=>Math.round(x*level/255));
}
export function Render(){
 if(typeof ReleaseBLE!=="undefined" && ReleaseBLE===true)return;
 const now=Date.now(),dt=now-last;
 if(dt<5)return;
 last=now;
 const mode=typeof HKMode==="undefined"?"Adaptive":HKMode;
 const choice=typeof HKZone==="undefined"?"Mix":HKZone;
 const points=[0,1,2].map(x=>{const c=device.color(x,0);return [c[0],c[1],c[2]];});
 const sample=source(points,choice);
 if(Math.max(...sample)>0)blackSince=0;
 else if(!blackSince)blackSince=now;
 if(typeof HKIdle!=="undefined" && HKIdle && blackSince && now-blackSince>=30000){last=0;return;}
 const gain=[typeof HKRed==="undefined"?100:+HKRed,typeof HKGreen==="undefined"?100:+HKGreen,typeof HKBlue==="undefined"?100:+HKBlue];
 const shifts=[typeof HKHueR==="undefined"?50:+HKHueR,typeof HKHueO==="undefined"?50:+HKHueO,typeof HKHueG==="undefined"?50:+HKHueG,typeof HKHueB==="undefined"?50:+HKHueB,typeof HKHueV==="undefined"?50:+HKHueV];
 const calibrated=adjust(sample,typeof HKSat==="undefined"?100:+HKSat,typeof HKGamma==="undefined"?100:+HKGamma,gain,shifts);
 const ms=timing(calibrated,dt,mode,typeof SmoothMs==="undefined"?45:+SmoothMs);
 const fast=mode==='Adaptive' && ms>0 && ms<30;
 const c=smooth(track(calibrated,dt,fast),dt,ms,fast);
 const fire=(typeof UseFire==="undefined" || UseFire!==false) &&
  (mode==="Native Hybrid" || (calibrated[0]>calibrated[1] && calibrated[1]>calibrated[2] && calibrated[2]<calibrated[0]*.38));
 let cap=typeof MaxLight==="undefined"?100:clip(+MaxLight,1,100);
 if(typeof HKNight!=="undefined" && HKNight)cap=Math.min(cap,typeof HKNightCap==="undefined"?20:clip(+HKNightCap,1,100));
 const floor=typeof HKFloor==="undefined"?1:clip(+HKFloor,1,cap);
 const hz=typeof SendHz==="undefined"?60:(Number(SendHz)||60);
 if(hz<60 && now<nextSend-4)return;
 nextSend=(now-nextSend>12?now:nextSend)+1000/hz;
 const m=Math.max(0,["Adaptive","Smooth","Performance","Native Hybrid"].indexOf(mode));
 sock.write([72,75,53,...c,fire?1:0,cap,...held.map(Math.round),floor,m,now&255,(now>>>8)&255,(now>>>16)&255,now>>>24],"127.0.0.1",49651);
}
export function Shutdown(){if(sock)sock.close();}
