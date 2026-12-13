// Compare raw rig motion at a fixed 10 ms cadence, before either display
// scale or camera correction. Keep this diagnostic outside the release game.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {writeFileSync} from 'node:fs';

const [previous,out]=process.argv.slice(2);
if(!previous||!out) throw Error('需要上一版源码根目录和输出 JSON 文件名');
async function run(root,mode){
  const path=name=>pathToFileURL(resolve(root,'game',name+'.ts')).href;
  const {CourtyardRun}=await import(path('controls'));
  const {Wayfarer}=await import(path('wayfarer'));
  const r=new CourtyardRun(),actor=new Wayfarer();
  const changes=[];
  let prev,velocity;
  for(let t=0;t<=1800;t+=10) {
    if(!t) r.restart(); else r.update(10);
    const point=(x,y=367)=>({x,y});
    if(mode==='run'||mode==='straight'){
      if(t===10||mode==='run'&&[430,840,1160,1260].includes(t)){
        const q=point(t===430?59:301);
        r.press(1,q);r.release(1,q);
      }
    }else{
      if(t===(mode==='swipe'?900:100)) r.press(1,point(180,390));
      if(t===940 && mode==='swipe') r.drag(1,point(180,257));
      if(t===1000) r.release(1,point(180,mode==='swipe'?257:390));
    }
    const b=r.battle,parts=actor.sample(b,r.swipe);
    const joints=[1,7,14,10,17,6,13,9,16].map(i=>{
      const [x,y,z]=parts[i].transform.p;
      return [x-b.player.x,y,z-b.player.z];
    });
    const delta=(a,b)=>a.map((p,i)=>p.map((v,j)=>v-b[i][j]));
    const step=prev&&delta(joints,prev);
    if(velocity) changes.push(Math.max(...delta(step,velocity).map(v=>Math.hypot(...v))));
    velocity=step;
    prev=joints;
  }
  const sorted=changes.slice().sort((a,b)=>a-b);
  return {mean:changes.reduce((a,b)=>a+b)/changes.length,p95:sorted[Math.ceil(.95*changes.length)-1],
    max:sorted.at(-1),at:changes.indexOf(sorted.at(-1))*10+20,changes};
}
const result={};
for(const mode of ['run','straight','swipe','charge']){
  const before=await run(previous,mode),after=await run('.',mode);
  console.log(mode,'peak',before.max.toFixed(4),after.max.toFixed(4),'p95',before.p95.toFixed(4),after.p95.toFixed(4));
  result[mode]={before,after};
}
writeFileSync(out,JSON.stringify(result,null,2));
