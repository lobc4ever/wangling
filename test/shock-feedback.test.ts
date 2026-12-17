import test from 'node:test';
import assert from 'node:assert/strict';
import {CourtyardRun} from '../game/controls.ts';
import {heroMotion} from '../game/motion.ts';

function cast() {
  const r = new CourtyardRun();
  r.restart();
  r.camera.useBattleLens();
  const b = r.battle;
  b.startedMoving = true;
  b.enemies.length = 0;
  b.rage = 100;
  assert.ok(b.shock());
  r.update(100);
  r.update(20);
  return r;
}

test('Shock contact holds only the sampled pose, including on a miss', () => {
  const r = cast(), b = r.battle;
  const contact = heroMotion(b).ms;
  assert.equal(b.action?.contacts?.length, 0);
  r.onShockImpact(112,32,.085);
  r.update(20);
  assert.equal(b.ms,140);
  assert.equal(heroMotion(b,r.shockPoseAge).ms,contact);
  assert.ok(Math.abs(r.camera.focus.x-b.player.x)>.001);
  r.onShockImpact(112,32,.085);
  r.update(20);
  assert.ok(heroMotion(b,r.shockPoseAge).ms>contact);
  r.update(100);
  r.update(100);
  assert.equal(r.shockPoseAge,undefined);
  assert.equal(r.camera.focus.x,b.player.x);
  assert.equal(b.effects.filter(e=>e.kind==='shock').length,1);
  assert.equal(b.rage,0);
});

test('No shake during a warning, when ink is off, or with reduced effects', () => {
  for (const state of ['warning','off','reduced']) {
    const r = cast(), b = r.battle;
    r.onShockImpact(112,32,.085);
    if(state==='warning') {
      const source = new CourtyardRun();
      source.restart();
      const e=source.battle.enemies[0];
      e.warning={pos:e.pos,radius:1.1,start:0,impact:600};
      b.enemies.push(e);
    }
    if(state==='off') r.ink='off';
    if(state==='reduced') r.reducedEffects=true;
    r.update(10);
    assert.equal(r.camera.focus.x,b.player.x,state);
  }
});

test('No stale feedback after restart or across a late render', () => {
  const r = cast();
  r.onShockImpact(112,32,.085);
  r.restart();
  assert.equal(r.shockPoseAge,undefined);
  r.battle.rage=100;
  assert.ok(r.battle.shock());
  r.update(100);
  r.update(100);
  r.onShockImpact(112,32,.085);
  assert.equal(r.shockPoseAge,undefined);
  assert.equal(r.camera.focus.x,r.battle.player.x);
});
