import test from 'node:test';
import assert from 'node:assert/strict';
import { CourtyardRun } from '../game/controls.ts';
import { bindings, Wayfarer, presentation } from '../game/wayfarer.ts';
import { InkParticles, dropLimit, location, sweepArc, ringArc } from '../game/ink-particles.ts';
import { rotate } from '../enemy-atlas/assets/Atlas/Ink.ts';
import type { Effect } from '../game/battle.ts';
import type { Painting } from '../game/overlay.ts';

function scene() {
  const r=new CourtyardRun(),h=new Wayfarer(),ink=new InkParticles();
  r.restart();
  function draw() {
    const b=r.battle;
    const parts=presentation(b.player,r.camera.yaw).parts(h.sample(b,r.swipe));
    ink.update(r,parts,h.history[0]);
    return parts;
  }
  const step=(dt=10)=>{r.update(dt);return draw();};
  function paint(){
    const output:unknown[]=[];
    const p:Painting={rect(){},text(){},path(){},polygon(points,color){
      assert.ok(points.every(q=>Number.isFinite(q.x)&&Number.isFinite(q.y)));
      assert.match(color,/^#[0-9a-f]{8}$/);
      output.push([points,color]);
    }};
    ink.paint(p,r.camera);
    return output;
  }
  draw();
  return {r,h,ink,step,draw,paint};
}

test('ink detaches from real hem and cuff vertices and keeps flying through a reversal',()=>{
  const {r,ink,step}=scene();
  r.battle.move({x:8,z:-4});
  const found=new Set();
  let first;
  for(let t=10;t<=800;t+=10) {
    if(t===380) r.battle.move({x:-8,z:-4});
    const parts=step();
    for(const d of ink.drops) {
      if(d.born!==t || d.source==='landing'||d.source==='sweep'||d.source==='ring') continue;
      const {mesh,transform:{p,s,q}}=parts[bindings.indexOf(d.source)];
      const vs=mesh.positions;
      let nearest=Infinity;
      for(let i=0;i<vs.length;i+=3) {
        const v=rotate(q,[vs[i]*s[0],vs[i+1]*s[1],vs[i+2]*s[2]]);
        nearest=Math.min(nearest,Math.hypot(p[0]+v[0]-d.x,Math.max(.04,p[1]+v[1])-d.y,p[2]+v[2]-d.z));
      }
      assert.ok(nearest<1e-7);
      found.add(d.source.split('.')[0]);
      // Since rc.4 only a turn, roll or strike sheds from the garment.
      // Sample after the actual emission, even for a late turn.
      assert.ok(d.born>=380);
      first??={drop:d,predicted:location(d,d.born+50)};
    }
  }
  assert.deepEqual(found,new Set(['Hem','Cuff']));
  assert.ok(first);
  assert.deepEqual(location(first.drop,first.drop.born+50),first.predicted);
  assert.notEqual(first.predicted.x,first.drop.x);
});

test('arc tangent, return direction and ring match combat geometry independent of display cadence',()=>{
  function sample(dt:number,kind:Effect['kind']){
    const {r,step,draw,ink}=scene();
    const e:Effect={kind,at:0,pos:{x:1,z:-4},angle:.15,radius:2.9,degrees:140};
    r.battle.effects.push(e);
    for(let ms=0;ms<120;ms+=dt) step(dt);
    const drops=structuredClone(ink.drops);
    draw();draw();
    assert.deepEqual(ink.drops,drops);
    assert.ok(drops.length>0);
    for(const d of drops) {
      const x=d.x-e.pos.x,z=d.z-e.pos.z, dist=Math.hypot(x,z);
      const arc=kind==='charge'?ringArc(e,0,0):sweepArc(e);
      const cross=x*d.vz-z*d.vx;
      assert.equal(Math.sign(cross),Math.sign(arc.sweep));
      assert.ok(x*d.vx+z*d.vz>0);
      if(kind==='charge') assert.ok([0,1,2].some(i=>Math.abs(dist-ringArc(e,i,0).radius+.02)<1e-7));
      else assert.ok(dist<=e.radius && dist>e.radius-.121);
    }
    return drops;
  }
  for(const kind of ['auto','crescent','return','charge'] as const)
    assert.deepEqual(sample(10,kind),sample(40,kind));
});

test('wet drops rise, fall, stay fixed on the ground across camera turns, spread and dry',()=>{
  const {r,draw,step,paint,ink}=scene();
  const e:Effect={kind:'crescent',at:0,pos:{x:0,z:-4},angle:0,radius:3};
  r.battle.effects.push(e);
  draw();
  const d=ink.drops[0], hit=d.born+1000*d.flight;
  assert.ok(location(d,d.born+30).height>d.y);
  assert.equal(location(d,hit+.01).height,0);
  assert.deepEqual(location(d,hit+.01),location(d,d.dry));
  assert.ok(d.dry>hit+150);
  step(100);
  const points=paint(), saved=structuredClone(ink.drops);
  assert.ok(points.length>0);
  r.camera.turn(r.battle.player);
  draw();
  assert.deepEqual(ink.drops,saved);
  assert.notDeepEqual(points,paint());
  assert.deepEqual(paint(),paint());
  for(let i=0;i<9;i++) step(100);
  assert.equal(paint().length,0);
});

test('released particles do not affect combat, pause or save data and emit once per landing',()=>{
  const {r,ink,draw,step,paint}=scene();
  assert.ok(r.battle.roll({x:6,z:-4}));
  draw();
  for(let i=0;i<20;i++) step();
  const count=()=>ink.drops.filter(d=>d.source==='landing').length;
  assert.equal(count(),5);
  assert.ok(ink.drops.filter(d=>d.source==='landing').every(d=>d.born===200));
  r.battle.pause();
  const state=structuredClone(r.snapshot()), marks=paint();
  for(let i=0;i<10;i++){step();draw();}
  assert.deepEqual(r.snapshot(),state);
  assert.deepEqual(paint(),marks);
  assert.equal(count(),5);
  assert.ok(ink.drops.some(d=>d.source==='Cuff.R'));
});

test('reduced effects clear live and scheduled drops, restoring and restarting leave no previous ink',()=>{
  const {r,ink,draw,step,paint}=scene();
  for(let n=0;n<3;n++){
    assert.ok(r.battle.crescent({x:0,z:-1}));
    draw();step(80);
    assert.ok(paint().length>0);
    r.reducedEffects=true;draw();
    assert.equal(ink.drops.length,0);
    r.reducedEffects=false;draw();
    assert.equal(paint().length,0);
    step(50);
    assert.ok(!ink.drops.some(d=>d.source==='sweep'));
    r.restart();draw();
    assert.equal(ink.drops.length,0);
  }
});

test('the particle pool is bounded even on overlapping effects and catches skipped frames once',()=>{
  const {r,ink,draw,paint}=scene();
  for(let i=0;i<80;i++) r.battle.effects.push({
    kind:'shock',pos:{x:0,z:0},at:0,radius:4,angle:i*.2,
  });
  r.update(90);
  draw();
  assert.equal(ink.drops.length,dropLimit);
  const recorded=structuredClone(ink.drops);
  draw();
  assert.deepEqual(recorded,ink.drops);
  assert.ok(paint().length>0);
  r.update(100);r.update(100);draw();
  assert.equal(paint().length,0);
});
