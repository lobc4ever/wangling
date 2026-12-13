import {CourtyardRun} from '../game/controls.ts';
import {CAMPAIGN} from '../game/waves.ts';
import {Wayfarer,presentation} from '../game/wayfarer.ts';
import {command,reset,scenes} from './folio-scenes.mjs';
import {Wake} from '../game/wake.ts';
import assert from 'node:assert/strict';
export function studyLane(interval=10){
 const stage=CAMPAIGN[0],lane={...stage,start:{x:-3.1,z:-4.21},bounds:{...stage.bounds,left:-3.3,right:5}};
 const r=new CourtyardRun(undefined,()=>.345,{},[lane]),rig=new Wayfarer();
 r.restart();
 const b=r.battle;
 b.heading=b.facing={x:1,z:0};b.enemies.length=0;
 for(const a of b.arrivals)a.due+=120000;
 const order=new Map([[400,1],[1960,-1],[2140,1],[2360,-1],[4800,1],[5740,1],[5860,1]]);
 const plant=[],marks=[],height=[];
 let hold,slide=0,first;
 const wake=new Wake();
 for(let t=0;t<7000;t+=10){
  if(t)r.update(10);
  if(order.has(t)){
    const p={x:180+112*order.get(t),y:r.camera.project(b.player).y};
    r.press(1,p);r.release(1,p);
  }
  assert.equal(b.ms,t);
  const k=b.stride.ago();
  if(k.down)plant.push([k.at,k.move,k.foot]);
  if(interval===40 && t!==0 && t%40!==30)continue;
  if(interval===100 && t%100!==0)continue;
  const parts=rig.sample(b);
  wake.update(r);
  const h=rig.history[0],v=presentation(b.player,0);
  if(h.contact)marks.push(h.contactAt);
  const [x,y,z]=v.map(h.brim);
  if(t>835&&t<1850)height.push(r.camera.project({x,z},y).y);
  if(k.plant){
    const toe=parts[k.foot===-1?7:14].transform;
    const p=v.map(toe.p);
    if(k.down){hold=t;first=p;}
    if(hold>=t-40 && first) {
      const dist=Math.hypot(p[0]-first[0],p[1]-first[1],p[2]-first[2])*24;
      slide=Math.max(slide,dist);
    }
  }
 }
 return {interval,plant,marks,brim:Math.max(...height)-Math.min(...height),slide};
}
export function scenario(i){
 const r=new CourtyardRun(undefined,()=>.345),h=new Wayfarer(),w=new Wake();
 reset(r,i);
 const b=r.battle;
 const attacks=[],contacts=[];
 let visible=24,warnings=0,action,peak=0,peakT=0,prev,velocity;
 for(let t=0;t<scenes[i][3];t+=10) {
   if(t)r.update(10);
   command(r,t,i);assert.equal(b.ms,t);
   const p=h.sample(b,r.swipe,r.camera.yaw);
   w.update(r);
   if(h.history[0].contact)contacts.push(t);
   if(b.action!==action){action=b.action;attacks.push([t,action.kind,action.beat]);}
   const joints=[1,6,7,10,13,14,17].map(i=>{let [x,y,z]=p[i].transform.p;return [x-b.player.x,y,z-b.player.z]});
   const speed=joints.map((q,i)=>q.map((v,j)=>v-(prev?.[i]?.[j]??v)));
   if(velocity)for(const [i,f]of speed.entries()){
     const accel=Math.hypot(...f.map((v,j)=>v-velocity[i][j]));
     if(accel>peak){peak=accel;peakT=[t,i];}
   }
   prev=joints;velocity=speed;
   warnings=Math.max(warnings,b.enemies.filter(e=>e.warning).length);
   visible=Math.min(visible,b.enemies.filter(e=>{const q=r.camera.project(e.pos);return q.x>6&&q.x<354&&q.y>16&&q.y<622;}).length);
   assert.ok(w.positions.every(Number.isFinite)&&w.colors.every(Number.isFinite));
 }
 return {i,attacks,contacts,visible,warnings,peak,peakT};
}
if(import.meta.main)console.log(JSON.stringify({route:[10,40,100].map(studyLane),scenes:scenes.map((_,i)=>scenario(i))}));
