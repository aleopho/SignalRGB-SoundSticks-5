const fs=require('fs'), assert=require('assert'),vm=require('vm');
const src=fs.readFileSync('SoundSticks5.js','utf8').replace(/^import .*$/m,'').replaceAll('export ','');
let time=10000,packets=[],input=[[255,0,0],[0,255,0],[0,0,255]];
const env={device:{color:x=>input[x],setFrameRateTarget(){},setName(){},setImageFromBase64(s){assert(s.startsWith('iVBOR'))}},Date:{now:()=>time},udp:{createSocket:()=>({write:p=>packets.push(p),close(){}})}};
vm.createContext(env);vm.runInContext(src,env);env.Initialize();
for(const p of env.ControllableParameters())env[p.property]=p.type==='boolean'?p.default==='true':p.type==='number'?+p.default:p.default;
function render(){time+=17;env.Render();return packets.at(-1)}
assert.deepEqual(env.source(input,'Mix'),[0,255,0]);
for(let i=0;i<3;i++)assert.deepEqual(env.source(input,['Links','Mitte','Rechts'][i]),input[i]);
for(let i=0;i<256;i++){
 const c=[i,255-i,60];assert.deepEqual(env.adjust(c,100,100,[100,100,100],[50,50,50,50,50]),c);
 assert.deepEqual(env.source([c,c,c],'Mix'),c)
}
for(const mode of ['Performance','Adaptive','Smooth','Native Hybrid']){
 env.HKMode=mode;time+=1000;
 for(let i=0;i<1000;i++){
 input=input.map(()=>Array.from({length:3},()=>Math.random()*256|0));
 let p=render();assert(p.length===17 && p.every(x=>Number.isInteger(x)&&x>=0&&x<256))
 }
}
env.HKNight=true;env.HKFloor=80;assert.equal(render()[7],20);assert.equal(render()[11],20);
env.ReleaseBLE=true;let n=packets.length;render();assert.equal(n,packets.length);
env.ReleaseBLE=false;env.HKIdle=true;input=input.map(()=>[0,0,0]);render();time+=31000;n=packets.length;render();assert.equal(n,packets.length)
input=input.map(()=>[100,200,30]);render();assert(packets.length>n)
console.log('OK: 4000 frames, zones, neutral calibration, night cap, release, wake')

env.HKMode='Adaptive';env.HKNight=false;env.HKFloor=1;
function frame(c){input=[c,c,c];return render().slice(3,6)}
time+=1000;frame([255,0,0]);
for(let i=0;i<2;i++)assert.deepEqual(frame([255,255,255]),[255,0,0]);
frame([255,0,0]);
for(let i=0;i<35;i++)assert(Math.min(...frame([0,255,255]))<2);
for(let i=0;i<35;i++)frame([255,255,255]);
assert.deepEqual(frame([255,255,255]),[255,255,255]);
time+=1000;frame([255,0,0]);let steps=[];
for(let i=1;i<=200;i++)steps.push(frame([255,i,0])[1]);
console.log("Ramp distinct",new Set(steps).size,"max step",Math.max(...steps.slice(1).map((v,i)=>v-steps[i])));
time+=1000;frame([0,0,255]);let trace=[];
for(let i=0;i<60;i++)trace.push(frame([160,0,255])[0]);
console.log("step 0->160, half and 90% ms",17*trace.findIndex(x=>x>=80),17*trace.findIndex(x=>x>=144),trace.slice(0,7));

time+=1000;frame([0,0,255]);let errs=[],ramp=[];
for(let i=0;i<240;i++){let x=Math.min(i,120);let v=frame([x,0,255])[0];ramp.push(v);errs.push(Math.abs(v-x))}
console.log("Ramp MAE",errs.slice(1,120).reduce((a,b)=>a+b)/119,"stop",ramp.slice(117,126));
