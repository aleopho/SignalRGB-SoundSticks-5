import tkinter as tk
from pathlib import Path
import json,time,os,sys
path=Path(os.environ['LOCALAPPDATA'])/'SoundSticksSignalRGB'/'status.json'
app=tk.Tk()
app.title('SoundSticks 5   •   Bluetooth')
app.configure(bg='#10151f')
app.resizable(False,False)
def label(txt,size,col,row,colnum=0,span=2):
    item=tk.Label(app,text=txt,font=('Segoe UI',size),bg='#10151f',fg=col,anchor='w',justify='left')
    item.grid(row=row,column=colnum,columnspan=span,sticky='ew',padx=20,pady=4)
    return item
label('HARMAN KARDON    /    SOUNDSTICKS 5',10,'#9dacbf',0)
state=label('',19,'#70ddc6',1)
detail=label('',11,'#ebeff6',2)
bar=tk.Canvas(app,width=390,height=12,bg='#273244',highlightthickness=0)
bar.grid(row=3,columnspan=2,padx=20,pady=14)
boxes=[]
for i,title in enumerate(['Bestätigungen/s','Antwortzeit','Helligkeit','Farbwert']):
    label(title,10,'#aab8cf',4+2*(i//2),i%2,1)
    boxes.append(label('–',17,'#ffffff',5+2*(i//2),i%2,1))
label('Bluetooth-Rückmeldungen sind keine sichtbaren FPS.',9,'#aab8cf',8)
label('SignalRGB  ·  SoundSticks 5  ·  Version 2.0',9,'#90a5bb',9)
def update():
    try:d=json.loads(path.read_text())
    except (ValueError,OSError):d={}
    active=time.time()-d.get('time',0)<5
    ok=active and d.get('state')=='Verbunden'
    state.config(text=d['state'] if active else 'Keine aktuellen Daten',fg='#70ddc6' if ok else '#efc887')
    detail.config(text=(d['mode']+'   /   '+('Kaminfeuer' if d.get('profile')==20 else 'RGB')+'   /   Limit '+str(d['cap'])+' %') if ok else 'Bluetooth-Status der lokalen Brücke')
    bar.delete('all')
    values=['–']*4
    if ok:
        values=[str(d['rate']),str(d['ms'])+' ms',str(d['level'])+' %','#'+d['rgb'].upper()]
        bar.create_rectangle(0,0,390,12,fill=values[3],outline='')
    for box,v in zip(boxes,values):box.config(text=v)
    app.after(800,update)
update()
if '--test' in sys.argv:app.withdraw();app.after(100,app.destroy)
app.mainloop()
