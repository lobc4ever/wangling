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
  stdin:{contents:"export * from './System';export * from './Geometry';export * from './Water';",resolveDir:resolve(import.meta.dirname,'..')},
  bundle:true,format:'esm',write:false,
  plugins:[{name:'rig',setup(api){
    api.onResolve({filter:/^\.\/RigData$/},()=>process.env.YJ_RIG
      ? {path:resolve(process.env.YJ_RIG)} : {path:'edge',namespace:'fixture'});
    api.onLoad({filter:/./,namespace:'fixture'},()=>({contents:
      `export const PROFILE=[[0,0],[1,0]], JOINTS=["Brim","Head","Chest","Pelvis"], TURNS=[2,3],
        SITES=Float32Array.from({length:98*9},(_,i)=>[3,0,0,0,1,0,0,.14,.3][i%9]), TRACKS={}, SHOTS={};`}));
  }}],
});
const {InkSystem,Frame,selectQuality,WARNING,HeroPose,MIST}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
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

// A simple pose with world-space landmarks exercises the public fixture as
// well as the optional production rig. No animation data is checked in.
function current(quality='high') {
  const pose=new HeroPose(), s=new InkSystem();
  s.quality=quality;
  s.view.angle(.13,.8);
  function sample(ms,x=0,clip='Rest',speed=0,elapsed=ms,yaw=0,blade=yaw,chargeAt=null) {
    pose.root.set(x,0,0,yaw);
    for(const joint of pose.joints) joint.set(x,.58,0,yaw);
    pose.edge.set(x,.63,.24,blade);
    s.draw({ms,chargeAt,hero:{pose,speed,clip,elapsedMs:elapsed}});
    // One particle in four is a free droplet. Measure the connected
    // core of the first waist stream separately from the ballistic paths.
    const n=({high:252,medium:144,low:48,off:0})[s.quality];
    return s.field.positions.slice(0,n*12).filter((_,i)=>Math.floor(i/12)%4===0);
  }
  return {pose,s,sample};
}

test('the original mist, drops and pigment advance at idle and stop on the battle clock',()=>{
  for(const q of ['high','medium','low']) {
    const {s,sample}=current(q);
    const start=sample(0);
    const g=s.geometry, f=s.field;
    assert.equal(g.normals[0],MIST);
    assert.equal(s.water.mistCount,({high:244,medium:122,low:41})[q]);
    assert.equal(s.water.count,({high:3712,medium:2116,low:674})[q]);
    assert.equal(f.colors[0],0,'first core particle fades in');
    assert.equal(f.colors[3*16+1],Math.fround(.87),'detached droplet pigment');
    const later=sample(40);
    const fog=g.positions.slice(0,g.vertices*3), paint=f.colors.slice(0,f.vertices*4);
    assert.notDeepEqual(start,later);
    assert.deepEqual(sample(40),later);
    assert.deepEqual(g.positions.slice(0,g.vertices*3),fog);
    assert.deepEqual(f.colors.slice(0,f.vertices*4),paint);
    const long=sample(900000);
    assert.ok(long.every(Number.isFinite));
    assert.ok(f.colors.subarray(0,f.vertices*4).every(Number.isFinite));
  }
});

test('charging pulls the current inward without tinting or redirecting the free particles',()=>{
  for(const [quality,steps] of [['high',252],['medium',144],['low',48]]) {
    const rest=current(quality), charged=current(quality);
    for(let ms=0;ms<=840;ms+=60) {
      rest.sample(ms);
      charged.sample(ms,0,'Rest',0,ms,0,0,0);
    }
    const a=rest.s, b=charged.s;
    const mist=a.water.mistCount*4, field=a.field.vertices;
    assert.equal(b.water.mistCount,a.water.mistCount);
    assert.equal(b.field.vertices,field);
    assert.deepEqual(b.geometry.positions.subarray(0,3*mist),a.geometry.positions.subarray(0,3*mist));
    assert.deepEqual(b.geometry.colors.subarray(0,4*mist),a.geometry.colors.subarray(0,4*mist));
    assert.deepEqual(b.field.colors.subarray(0,4*field),a.field.colors.subarray(0,4*field));
    const src=a.field.positions, dst=b.field.positions, end=4*steps*12;
    assert.notDeepEqual(dst.subarray(0,end),src.subarray(0,end));
    for(let i=3*12;i<end;i+=4*12) assert.deepEqual(dst.subarray(i,i+12),src.subarray(i,i+12));
    assert.deepEqual(dst.subarray(end,3*field),src.subarray(end,3*field));
  }
});

test('the wake lags actual displacement, catches up after braking and resets on warps',()=>{
  const {s,sample}=current();
  const left=p=>Math.min(...p.filter((_,i)=>i%3===0));
  let wake;
  for(let ms=0;ms<=600;ms+=20) wake=sample(ms,ms*.005,'Run',5,ms,Math.PI/2);
  assert.ok(left(wake)<1.6);
  for(let ms=620;ms<=1300;ms+=20) wake=sample(ms,3,'Run_Brake',0,ms-600,Math.PI/2);
  assert.ok(left(wake)>1.7);
  assert.deepEqual(sample(1320,-4),current().sample(1320,-4));
  for(let n=0;n<3;n++) {
    sample(1340,-3.8,'Roll',12.5,180);
    s.reset();
    assert.deepEqual(sample(0),current().sample(0));
  }
});

test('sampling the same run at different rates preserves the path through the history seam',()=>{
  const run=dt=>{
    const {sample}=current();
    let p;
    for(let ms=0;ms<=1200;ms+=dt) p=sample(ms,ms*.005,'Run',5,ms,Math.PI/2);
    return p;
  };
  const a=run(10);
  for(const dt of [20,40]) {
    const b=run(dt);
    assert.equal(a.length,b.length);
    assert.ok(a.every((v,i)=>Math.abs(v-b[i])<1e-5));
  }
});

test('turns, blade motion, charge, roll and recoil reshape the current without new hit events',()=>{
  const frame=(...params)=>{
    const {sample}=current();
    sample(800);
    return sample(840,0,...params);
  };
  const rest=frame();
  assert.notDeepEqual(frame('Run',5,40,Math.PI),rest);
  assert.notDeepEqual(frame('Recoil',0,103),rest);
  assert.notDeepEqual(frame('Roll',0,200),rest);
  const swing=frame('Three_Beats',0,420,0,1.25);
  // The hip responds to the moving blade independently of the edge particles.
  assert.notDeepEqual(swing.slice(0,180),frame('Three_Beats',0,420).slice(0,180));
  assert.notDeepEqual(frame('Three_Beats',0,575,0,0,0).slice(0,180),rest.slice(0,180));
});

test('an active sword, maximum warnings and ink toggles fit the existing buffers',()=>{
  const {pose,s,sample}=current();
  const warnings=Array.from({length:64},()=>({move:'sweep',pos:origin,radius:2,start:0,impact:600}));
  pose.washCount=26;
  for(let i=0;i<26;i++) pose.wash[i].set(0,.65,0,i*.056);
  for (const q of [...qualities,'high']) {
    s.quality=q;
    const p=sample(380);
    if(q==='off') assert.equal(s.field.elements+s.geometry.elements,0);
    else assert.ok(p.length);
    s.draw({ms:400,hero:{pose,speed:5,clip:'Run_Attack',elapsedMs:420},warnings,skills:[cast('shock')]});
    assert.equal(s.warnings.drawn,64);
    assert.equal(s.slash.beat,2);
    assert.equal(s.water.count,({high:4360,medium:2508,low:794,off:0})[q]);
    for (const g of [s.geometry,s.field]) {
      assert.ok(g.vertices<=g.capacity);
      assert.ok(g.indices16.subarray(0,g.elements).every(i=>i<g.vertices));
      assert.ok(g.positions.subarray(0,g.vertices*3).every(Number.isFinite));
    }
  }
});
