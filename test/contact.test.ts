import assert from 'node:assert/strict';
import test from 'node:test';
import { CourtyardBattle } from '../game/battle.ts';
import { CourtyardRun } from '../game/controls.ts';
import { Journey } from '../game/journey.ts';
import { seededRandom, emptyRanks } from '../game/cards.ts';
import { divisions } from '../game/calligraphy.ts';
import { castOnScreen, heroPose } from '../game/pose.ts';
import { paintBattle } from '../game/overlay.ts';
import { add, delta, length } from '../game/field.ts';
import { CAMPAIGN } from '../game/waves.ts';

test('162 opening taps deliver three distinct beats, each one soldier', () => {
  for (const frame of [10,20,40]) for (const delay of [0,100,200,300,400,500])
    for (const dx of [-15,0,15]) for (const dy of [-15,0,15]) {
      const beats: [number,string][] = [];
      const r = new CourtyardRun(undefined,seededRandom(199),{
        onSignal: cue => beats.push([r.battle.ms,cue]),
      });
      r.restart();
      const b = r.battle;
      const until = (ms:number) => { while (b.ms < ms) r.update(Math.min(frame,ms-b.ms)); };
      until(delay);
      const q = r.camera.project(add(b.enemies[2].pos,{x:0,z:-1.3}));
      const tap = { x:q.x+dx, y:q.y+dy };
      r.press(0,tap); r.release(0,tap);
      until(1960);
      assert.deepEqual(beats.map(([,c])=>c),['light','backhand','heavy'],JSON.stringify({delay,frame,dx,dy,beats}));
      assert.deepEqual([b.kills,b.score.total,b.rage,b.health],[3,30,27,100]);
      if (!delay && !dx && !dy) assert.deepEqual(beats.map(([ms])=>ms),[320,560,860]);
    }
});

test('100 paired swipes: synchronous audio, 3 contacts vs 0, no feedback duplication on load', () => {
  for(let i=0; i<100; i++) for(const up of [true,false]) {
    let slot = '';
    const heard: unknown[] = [];
    const host = {read:()=>slot,write:(s:string)=>{slot=s;},feedback:(_:unknown,cue:string,tail?:boolean)=>{
      if (!['play','pause'].includes(cue)) heard.push([cue,tail]);
    }};
    const j = new Journey(host,{},undefined,199);
    j.action('primary');
    const r = j.run, b = r.battle;
    for (let f=0;f<9;f++) j.update(100);
    r.press(0,{x:180,y:390});
    j.update(100);
    r.release(0,{x:180,y:up ? 260:510});
    const cut = b.action!;
    assert.equal(cut.at,1000);
    assert.deepEqual([b.kills,cut.contacts!.length,cut.hold],up?[3,3,36]:[0,0,0]);
    assert.deepEqual(heard,up?[['backhand',true]]:[['wind',undefined]]);
    assert.equal(castOnScreen(b,false).length,3);
    assert.equal(castOnScreen(b,true).length,up?0:3);
    assert.ok(Math.abs(heroPose(b).arm)>0.9);
    if (up) assert.equal(b.enemies.length,0);
    j.background();
    const next = new Journey(host);
    next.action('primary');
    for(let n=0;n<31;n++) next.update(100);
    assert.equal(next.run.battle.kills,up?3:0);
    assert.equal(next.run.battle.action,undefined);
    assert.equal(heard.length,1);
  }
});

test('contact arc matches 155 degree cone at actual radius across eight view angles', () => {
  const run = new CourtyardRun();
  run.restart();
  const b = run.battle;
  b.move(b.enemies[0].pos);
  while(!b.action && b.ms<700) run.update(10);
  const cut = b.action!;
  assert.equal(cut.degrees,155);
  assert.equal(cut.radius,1.7);
  const segments=divisions(1.7,155*Math.PI/180);
  for(let i=0;i<8;i++) {
    const arcs: {x:number,y:number}[][] = [];
    paintBattle({text(){},rect(){},path(pts){if(pts.length===segments+1) arcs.push(pts);}},run);
    const arc = arcs[0];
    assert.ok(arc);
    for(let n=0;n<=segments;n++) {
      const angle=cut.angle+(n/segments-0.5)*155*Math.PI/180;
      const q=run.camera.project(add(cut.pos,{x:Math.cos(angle),z:Math.sin(angle)},1.7),0.045);
      assert.ok(Math.hypot(q.x-arc[n].x,q.y-arc[n].y)<1e-6);
    }
    run.activate('turn');
  }
  const score=b.score.total;
  run.update(100);run.update(80);
  assert.equal(castOnScreen(b,false).length,b.enemies.length);
  assert.equal(b.score.total,score);
});

test('return has its own contact but does not replay primary movement or audio',()=>{
  const sounds:string[]=[];
  const b=new CourtyardBattle(undefined,{ranks:{...emptyRanks(),return:1},signal:c=>sounds.push(c)});
  b.start();
  const target=b.enemies[0];
  target.hp=target.maxHp=200;
  target.pos=add(b.player,{x:0,z:-2});
  b.crescent({x:0,z:-1});
  const original=b.action;
  b.advance(250);
  assert.equal(b.action,original);
  assert.equal(b.effects.at(-1)?.kind,'return');
  assert.deepEqual(sounds,['backhand','echo']);
  assert.ok(target.hp<158);
});

test('roll, charge, execute, shock, interruption and reduced effects retain gameplay in all five scenes',()=>{
  for(const stage of CAMPAIGN.slice(0,5)) {
    const r=new CourtyardRun(undefined,seededRandom(199),{},[stage]);
    for(let n=0;n<3;n++) {
      r.restart();
      const b=r.battle;
      const start=b.player;
      assert.equal(b.action,undefined);
      b.roll(add(b.player,{x:0,z:3}));
      b.advance(120);
      assert.ok(heroPose(b).lift>.18 && heroPose(b).lift<.4);
      b.advance(120);
      assert.ok(Math.abs(length(delta(b.player,start))-3)<1e-6);
      assert.ok(b.beginCharge());
      b.advance(820);
      assert.ok(b.releaseCharge());
      assert.equal(b.action?.kind,'charge');
      const victim=b.enemies[0];
      victim.pos=add(b.player,{x:0,z:-2});
      victim.markUntil=b.ms+100;
      assert.ok(b.execute(victim));
      assert.equal(b.action?.contacts?.[0].id,victim.id);
      b.advance(350);
      b.rage=100;
      b.enemies[0].pos=add(b.player,{x:1,z:0});
      assert.ok(b.shock());
      assert.equal(b.action?.kind,'shock');
      assert.equal(b.rage,0);
      r.reducedEffects=true;
      let contacts=0;
      paintBattle({rect(){},text(){},path(_,ink){if(ink==='#112728') contacts++;}},r);
      assert.ok(contacts>0);
      assert.equal(castOnScreen(b,true).length,b.enemies.length);
    }
  }
  const b=new CourtyardBattle();
  b.start();
  b.advance(1500);
  b.beginCharge();
  b.advance(340);
  assert.equal(b.health,96);
  assert.equal(b.action?.kind,'hit');
  assert.equal(b.chargeAt,null);
  assert.equal(b.remaining('charge'),0);
});
