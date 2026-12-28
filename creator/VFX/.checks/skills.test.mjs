import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {heroMotion} from '../../../game/motion.ts';
import {CourtyardRun} from '../../../game/controls.ts';
import {paintBattle} from '../../../game/overlay.ts';
import {hud} from '../../../game/ink-hud.ts';

// Creator resolves extensionless imports and provides private skeletal samples.
// Geometry-only tests also work on a public checkout with a straight two-point edge.
const {outputFiles} = await build({
  stdin:{contents:"export * from './System';export * from './Geometry';",resolveDir:resolve(import.meta.dirname,'..')},
  bundle:true,format:'esm',write:false,
  plugins:[{name:'rig',setup(api){
    api.onResolve({filter:/^\.\/RigData$/},()=>process.env.YJ_RIG
      ? {path:resolve(process.env.YJ_RIG)} : {path:'edge',namespace:'fixture'});
    api.onLoad({filter:/./,namespace:'fixture'},()=>({contents:
      'export const PROFILE=[[0,0],[1,0]], SITES=[], JOINTS=[], TURNS=[], TRACKS={}, SHOTS={};'}));
  }}],
});
const {InkSystem,Frame,selectQuality,WARNING}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const qualities=['high','medium','low','off'];
const origin={x:0,z:0};
const cast=(kind,radius=5)=>({kind,at:0,angle:0,pos:origin,radius,contacts:[]});
function render(system,ms,...skills) {
  system.draw({ms,skills});
  const b=system.geometry, pos=b.positions.slice(0,b.vertices*3);
  assert.ok(pos.every(Number.isFinite));
  assert.ok(b.indices16.subarray(0,b.elements).every(i=>i<b.vertices));
  return pos;
}
function reach(pos) {
  let radius=0;
  for(let i=0;i<pos.length;i+=3) radius=Math.max(radius,Math.hypot(pos[i],pos[i+2]));
  return radius;
}

for(const q of qualities) test(q+' | empty casts, motion and retirement',()=>{
  const s=new InkSystem();
  s.quality=q;
  for(const [kind,r] of [['crescent',3.6],['return',4.32],['shock',5],['charge',2.8],['fracture',6.5],['blade',5],['echo',7],['execute',1.45]]) {
    const e={...cast(kind,r),from:{x:-3,z:-1}};
    const a=render(s,80,e), b=render(s,190,e);
    assert.ok(a.length>0 && b.length>0,kind);
    assert.notDeepEqual(a,b);
    assert.deepEqual(render(s,190,e),b);
    assert.equal(render(s,645,e).length,0);
  }
  const first=cast('crescent',3.6);
  assert.ok(reach(render(s,70,first))<reach(render(s,180,first)));
  const back=cast('return',3.6);
  assert.ok(reach(render(s,230,back))<reach(render(s,130,back)));
  // Check the blade separately: detached mist and flecks lag the returning lip.
  for (const age of [130,230]) {
    const pos=render(s,age,back);
    const u=(age/295-.12)/.85;
    const expected=3.6*(1-.71*u*u*(3-2*u));
    let matches=0;
    for(let i=0;i<pos.length;i+=3) if(Math.abs(Math.hypot(pos[i],pos[i+2])-expected)<1e-5)matches++;
    assert.ok(matches>=29);
  }
  assert.equal(selectQuality(q,true),q==='off'?'off':'low');
});

test('all three attack clips preserve the authored beat windows without wash sockets',()=>{
  const s=new InkSystem(), pose={root:new Frame(),washCount:0};
  for (const clip of ['Three_Beats','Run_Attack','Run_Long_Attack']) for(const q of qualities) {
    for (const [ms,beat] of [[100,0],[180,1],[345,0],[420,2],[610,0],[720,3],[980,0]]) {
      s.geometry.reset();
      s.slash.hero(pose,clip,ms,q);
      assert.equal(s.slash.beat,beat);
      assert.equal(s.geometry.elements>0,beat>0);
    }
  }
});

test('the paper lip reaches both authored radii and the shock front reaches five metres',()=>{
  const s=new InkSystem();
  s.quality='off';
  for(const [kind,r,t] of [['crescent',3.6,260],['crescent',4.32,260],['return',4.32,30],['shock',5,460],['echo',7,350]]) {
    const pos=render(s,t,cast(kind,r));
    const hits=[];
    for(let i=0;i<pos.length;i+=3) if(Math.abs(Math.hypot(pos[i],pos[i+2])-r)<1e-5)hits.push(i);
    assert.ok(hits.length>20,kind);
    if(kind==='crescent') assert.ok(hits.every(i=>pos[i]>0));
  }
});

test('one shock cue on crossing, including dropped frames, pause and reset',()=>{
  const s=new InkSystem(), calls=[];
  const draw=ms=>s.draw({ms,skills:[cast('shock'),cast('echo')],onShockImpact:(...a)=>calls.push(a)});
  draw(100); assert.equal(calls.length,0);
  draw(150);draw(150);draw(300);draw(640);
  assert.deepEqual(calls,[[112,32,.085]]);
  s.reset();draw(115);assert.equal(calls.length,2);
});

test('charging at time zero, full pulse, cancel, legacy crescent and duplicate suppression',()=>{
  const s=new InkSystem(), root=new Frame();
  const charge=ms=>{
    s.geometry.reset();
    s.skills.draw(ms,'high',[],0,root,undefined,s.geometry.capacity);
    return s.geometry.positions.slice(0,s.geometry.vertices*3);
  };
  const first=charge(620), full=charge(820);
  assert.ok(first.length>0 && full.length>first.length);
  assert.notDeepEqual(charge(920),full);
  assert.equal(render(s,930).length,0);
  const crescent={root,elapsedMs:150,radius:3.6};
  s.draw({ms:150,crescent});
  assert.ok(s.geometry.elements>0);
  const e=cast('crescent',3.6), pos=render(s,150,e);
  s.draw({ms:150,crescent,skills:[e]});
  assert.deepEqual(s.geometry.positions.slice(0,s.geometry.vertices*3),pos);
});

test('warning centreline, impact cutoff, full-length rails and 64 simultaneous sweeps',()=>{
  const s=new InkSystem(), g=s.geometry;
  const t={pos:origin,radius:1.15,start:0,impact:500};
  s.draw({ms:300,warnings:[t]});
  for(let i=0;i<g.vertices && g.normals[3*i]===WARNING;i+=2){
    const a=3*i;
    assert.ok(Math.abs(Math.hypot(g.positions[a]+g.positions[a+3],g.positions[a+2]+g.positions[a+5])/2-t.radius)<1e-6);
  }
  for(const move of ['line','push','shot','volley']){
    s.draw({ms:300,warnings:[{...t,move,radius:.32,direction:{x:0,z:1},reach:10.4}]});
    for(const sign of [-1,1]) {
      let found=0;
      for(let i=0;i<g.vertices;i+=2) {
        const a=3*i;
        if(Math.abs(g.positions[a+2]+g.positions[a+5]-20.8)<1e-5 &&
          Math.abs(g.positions[a]+g.positions[a+3]-sign*.64)<1e-5) found++;
      }
      assert.ok(found);
    }
  }
  const warnings=Array.from({length:64},()=>({...t,move:'sweep'}));
  const skills=Array.from({length:18},()=>cast('shock'));
  s.draw({ms:280,warnings,skills});
  assert.equal(s.warnings.drawn,64);
  assert.ok(g.vertices<g.capacity);
  s.draw({ms:500,warnings});assert.equal(g.elements,0);
});

test('windup, contact and recovery sample distinct poses without restarting delayed skills',()=>{
  for(const [kind,t,hit] of [['crescent',72,420],['charge',64,720],['shock',112,720],['execute',52,180]]) {
    const sample=ms=>heroMotion({ms,action:cast(kind),chargeAt:null,runMs:0,brakeAt:-Infinity});
    assert.ok(sample(0).ms<hit);
    assert.equal(sample(t).ms,hit);
    assert.ok(sample(t+120).ms>hit && sample(t+120).skillPose);
    assert.ok(!sample(650).skillPose);
  }
});

test('empty shock and crescent animate on the 2D fallback, with no duplicate world pass',()=>{
  for(const kind of ['shock','crescent']) {
    const run=new CourtyardRun();
    run.restart();run.ink='off';run.reducedEffects=true;
    const b=run.battle;
    b.enemies.length=0;b.arrivals.splice(b.cursor);
    b.startedMoving=true;b.rage=100;
    assert.ok(kind==='shock'?b.shock():b.crescent({x:1,z:0}));
    const frame=world=>{
      const strokes=[];
      paintBattle({worldVfx:world,worldSkills:world,text(){},rect(){},path(points){strokes.push(points);}},run);
      return strokes;
    };
    const initial=frame(false);
    b.advance(180);
    assert.notDeepEqual(frame(false),initial);
    // The sword and circular keys now draw paths. The world pass must add
    // exactly zero combat strokes on top of that independently drawn HUD.
    const buttons=[];
    hud({text(){},rect(){},path(points){buttons.push(points);}},run);
    assert.deepEqual(frame(true),buttons);
    assert.ok(frame(false).length>buttons.length);
  }
});
