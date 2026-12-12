import assert from 'node:assert/strict';
import test from 'node:test';
import { CourtyardBattle } from '../game/battle.ts';
import { CourtyardRun } from '../game/controls.ts';
import { add, delta, length, unit } from '../game/field.ts';
import { Score } from '../game/score.ts';
import { courtyardArrivals } from '../game/waves.ts';

test('66 soldiers, 22 per batch, final six only at 60 seconds', () => {
  const arrivals = courtyardArrivals();
  assert.equal(arrivals.length, 66);
  assert.deepEqual(arrivals.slice(0, 3).map(e => e.hp), [13, 13, 13]);
  for (const [start, count] of [[0, 22], [20_000, 22], [40_000, 16]]) {
    const group = arrivals.filter(e => e.due >= start && e.due < start + 20_000);
    assert.equal(group.length, count);
    assert.deepEqual([...new Set(group.map(e => e.due))],
      Array.from({ length: 10 }, (_, i) => start + i * 2000));
  }
  assert.deepEqual(arrivals.slice(-6).map(e => e.due), Array(6).fill(60_000));
  assert.deepEqual(arrivals.slice(-6).map(e => e.id), [61, 62, 63, 64, 65, 66]);
});

function fastClear(battle: CourtyardBattle, until: number) {
  while (battle.phase === 'battle' && battle.ms < until) {
    const foe = battle.enemies.reduce<(typeof battle.enemies)[number] | undefined>((near, enemy) =>
      !near || length(delta(enemy.pos, battle.player)) < length(delta(near.pos, battle.player)) ? enemy : near, undefined);
    if (foe) {
      const direction = unit(delta(foe.pos, battle.player));
      const distance = length(delta(foe.pos, battle.player));
      battle.move(add(foe.pos, direction, 0.6));
      if (distance < 3.6 && battle.enemies.length >= 2) battle.crescent(direction);
      if (distance < 4.5 && battle.enemies.length >= 4) battle.shock();
      battle.execute();
    } else if (battle.nextLocation && battle.nextArrival.due - battle.ms <= 400) {
      battle.move(battle.nextLocation);
    }
    battle.advance(30);
  }
}

test('fast clear, 59-second background and countdown, then two wins with a clean replay', t => {
  const events: NonNullable<CourtyardBattle['result']>[] = [];
  const run = new CourtyardRun(result => events.push(result));
  run.activate('primary');
  const first = run.battle;
  fastClear(first, 59_000);
  assert.equal(first.ms, 59_010);
  assert.equal(first.kills, 60);
  assert.equal(first.enemies.length, 0);
  assert.equal(first.pending, 6);
  assert.equal(first.result, null);
  run.press(8, {x: 150, y: 180});
  run.background();
  for (let i = 0; i < 500; i++) run.update(100);
  assert.equal(first.ms, 59_010);
  assert.equal(first.pending, 6);
  run.release(8, {x: 150, y: 180});
  run.activate('primary');
  for (let i = 0; i < 29; i++) run.update(100);
  assert.equal(first.phase, 'countdown');
  assert.equal(first.ms, 59_010);
  run.update(100);
  assert.equal(first.phase, 'battle');
  assert.equal(first.ms, 59_010);
  first.advance(980);
  assert.equal(first.pending, 6);
  first.advance(10);
  assert.equal(first.pending, 0);
  assert.equal(first.enemies.length, 6);
  assert.equal(first.result, null);
  fastClear(first, 80_000);
  assert.equal(first.phase, 'won');
  assert.ok(first.ms >= 60_000 && first.ms <= 70_000, String(first.ms));
  assert.equal(first.kills, 66);
  assert.equal(first.score.parts.kills, 660);
  assert.equal(events.length, 1);
  first.advance(1000);
  assert.equal(events.length, 1);

  run.activate('primary');
  const second = run.battle;
  assert.notEqual(first, second);
  assert.equal(second.ms, 0);
  assert.equal(second.rage, 0);
  assert.deepEqual(second.score.parts, { kills: 0, combo: 0, skill: 0, clear: 0 });
  assert.equal(second.chargeAt, null);
  assert.deepEqual(second.enemies.map(enemy => enemy.id), [1, 2, 3]);
  assert.ok(second.effects.every(effect => effect.kind === 'dust'));
  assert.equal(second.remaining('crescent'), 0);
  fastClear(second, 80_000);
  assert.equal(second.phase, 'won');
  assert.equal(events.length, 2);
  assert.equal(events[1].kills, 66);
  assert.equal(events[1].parts.kills, 660);
  t.diagnostic('Effective combat time: ' + events.map(result => result.ms + ' ms').join(', '));
});

test('slow clear reaches the cap, leaves a FIFO backlog and drains it after 65 seconds', t => {
  const battle = new CourtyardBattle();
  battle.start();
  for (let i = 0; i < 650; i++) {
    // Isolate queue behavior from player death or incidental auto-attacks.
    for (const enemy of battle.enemies) enemy.recovery = 90_000;
    battle.advance(100);
  }
  assert.equal(battle.ms, 65_000);
  assert.equal(battle.enemies.length, 24);
  assert.equal(battle.pending, 42);
  assert.equal(battle.nextArrival?.id, 25);
  assert.equal(battle.phase, 'battle');
  assert.equal(battle.score.parts.clear, 0);
  for (const enemy of battle.enemies.slice(0, 3)) {
    enemy.markUntil = 100_000;
    enemy.pos = add(battle.player, { x: 0, z: -1 }, 3);
    assert.ok(battle.execute(enemy));
    battle.advance(350);
    assert.equal(battle.enemies.length, 24);
  }
  for (const enemy of battle.enemies) enemy.recovery = battle.ms;
  assert.equal(battle.enemies.at(-1)?.id, 27);
  assert.equal(battle.nextArrival?.id, 28);
  fastClear(battle, 140_000);
  assert.equal(battle.phase, 'won');
  assert.equal(battle.kills, 66);
  assert.equal(battle.pending, 0);
  assert.ok(battle.ms > battle.targetMs);
  t.diagnostic('Effective combat time with held queue: ' + battle.ms + ' ms');
});

test('standing near the first attack without input can die; replay resets battle state', () => {
  const run = new CourtyardRun();
  run.activate('primary');
  // Step out to the north corner and stop by running into the boundary.
  run.battle.move({ x: -7.5, z: -22 });
  while (run.battle.phase === 'battle' && run.battle.ms < 120_000) run.update(100);
  assert.equal(run.battle.phase, 'lost');
  assert.equal(run.battle.result?.health, 0);
  assert.equal(run.battle.result?.cleared, 0);
  assert.equal(run.battle.result?.parts.clear, 0);
  run.activate('primary');
  assert.equal(run.battle.phase, 'battle');
  assert.equal(run.battle.ms, 0);
  assert.equal(run.battle.health, 100);
  assert.equal(run.battle.kills, 0);
});

test('section 16 score example, expiry at 2.5 seconds and one-time awards', () => {
  const score = new Score();
  let stamp = 0;
  let id = 0;
  for (let phase = 0; phase < 2; phase++) {
    for (let i = 0; i < 8; i++) score.kill(++id, 10, stamp += 50, false);
    stamp += 2501;
  }
  for (let i = 1; i <= 62; i++) {
    stamp += 50;
    if (i === 10) score.dodge(stamp - 10);
    const previous = score.total;
    score.kill(++id, i === 10 || i === 20 ? 80 : 10, stamp, i === 10);
    if (i === 10) assert.equal(score.total - previous, 200);
  }
  score.kill(id, 500, stamp, true);
  score.finish(4);
  score.finish(4);
  assert.equal(score.total, 2085);
  assert.deepEqual(score.parts, { kills: 920, combo: 585, skill: 80, clear: 500 });
  score.expire(stamp + 2500);
  assert.equal(score.chain, 62);
  score.expire(stamp + 2501);
  assert.equal(score.chain, 0);
  score.dodge(stamp + 2501);
  score.hit();
  score.kill(++id, 10, stamp + 2502, false);
  assert.equal(score.chain, 1);
  assert.equal(score.parts.skill, 80);
});

test('gestures lock on hold or swipe, double tap rolls, and camera geometry round-trips after 45°', () => {
  const run = new CourtyardRun();
  run.activate('primary');
  const p = { x: 260, y: 200 };
  const emit = () => { run.press(1, p); run.release(1, p); };
  emit();
  run.update(100);
  emit();
  assert.ok(run.battle.remaining('roll') > 0);
  for (let i = 0; i < 3; i++) run.update(100);
  run.activate('turn');
  const target = { x: 2, z: -7 };
  assert.ok(length(delta(target, run.camera.ground(run.camera.project(target)))) < 1e-8);
  run.press(1, p);
  run.drag(1, {x: 304, y: 177});
  for (let i = 0; i < 4; i++) run.update(100);
  assert.equal(run.battle.chargeAt, null);
  run.release(1, {x: 304, y: 177});
  assert.equal(run.battle.remaining('crescent'), 2300);
  run.press(1, p);
  for (let i = 0; i < 4; i++) run.update(100);
  assert.notEqual(run.battle.chargeAt, null);
  run.drag(1, {x: 100, y: 370});
  run.release(1, {x: 100, y: 370});
  assert.equal(run.battle.remaining('charge'), 1600);
  assert.ok(run.battle.remaining('crescent') < 2300);
});

test('a committed crescent swipe keeps its direction when released near its start', () => {
  const run = new CourtyardRun();
  run.activate('primary');
  const [ahead, beside] = run.battle.enemies;
  ahead.pos = add(run.battle.player, { x: 0, z: -2 });
  beside.pos = add(run.battle.player, { x: 2, z: 0 });

  const start = { x: 180, y: 375 };
  run.press(1, start);
  run.drag(1, { x: 180, y: 315 });
  run.drag(1, start);
  run.release(1, start);

  assert.equal(run.battle.remaining('crescent'), 2300);
  assert.equal(run.battle.kills, 1);
  assert.ok(run.battle.enemies.includes(beside));
});

test('shock uses all rage without self-refill and replenishes no cooldown on a failed hold', () => {
  const b = new CourtyardBattle();
  b.start();
  assert.equal(b.shock(), false);
  b.rage = 100;
  for (const foe of b.enemies) foe.pos = add(b.player, { x: 1, z: 0 });
  assert.equal(b.shock(), true);
  assert.equal(b.rage, 0);
  assert.equal(b.kills, 3);
  assert.equal(b.beginCharge(), false);
  assert.equal(b.remaining('charge'), 0);
});

test('a late roll against an actual warning gives one perfect counter and stacks with execution', () => {
  const b = new CourtyardBattle();
  b.start();
  const [foe, ...others] = b.enemies;
  for (const other of others) other.recovery = 90_000;
  foe.pos = add(b.player, { x: 0.85, z: 0 });
  foe.recovery = 0;
  b.advance(10);
  assert.equal(foe.warning?.impact, 660);
  b.advance(520);
  assert.ok(b.roll(add(b.player, { x: -3, z: 0 })));
  b.advance(240);
  assert.equal(b.health, 100);
  foe.markUntil = b.ms + 1000;
  assert.ok(b.execute(foe));
  assert.equal(b.score.parts.skill, 80);
  assert.equal(b.score.counterUntil, -Infinity);
});
