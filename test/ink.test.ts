import test from 'node:test';
import assert from 'node:assert/strict';
import { point,tie } from '../game/wayfarer-mesh.ts';
import { Wayfarer,bindings } from '../game/wayfarer.ts';
import { joint } from '../enemy-atlas/assets/Atlas/Ink.ts';
import { FIRST_VOLUME } from '../game/waves.ts';
import { CourtyardRun } from '../game/controls.ts';
import { groundArt, sheet } from '../game/terrain.ts';
import { turnSequence } from '../tools/battle-capture.mjs';
import { paintBattle } from '../game/overlay.ts';
import { trailingInk } from '../game/brush.ts';
import type { Painting } from '../game/overlay.ts';

function observe(run:CourtyardRun,hero:Wayfarer) {
  const b=run.battle;
  const before=JSON.stringify(run.snapshot());
  const parts=hero.sample(b,run.swipe);
  assert.equal(parts.length,bindings.length);
  for(const {transform:{p,q,s}} of parts) {
    assert.ok([...p,...q,...s].every(Number.isFinite));
    assert.ok(Math.abs(Math.hypot(...q)-1)<1e-6);
  }
  const trail=hero.history[0];
  assert.equal(trail.ms,b.ms);
  assert.deepEqual(trail.knot,joint(parts[0].transform,tie).p);
  const blade=parts.find(({transform})=>transform.p===trail.grip)!;
  assert.deepEqual(trail.tip,joint(blade.transform,point).p);
  let drops=0;
  const poly=(pts:{x:number;y:number}[])=>{
    for (const q of pts) assert.ok(Number.isFinite(q.x+q.y));
  };
  const paint:Painting={rect(){},path:poly,polygon(pts){poly(pts);drops++;},text(){}};
  trailingInk(paint,run,hero.history);
  assert.ok(drops>0);
  paintBattle(paint,run);
  assert.equal(JSON.stringify(run.snapshot()),before);
}

test('Songjiang: continuous turns, contact, follow-through and restart leave no detached trail',()=>{
  const run=new CourtyardRun(), hero=new Wayfarer();
  for(let n=0;n<3;n++){
    for(let f=0;f<100;f++){
      turnSequence(run,f);
      observe(run,hero);
      if(!f) assert.equal(hero.history.length,1);
      assert.ok(hero.history.length<=19);
      const same=JSON.stringify(hero.history);
      if(f===37 || f===62) {
        run.activate('turn');
        observe(run,hero);
        assert.equal(JSON.stringify(hero.history),same);
        for(let i=0;i<7;i++)run.activate('turn');
      }
      if(f===50) {
        assert.equal(run.battle.action?.kind,'crescent');
        assert.equal(run.battle.kills,3);
        assert.equal(hero.history[0].pressure,1);
      }
      if(f===99)assert.ok(hero.history.every(h=>h.pressure===0));
    }
  }
  const saved=run.snapshot();
  run.restore(saved);
  observe(run,hero);
  assert.equal(hero.history.length,1);
});

test('six distinct animated moves in every setting, both effects modes and rotated camera',()=>{
  for(const stage of FIRST_VOLUME) for(const reduced of [false,true]) {
    const r=new CourtyardRun(undefined,()=>0.51,{},[stage]), hero=new Wayfarer();
    r.reducedEffects=reduced;
    const poses=new Set<string>();
    for(const kind of ['auto','crescent','charge','roll','execute','shock']) {
      r.restart();
      const b=r.battle;
      const target=b.enemies[0];
      target.pos={x:b.player.x,z:b.player.z-1.4};
      const advance=(ms:number)=>{for(let i=0;i<ms;i+=20){r.update(20);observe(r,hero);}};
      observe(r,hero);
      if(kind==='auto') { b.move(target.pos); advance(20); b.running=false; }
      if(kind==='roll') b.roll(target.pos);
      if(kind==='crescent') b.crescent({x:0,z:-1});
      if(kind==='charge') { b.beginCharge();advance(820);b.releaseCharge(); }
      if(kind==='execute') {target.markUntil=b.ms+500;b.execute(target);}
      if(kind==='shock') {b.rage=100;b.shock();}
      assert.equal(b.action?.kind,kind);
      advance(80);
      poses.add(JSON.stringify(hero.history[0].tip));
      r.activate('turn');
      advance(500);
      assert.equal(hero.history[0].pressure,0);
    }
    assert.equal(poses.size,6);
  }
});

test('the map and obstacle footprints come from collision data, independent of camera or UI',()=>{
  for(const stage of FIRST_VOLUME) {
    const boxes:number[][]=[];
    const g=new Proxy({
      fillRect:(...v:number[])=>boxes.push(v),
      createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),
    },{get(target,key){return Reflect.get(target,key)??(()=>{});}});
    const canvas={width:0,height:0,getContext:()=>g} as unknown as HTMLCanvasElement;
    groundArt(canvas,stage);
    assert.deepEqual([canvas.width,canvas.height],[1920,2688]);
    for(const b of [stage.bounds,...stage.obstacles]){
      const footprint=[b.left,b.north,b.right-b.left,b.south-b.north];
      assert.ok(boxes.some(box=>box.every((v,i)=>v===footprint[i])));
      assert.ok(Math.max(-b.left,b.right)<sheet.width/2);
      assert.ok(Math.max(sheet.z-b.north,b.south-sheet.z)<sheet.height/2);
    }
    const run=new CourtyardRun(undefined,()=>0.51,{},[stage]);
    run.restart();
    for(let i=0;i<8;i++) {
      const paths:string[]=[];
      paintBattle({rect(){},text(){},path(_,color){paths.push(color);}},run);
      assert.ok(!paths.includes('#fcfcf389'));
      for(const {left:x,north:z} of [stage.bounds,...stage.obstacles]) {
        const pt=run.camera.ground(run.camera.project({x,z}));
        assert.ok(Math.hypot(x-pt.x,z-pt.z)<1e-6);
      }
      run.activate('turn');
    }
  }
});
