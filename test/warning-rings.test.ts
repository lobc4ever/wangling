import test from 'node:test';
import assert from 'node:assert/strict';
import { CourtyardRun } from '../game/controls.ts';
import { ELEVATION, METRE } from '../game/field.ts';
import type { ScreenPoint } from '../game/field.ts';
import { paintBattle } from '../game/overlay.ts';
import { bindings, Wayfarer, presentation } from '../game/wayfarer.ts';
import { rotate } from '../enemy-atlas/assets/Atlas/Ink.ts';
import type { Part } from '../enemy-atlas/assets/Atlas/Ink.ts';
import { reset } from '../tools/folio-scenes.mjs';

function rehearsal(x:number, until:number, off=false) {
  const run=new CourtyardRun();
  reset(run,3);
  run.reducedEffects=true;
  run.ink=off?'off':'high';
  const b=run.battle;
  run.camera.follow(b.player);
  while (b.ms<until) {
    run.update(10);
    if (b.ms===60 || b.ms===180) {
      const point={x,y:367};
      run.press(1,point);
      run.release(1,point);
    }
  }
  assert.equal(b.rollStart,180);
  assert.equal(b.enemies.length,24);
  assert.equal(b.enemies.filter(e=>e.warning).length,2);
  assert.equal(b.stride.ago().down,until===400);
  return run;
}

function capture(run:CourtyardRun,parts:Part[]) {
  const paths:{points:ScreenPoint[];color:string;width:number;closed:boolean}[]=[];
  paintBattle({text(){},rect(){},path(points,color,width,closed=false){
    paths.push({points,color,width,closed});
  }},run,parts);
  return paths;
}

function pose(r:CourtyardRun) {
  const rig=new Wayfarer();
  return presentation(r.battle.player,r.camera.yaw).parts(rig.sample(r.battle,r.swipe,r.camera.yaw));
}

test('QA 03: both live radii remain traceable, earliest over latest, no closing chord or state changes',()=>{
  for(const [x,t] of [[298,300],[62,280],[62,400]]) {
    const r=rehearsal(x,t);
    const b=r.battle;
    const before=JSON.stringify(b.snapshot());
    const paths=capture(r,pose(r));
    const edges=paths.filter(p=>p.width===4.6);
    const tells=b.enemies.flatMap(e=>e.warning?[e.warning]:[]).sort((a,b)=>a.impact-b.impact);
    assert.equal(edges.at(-1)?.color,'#0a161b');
    assert.ok(paths.some(p=>p.color==='#e36924'));
    for(const [i,color] of ['#0a161b','#371406'].entries()){
      const center=r.camera.project(tells[i].pos,.045);
      let length=0;
      for(const path of edges.filter(p=>p.color===color)) {
        assert.equal(path.closed,false);
        for(const [j,q] of path.points.entries()) {
          const radius=Math.hypot(q.x-center.x,(q.y-center.y)/Math.sin(ELEVATION))/METRE;
          assert.ok(Math.abs(radius-tells[i].radius)<1e-6);
          if(j) {
            const last=path.points[j-1];
            const d=Math.hypot(q.x-last.x,q.y-last.y);
            assert.ok(d<1.5);
            length+=d;
          }
        }
      }
      assert.ok(length>75,'at least half a projected perimeter survives for each QA ring');
    }
    assert.equal(JSON.stringify(b.snapshot()),before);
  }
});

test('low and no ink use the same edges, including the last gold phase',()=>{
  const r=rehearsal(298,300);
  const noInk=rehearsal(298,300,true);
  const body=pose(r);
  assert.deepEqual(capture(r,body),capture(noInk,pose(noInk)));
  const b=r.battle;
  for(const e of b.enemies)if(e.warning)e.warning.impact=b.ms+1;
  assert.ok(capture(r,body).some(p=>p.color==='#ffaf45'));
  for(const e of b.enemies)e.warning=null;
  assert.ok(!capture(r,body).some(p=>p.width===4.6));
});

test('both boots stay clear through eight views of each double-tap sample',()=>{
  for(const [x,t] of [[298,300],[62,280],[62,400]]) {
    const r=rehearsal(x,t);
    for(let v=0;v<8;v++){
      const body=pose(r);
      const edges=capture(r,body).filter(p=>p.width===4.6);
      assert.ok(new Set(edges.map(p=>p.color)).size===2);
      for(const name of ['Boot.R','Boot.L'] as const) {
        const {mesh,transform:{p,q,s}}=body[bindings.indexOf(name)];
        const xyz=mesh.positions;
        for(let i=0;i<xyz.length;i+=3){
          const [a,h,z]=rotate(q,[xyz[i]*s[0],xyz[i+1]*s[1],xyz[i+2]*s[2]]);
          const foot=r.camera.project({x:p[0]+a,z:p[2]+z},p[1]+h);
          for(const edge of edges)for(const point of edge.points) {
            const dx=point.x-foot.x,dy=point.y-foot.y;
            assert.ok(dx*dx+dy*dy>(edge.width/2+.7)**2);
          }
        }
      }
      r.camera.turn(r.battle.player);
    }
  }
});
