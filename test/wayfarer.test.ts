import test from 'node:test';
import assert from 'node:assert/strict';
import {CourtyardRun} from '../game/controls.ts';
import {Wayfarer,bindings,links,presentation,modelWash} from '../game/wayfarer.ts';
import {body} from '../game/wayfarer-mesh.ts';
import {clips} from '../game/choreography.ts';
import {add,delta,length} from '../game/field.ts';
import {Wake} from '../game/wake.ts';
import {trailingInk} from '../game/brush.ts';
import {studyLane,scenario} from '../tools/measure-wayfarer.mjs';
import {soak,wetStroke} from '../game/wash.ts';

const near=(value:number,want:number)=>assert.ok(Math.abs(value-want)<1e-6,value+' vs '+want);
const dist=(a:number[],b:number[])=>Math.hypot(...a.map((v,i)=>v-b[i]));
test('adult bind, 7.5 heads excluding brim, valid sections and shared wet seams',()=>{
  const rig=new Wayfarer(),parts=rig.study(0,'Bind');
  near(body.crown/(body.crown-body.chin),7.5);
  near(parts[1].transform.p[1],body.chin);
  near(parts[0].transform.p[1],body.pelvis);
  assert.equal(parts.length,bindings.length);
  assert.ok(parts[8].transform.p[1]>1.4);
  const wash=modelWash(parts);
  assert.ok(wash.length>=12);
  for(const {mesh,transform} of wash){
    assert.ok(parts.some(p=>p.transform===transform));
    assert.ok(mesh.colors.some((v,i)=>i%4===3&&v>0&&v<1));
  }
  for(const {mesh} of [...parts,...wash]){
    assert.ok(mesh.positions.every(Number.isFinite));
    assert.equal(mesh.positions.length*4,mesh.colors.length*3);
    assert.ok(mesh.indices.every(i=>i>=0&&i<mesh.positions.length/3));
  }
});
test('six clips keep link length and independent silk through recoil, brake and counterturn',()=>{
  for(const clip of clips){
    const rig=new Wayfarer();
    for(let t=0;t<=clip.end;t+=10){
      const parts=rig.study(t,clip.name),h=rig.history[0];
      assert.ok(parts.every(p=>[...p.transform.p,...p.transform.q,...p.transform.s].every(Number.isFinite)));
      for(const {arm,leg} of h.limbs){
        near(dist(arm[0],arm[1]),body.upper);near(dist(arm[1],arm[2]),body.lower);
        for(let i=1;i<=2;i++)near(dist(leg[i-1],leg[i]),body.leg);
      }
      for(const [i,chain] of h.tails.entries()){
        assert.deepEqual(chain[0],h.knot);
        for(let j=1;j<=links;j++)near(dist(chain[j],chain[j-1]),(i?1.294:1.719)/links);
      }
      assert.notDeepEqual(h.tails[0][links],h.tails[1][links]);
    }
  }
});
test('study.1 script gives seven unique contacts at 10, 40 and 100 ms render intervals',()=>{
  for(const gap of [10,40,100]){
    const v=studyLane(gap);
    assert.deepEqual(v.marks,[440,2020,2200,2420,4070,4840,6080]);
    assert.deepEqual(v.marks,v.plant.map((p:unknown[])=>p[0]));
    assert.ok(v.brim<=.5);
    if(gap===10)assert.ok(v.slide<1);
  }
});
test('two real double taps, draw below alerts, all three combo events, 24 actors and active warnings',()=>{
  const cases=[0,1,2,3].map(scenario);
  assert.deepEqual(cases[1].attacks.map((e:unknown[])=>e[0]),[250,1510]);
  assert.ok(cases[1].contacts.includes(470)&&cases[1].contacts.includes(1730));
  assert.deepEqual(cases[2].attacks.slice(0,3).map((e:unknown[])=>e[2]),[0,1,2]);
  assert.equal(cases[3].visible,24);
  assert.ok(cases[3].warnings>0);
  for(const c of cases)assert.ok(c.peak<.55,JSON.stringify(c.peakT));
});
test('240 ms / 3 m in eight directions, bounded strokes from 40 to 170 and one contact at 220',()=>{
  for(let direction=0;direction<8;direction++){
    const r=new CourtyardRun(),rig=new Wayfarer(),w=new Wake();
    r.restart();
    const b=r.battle,start=b.player,a=direction*Math.PI/4;
    b.enemies.length=0;
    assert.ok(b.roll(add(start,{x:Math.cos(a),z:Math.sin(a)})));
    const marks=[];
    for(let t=0;t<=260;t+=10){
      if(t)r.update(10);
      const saved=JSON.stringify(b.snapshot());
      const p=rig.sample(b);
      assert.equal(rig.sample(b),p);
      w.update(r);
      assert.equal(JSON.stringify(b.snapshot()),saved);
      if(t && t<=240)assert.equal(b.stride.ago().stroke,t>=40&&t<=170);
      if(rig.history[0].contact)marks.push(t);
      if(t===240){
        near(length(delta(b.player,start)),3);assert.equal(b.rollStart,undefined);
        near(b.remaining('roll'),910);
      }
    }
    assert.deepEqual(marks,[220]);
  }
});
test('camera and reversal never rotate deposited marks and a fresh game clears them',()=>{
  const r=new CourtyardRun(),w=new Wake();
  r.restart();
  const b=r.battle;
  b.move(add(b.player,{x:1,z:0}));r.update(100);r.update(70);
  w.update(r);
  const ink=w.positions.slice(),n=w.indices.length;
  assert.ok(n>0);
  r.camera.turn(b.player);w.update(r);
  assert.deepEqual(w.positions,ink);
  const last={...b.stride.ago()};
  b.move(add(b.player,{x:-1,z:0}));r.update(100);
  assert.deepEqual(b.stride.ago(10),last);
  assert.notEqual(b.stride.ago().id,last.id);
  r.reducedEffects=true;w.update(r);
  assert.ok(w.indices.length>0&&w.indices.length<=2*6*9*6);
  const view=presentation(b.player,r.camera.yaw);
  const p=view.parts(new Wayfarer().sample(b));
  for(const [i,{transform:{p:[x,y,z]}}] of view.front(p).entries()){
    const q=r.camera.project({x,z},y),[u,h,v]=p[i].transform.p;
    const target=r.camera.project({x:u,z:v},h);
    near(q.x,target.x);near(q.y,target.y);
  }
  r.ink='off';w.update(r);assert.equal(w.indices.length,0);
  r.ink='high';r.restart();w.update(r);assert.equal(w.indices.length,0);
});
test('wall clipping never extends a stopped stroke, pause freezes and restore discards it',()=>{
 const r=new CourtyardRun(),w=new Wake(),rig=new Wayfarer();r.restart();
 const b=r.battle;b.player.x=b.stage.bounds.right-.3;
 b.roll(add(b.player,{x:1,z:0}));
 r.update(100);w.update(r);
 assert.ok(b.player.x<=b.stage.bounds.right);
 assert.equal(b.stride.ago().stroke,false);
 const tick=b.ms;
 b.pause();r.update(90);assert.equal(b.ms,tick);
 const saved=r.snapshot();r.restore(saved);
 assert.equal(r.battle.stride.count,0);
 r.reducedEffects=true;rig.sample(r.battle);
 const colors=new Set<string>();
 trailingInk({polygon(_,c){colors.add(c);},rect(_,c){colors.add(c);},path(){},text(){}},r,rig.history);
 assert.deepEqual([...colors],['#cc1717']);
});


test('wet stroke spreads and fades deterministically, leaving no afterimage past expiry',()=>{
  const sample=(age:number)=>{
    let area=0,total=0;
    const p={text(){},rect(){},path(){},polygon(pts:{x:number,y:number}[],c:string){
      for(const v of pts)area=Math.max(area,Math.abs(v.y));
      total+=Number.parseInt(c.slice(-2),16);
    }};
    wetStroke(p,[{x:0,y:0},{x:10,y:0},{x:20,y:0},{x:30,y:0}],10,age,7);
    soak(p,{x:12,y:0},12,age,4);
    return {area,total};
  };
  const a=sample(0),b=sample(.55);
  assert.deepEqual(b,sample(.55));
  assert.ok(b.area>a.area&&b.total<a.total);
  assert.deepEqual(sample(1),{area:0,total:0});
});
