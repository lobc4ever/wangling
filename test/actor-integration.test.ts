import test from 'node:test';
import assert from 'node:assert/strict';
import { CourtyardBattle } from '../game/battle.ts';
import type { Enemy } from '../game/battle.ts';
import { heroMotion, enemyMotion } from '../game/motion.ts';
import { Journey } from '../game/journey.ts';
import { wechatHost } from '../game/platform.ts';

function arena() {
  const b=new CourtyardBattle();
  b.arrivals.length=0;
  b.start();
  b.player={x:0,z:0};
  return b;
}
function foe(kind:Enemy['kind']): Enemy {
  return {id:1,kind,hp:500,maxHp:1000,pos:{x:0,z:-3},facing:{x:0,z:1},markUntil:0,
    markedAtHalf:false,recovery:0,warning:null,walking:false};
}

test('continuous movement blends into long run, contact, resumed stride and braking',()=>{
  const b=arena();
  b.move({x:0,z:-21});
  b.advance(2390);
  assert.equal(heroMotion(b).clip,'Run');
  for (const [dt,weight] of [[10,0],[200,.5],[200,1]]) {
    b.advance(dt);
    assert.equal(heroMotion(b).blend,weight);
  }
  b.enemies.push({...foe('soldier'),pos:{x:0,z:b.player.z-.9},recovery:10000});
  b.advance(10);
  assert.deepEqual(heroMotion(b),{clip:'Run_Long_Attack',ms:180});
  b.enemies.length=0;
  b.advance(240);
  assert.equal(heroMotion(b).clip,'Run_Long');
  b.advance(1700);
  assert.equal(heroMotion(b).clip,'Run_Brake');
});

test('short banner windup includes F48 through F66 and rejects replayed contacts',()=>{
  const b=arena(), e=foe('short');
  b.enemies.push(e);
  const access=b as unknown as {twinTurn:string;land(enemy:Enemy,w:NonNullable<Enemy['warning']>):void;invulnerableUntil:number};
  access.twinTurn='short';
  b.advance(10);
  const w=e.warning!;
  b.advance(800);
  assert.deepEqual(enemyMotion(b,e),{clip:'SweepWindup',ms:800});
  b.advance(290);
  assert.equal(b.health,100);
  b.advance(10);
  assert.equal(b.health,82);
  assert.equal(e.lastImpactAt! - w.start,1100);
  access.invulnerableUntil=0;
  access.land(e,w);
  access.land(e,{...w});
  assert.equal(b.health,82);
  b.advance(10);
  assert.deepEqual(enemyMotion(b,e),{clip:'SweepRecovery',ms:10});
});

test('warden second phase keeps one clock through both lanes and stagger',()=>{
  const b=arena(), e=foe('lord');
  e.pos.z=-3.5;
  b.enemies.push(e);
  b.advance(10);
  assert.equal(enemyMotion(b,e).clip,'PhaseShift_Unfurl');
  for(const t of [1000,2200,3200,3650,5440]) {
    b.advance(t+10-b.ms);
    assert.deepEqual(enemyMotion(b,e),{clip:'Combo_P2',ms:t-1000});
    if(t===2200)assert.deepEqual([e.warning!.side,e.secondWarning!.side],['L','R']);
    if(t===3200)assert.equal(e.warning!.side,'R');
  }
  assert.equal(e.recovery,5460);
});

test('quality and diagnostics persist from both hall and pause',()=>{
  let saved='';
  const host={read:()=>saved,write:(s:string)=>{saved=s;}};
  const j=new Journey(host);
  j.action('settings');
  j.action('quality');j.action('diagnostics');
  assert.equal(new Journey(host).run.ink,'mid');
  j.action('back');j.action('primary');j.action('pause');j.action('settings');
  j.action('quality');
  assert.equal(j.run.reducedEffects,true);
  j.action('quality');
  const reopened=new Journey(host);
  assert.equal(reopened.run.ink,'off');
  assert.equal(reopened.settings.diagnostics,true);
  j.action('quality');
  assert.equal(j.run.ink,'high');
});

test('image encoder unavailable falls back to the explicit public share title only',()=>{
  const sent:object[]=[];
  const host=wechatHost({getStorageSync:()=>'',setStorageSync(){},
    createCanvas(){throw Error('unavailable');},shareAppMessage(d){sent.push(d);}});
  host.share!('雁津关 · 320 分');
  assert.deepEqual(sent,[{title:'雁津关 · 320 分'}]);
});
