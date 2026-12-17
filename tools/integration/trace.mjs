import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {checkAnimations} from '../qa-suite/animations.mjs';

export async function run({page,manifest,output,capture,reel=false}) {
  const data=JSON.parse(await readFile(manifest,'utf8'));
  const trace=await page.evaluate(async m=>{
    const r=entry.run, stage=entry.stage;
    entry.journey.update=()=>{};
    const tick=()=>new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>ok()));
    const tr={schema:1,scope:'Integrated Web, imported clips, runtime morph ranges, simulation events',characters:{}};
    const initial=r.battle.enemies[0];
    const foe=(kind,id=998)=>({...initial,kind,id,hp:1000,maxHp:1000,warning:null,walking:false,recovery:0,
      pos:{x:0,z:-3},facing:{x:0,z:1},spawnedAt:0});
    window.fight=()=>{
      r.restart();
      const b=r.battle;
      b.enemies.length=0;
      b.arrivals.splice(b.cursor);
      b.player={x:0,z:0};
      b.startedMoving=true;
      r.camera.follow(b.player);
      return b;
    };
    let b=fight();
    b.move({x:0,z:-20});
    const longRun={};
    for(const ms of [2390,2400,2600,2800]) {
      b.advance(ms-b.ms);
      r.camera.follow(b.player);
      await tick();
      const u=stage.hero;
      if (ms<2400 && u.clip!=='Run') throw Error('Early blend: '+u.clip);
      if (ms===2400 && u.clip==='Run_Long') longRun.blendStartMs=b.runMs;
      if (ms===2800 && u.clip==='Run_Long') longRun.blendEndMs=b.runMs;
      if(ms===2600) longRun.midWeight=u.rig.getState('Run_Long').weight;
    }
    const target=foe('soldier');
    target.pos={x:0,z:b.player.z-.7};
    target.recovery=99999;
    b.enemies.push(target);
    b.advance(10);
    await tick();
    longRun.attackClip=stage.hero.clip;
    b.enemies.length=0;
    b.advance(240);
    await tick();
    longRun.continueClip=stage.hero.clip;
    b.running=false;
    b.advance(10);
    await tick();
    longRun.stopClip=stage.hero.clip;

    b=fight();
    // Exercise all six real bundles in a single scene, then use each imported rig.
    for(const id of Object.keys(m.characters)) if(id!=='hero') b.arrivals.push({kind:id,due:90000});
    entry.loading=true;
    await stage.prepare(b,false);
    for (const [id,actor] of Object.entries(m.characters)) {
      const u=id==='hero'?stage.hero:stage.take(id);
      const rig=u.rig;
      const renderers=u.node.getComponentsInChildren('cc.SkinnedMeshRenderer');
      const names=renderers.flatMap(r=>r.mesh.struct.morph?.targetNames??[]);
      const ranges=names.map(()=>[Infinity,-Infinity]);
      const result={morphs:names,ranges,clips:{},sockets:rig.sockets.map(s=>[s.path,s.target.name]),baked:rig.useBakedAnimation};
      if(rig.useBakedAnimation!==actor.useBakedAnimation || rig.sockets.length!==actor.sockets.length) throw Error('Rig mismatch '+id);
      for(const c of rig.clips) {
        const ref=actor.clips[c.name],marksMs={};
        rig.play(c.name);
        const state=rig.getState(c.name);
        state.pause();
        for(const [label,f] of Object.entries(ref.marks)){
          state.setTime(f/ref.fps);state.sample();
          marksMs[label]=state.time*1000;
        }
        const n=Math.ceil(c.duration*60);
        for(let i=0;i<=n;i++){
          state.setTime(c.duration*i/n);state.sample();
          const weights=renderers.flatMap(r=>r._subMeshShapesWeights?.flat()??[]);
          weights.forEach((w,k)=>{
            if(!Number.isFinite(w))throw Error('Bad morph '+id);
            ranges[k][0]=Math.min(w,ranges[k][0]);ranges[k][1]=Math.max(w,ranges[k][1]);
          });
        }
        result.clips[c.name]={durationMs:c.duration*1000,loop:c.wrapMode===2,marksMs};
      }
      result.animatedMorphs=names.filter((n,i)=>ranges[i][1]-ranges[i][0]>.0001);
      tr.characters[id]=result;
      rig.stop();u.clip='';
      if(id!=='hero')stage.recycle(u);
    }
    tr.characters.hero.longRun=longRun;
    entry.loading=false;
    b.arrivals.splice(b.cursor);
    const short=foe('short');
    b.enemies=[short];b.twinTurn='short';
    b.advance(10);
    const w=short.warning;
    if(!w) throw Error('Short warning never started');
    b.advance(800);await tick();
    const windup=stage.units.get(short.id).clip;
    b.advance(290);await tick();
    const before=b.health, previous=stage.units.get(short.id).elapsed;
    const base=b.land.bind(b);
    let count=0;
    b.land=(e,t)=>{
      const prev=e.lastImpactAt;
      base(e,t);
      if(e.lastImpactAt!==prev)count++;
    };
    b.advance(10);await tick();
    b.invulnerableUntil=0;
    b.land(short,w);b.land(short,{...w});
    if(before===b.health || count!==1 || windup!=='SweepWindup' || previous!==1090)throw Error('Short F66 delivery failed');
    tr.characters.short.sweep={repeatDeliveries:2,damageEvents:count,damage:before-b.health,windup,previous,impact:short.lastImpactAt-w.start};

    b=fight();
    const lord=foe('lord');
    lord.pos.z=-3.5;
    b.enemies=[lord];
    b.advance(10);
    const p={aboveHalfLaunches:Number(!!lord.opened),unfurls:0};
    lord.hp=500;p.healthRatio=lord.hp/lord.maxHp;
    b.advance(1200);
    p.previousAttackEndMs=lord.recovery;
    let prev=false;
    while (b.ms<8100) {
      b.advance(10);
      if(lord.opened && !prev){p.unfurls++;p.unfurlAtMs=b.ms;p.unfurlMs=lord.recovery-b.ms;}
      prev=lord.opened;
      if(lord.opened && lord.warning?.move==='sweep')p.sweepAtMs??=b.ms;
      if(lord.warning?.move==='volley')p.laneStartMs??=b.ms;
      if(lord.lastImpactAt===b.ms && lord.lastWarning?.move==='volley'){
        if(lord.lastWarning.side==='L')p.line1Ms=b.ms;
        else {p.line2Ms=b.ms;p.stunEndMs=lord.recovery;}
      }
      if(b.ms===lord.openingAt || b.ms===p.sweepAtMs || b.ms===p.laneStartMs || b.ms===p.line1Ms || b.ms===p.line2Ms) await tick();
    }
    tr.characters.lord.phase2=p;
    // Leave the integrated camera at the start of the combo for capture.
    r.stageIndex=19;
    r.enterBattle();
    b=r.battle;
    b.enemies.length=0;
    b.player={x:0,z:0};
    r.camera.follow(b.player);
    const boss=foe('lord');
    boss.pos.z=-3.45;boss.hp=500;
    b.enemies=[boss];b.advance(10);
    window.tick=tick;
    do { await tick(); } while(entry.loading && !entry.failed);
    if(entry.failed) throw Error('Stage 20 load failed');
    return tr;
  },data);
  await output('action-trace.json',trace);
  console.log(trace.characters.hero.longRun,trace.characters.short.sweep,trace.characters.lord.phase2);
  console.log(checkAnimations(data,trace));
  assert.equal(Object.values(trace.characters).reduce((n,a)=>n+a.animatedMorphs.length,0),28);
  assert.equal(Object.values(trace.characters).reduce((n,a)=>n+a.sockets.length,0),55);
  if(reel) {
    // Clock the real renderer at 20 samples/s. Use a separate output directory.
    const samples=[];
    for(let i=0;i<110;i++) {
      samples.push(await page.evaluate(async t=>{
        const b=entry.run.battle;
        b.advance(t-b.ms);
        await tick();await tick();
        const w=entry.stage.frame.warden;
        return {ms:b.ms,clip:w?.clip,elapsed:w?.elapsedMs,drawn:entry.stage.vfx.system.warnings.drawn};
      },10+50*i));
      await capture('warden-'+String(i).padStart(3,'0'));
    }
    await output('warden-frames.json',samples);
    return;
  }
  for(const [ms,name] of [[710,'unfurl'],[2100,'sweep'],[2310,'combo'],[2990,'tells'],[3220,'left'],[3680,'right'],[4200,'stagger']]) {
    const view=await page.evaluate(async t=>{
      const b=entry.run.battle;
      b.advance(t-b.ms);await tick();await tick();
      const boss=entry.stage.frame.warden;
      return [b.ms,boss?.clip,boss?.elapsedMs,entry.stage.vfx.system.warnings.drawn];
    },ms);
    console.log(name,view);
    await capture('lord-'+name);
  }
}
