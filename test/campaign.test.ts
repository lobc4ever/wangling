import assert from 'node:assert/strict';
import test from 'node:test';
import { CourtyardBattle, enemyDamage, warningsFor } from '../game/battle.ts';
import type { Enemy } from '../game/battle.ts';
import { seededRandom } from '../game/cards.ts';
import { CourtyardRun } from '../game/controls.ts';
import { delta, dot, length } from '../game/field.ts';
import { Score } from '../game/score.ts';
import { CAMPAIGN, endlessStage, ENEMIES, isBoss, isTwin, LIVE_LIMIT, MINIMUM_MS, stageArrivals } from '../game/waves.ts';
import type { EnemyKind, Stage } from '../game/waves.ts';
import { playStep } from './campaign-replay.ts';

const cost = (kind: EnemyKind) => kind === 'soldier' ? 1 : isBoss(kind) ? 12 : 4;
const numbers = [66, 72, 75, 78, 79, 90, 93, 96, 102, 100, 114, 117, 123, 126, 122, 132, 138, 141, 144, 151];
const bossAt = new Map([[5, ['general']], [10, ['captain']], [15, ['long', 'short']], [20, ['lord']]]);

function formation(stage: Stage, expectedBoss: readonly string[]) {
  const arrivals = stageArrivals(stage);
  assert.deepEqual(arrivals, stageArrivals(stage));
  assert.deepEqual(arrivals.filter(a => isBoss(a.kind)).map(a => a.kind), expectedBoss);
  assert.ok(arrivals.every(a => (a.due === MINIMUM_MS) === (isBoss(a.kind) || (a.kind === 'soldier' && a.route === 3))));
  assert.equal(arrivals.filter(a => a.kind === 'soldier' && a.due === MINIMUM_MS).length, 6);
  for (let i = 0; i < 3; i++) {
    const foot = arrivals.filter(a => a.kind === 'soldier' && a.due >= i * 20_000 && a.due < (i + 1) * 20_000);
    assert.equal(foot.length + (i === 2 ? 6 : 0), stage.troops[i]);
  }
  return arrivals;
}

test('each authored main formation replays with the exact counts, budgets, targets and final batches', () => {
  let budget = 0, count = 0, time = 0;
  for (const stage of CAMPAIGN) {
    const arrivals = formation(stage, bossAt.get(stage.number) ?? []);
    const spend = arrivals.reduce((n, a) => n + cost(a.kind), 0);
    assert.equal(spend, 66 + 6 * (stage.number - 1));
    assert.equal(arrivals.length, numbers[stage.number - 1]);
    budget += spend;
    count += arrivals.length;
    time += stage.targetMs;
  }
  assert.deepEqual([budget, count, time / 1000], [2460, 2159, 1418]);
});

test('endless reference layers preserve cadence, rotate bosses, mirror entrances and score at global stage', () => {
  const cases = [
    { layer: 1, budget: 186, foot: 154, killScore: 2180, spear: 14, boss: [] },
    { layer: 5, budget: 210, foot: 174, killScore: 2720, spear: 16, boss: ['general'] },
    { layer: 10, budget: 240, foot: 204, killScore: 3020, spear: 19, boss: ['captain'] },
    { layer: 15, budget: 240, foot: 192, killScore: 3400, spear: 21, boss: ['long', 'short'] },
    { layer: 20, budget: 240, foot: 204, killScore: 3020, spear: 24, boss: ['lord'] },
  ];
  for (const { layer, budget, foot, killScore, spear, boss } of cases) {
    const stage = endlessStage(layer);
    const arrivals = formation(stage, boss);
    assert.equal(stage.endless, layer);
    assert.equal(stage.number, 20 + layer);
    assert.equal(stage.targetMs, boss.length ? 90_000 : 72_000);
    assert.equal(arrivals.reduce((n, a) => n + cost(a.kind), 0), budget);
    assert.equal(stage.troops.reduce((a, b) => a + b), foot);
    assert.ok(stage.troops[0] >= stage.troops[1] && stage.troops[1] >= stage.troops[2]);
    assert.equal(enemyDamage('spear', layer), spear);
    assert.equal(enemyDamage('soldier', layer), 4);
    const score = new Score();
    for (const a of arrivals) score.kill(a.id, ENEMIES[a.kind].points, a.id * 3000, false);
    score.finish(stage.number);
    assert.deepEqual(score.parts, { kills: killScore, combo: 0, skill: 0, clear: (20 + layer) * 100 + 100 });
  }
  assert.equal(endlessStage(10).routes[0][0].x, -endlessStage(5).routes[0][0].x);
  assert.equal(endlessStage(25).elites?.at(-1)?.kind, 'general');
  assert.equal(enemyDamage('lord', 20, 18), 31);
  assert.equal(enemyDamage('lord', 20), 41);
});

function unitAt(kind: EnemyKind, x: number, z: number, id = 9001): Enemy {
  const hp = ENEMIES[kind].hp;
  return { id, kind, pos: { x, z }, facing: { x: 0, z: 1 }, hp, maxHp: hp, markUntil: 0,
    markedAtHalf: false, recovery: 0, warning: null, walking: false };
}

function focused(stage: number, foes: Enemy[]) {
  const battle = new CourtyardBattle(undefined, { stage: { ...CAMPAIGN[stage - 1],
    start: { x: 0, z: 0 }, troops: [0, 0, 6], elites: [] } });
  battle.start();
  battle.enemies.push(...foes);
  return battle;
}

test('at one vacant slot the final pair waits and both arrive together at the next vacancy', () => {
  const battle = new CourtyardBattle(undefined, { stage: CAMPAIGN[14] });
  battle.start();
  while (battle.nextArrival && battle.nextArrival.due < MINIMUM_MS) {
    battle.enemies.length = 0;
    battle.advance(Math.max(10, battle.nextArrival.due - battle.ms));
  }
  battle.enemies = Array.from({ length: 23 }, (_, i) => ({ ...unitAt('soldier', 0, 2, 9000 + i), recovery: 70_000 }));
  battle.advance(MINIMUM_MS - battle.ms);
  assert.equal(battle.enemies.length, 23);
  assert.equal(battle.nextArrival?.kind, 'long');
  battle.enemies.pop();
  battle.advance(10);
  const twins = battle.enemies.filter(e => isTwin(e.kind));
  assert.equal(battle.enemies.length, LIVE_LIMIT);
  assert.deepEqual(twins.map(e => e.kind), ['long', 'short']);
  assert.ok(length(delta(twins[0].pos, twins[1].pos)) >= 3);
  assert.ok(twins.every(e => length(delta(e.pos, battle.player)) >= 3));
  assert.equal(battle.pending, 6);
});

test('the captain reserves both slots, locks the gap and reverses the next volley below half', () => {
  const captain = unitAt('captain', 0, -4);
  const archer = unitAt('bow', 4, -2, 9002);
  const battle = focused(10, [captain, archer]);
  battle.advance(10);
  const [a, b] = warningsFor(captain);
  assert.equal(b.impact - a.impact, 450);
  assert.ok(Math.abs(length(delta(a.pos, b.pos)) - a.radius - b.radius - 2.2) < 1e-9);
  assert.equal(archer.warning, null);
  battle.advance(1000);
  assert.equal(captain.warning, b);
  assert.equal(archer.warning, null);
  captain.hp = 309;
  archer.recovery = 8000;
  battle.advance(2050);
  const [c, d] = warningsFor(captain);
  assert.deepEqual(c.pos, b.pos);
  assert.deepEqual(d.pos, a.pos);
  assert.equal(battle.health, 100);
});

test('shield takes forty percent head on, full damage from behind, and locks its push for 600 ms', () => {
  const shield = unitAt('shield', 0, -1.9);
  const battle = focused(7, [shield]);
  battle.advance(10);
  assert.equal(shield.warning?.move, 'push');
  assert.ok(battle.crescent({ x: 0, z: -1 }));
  assert.equal(shield.hp, 123);
  battle.advance(300);
  const locked = shield.warning!.direction!;
  battle.player = { x: 0, z: -3.7 };
  battle.advance(30);
  assert.deepEqual(shield.warning?.direction, locked);
  battle.advance(600);
  shield.recovery = 5000;
  battle.player = { x: 0, z: -4.1 };
  battle.advance(1400);
  assert.ok(battle.crescent({ x: 0, z: 1 }));
  assert.equal(shield.hp, 81);
});

test('twins alternate, and a survivor keeps health and waits one second before reengaging', () => {
  const long = unitAt('long', -2.7, 0);
  const short = unitAt('short', 2.7, 0, 9002);
  const battle = focused(15, [long, short]);
  battle.advance(10);
  const opening = long.warning!;
  assert.equal(short.warning, null);
  battle.advance(1400);
  assert.equal(short.warning?.start, opening.start + 1400);
  assert.equal(long.warning, null);
  long.markUntil = battle.ms + 1800;
  const health = short.hp;
  assert.ok(battle.execute(long));
  assert.equal(battle.score.parts.kills, 500);
  assert.equal(battle.score.parts.clear, 0);
  assert.equal(short.hp, health);
  assert.equal(short.warning, null);
  assert.equal(short.recovery, battle.ms + 1000);
  battle.advance(990);
  assert.equal(short.warning, null);
});

test('the lord completes the current attack, opens for exactly one second, then sweeps into two locked lanes', () => {
  const lord = unitAt('lord', 0, -3.5);
  const archer = unitAt('bow', 4, -2, 9002);
  archer.recovery = 20_000;
  const battle = focused(20, [lord, archer]);
  battle.advance(10);
  lord.hp = 480;
  assert.equal(lord.warning?.move, 'sweep');
  battle.advance(1200);
  assert.equal(lord.recovery, 2610);
  battle.advance(1400);
  assert.equal(lord.openingAt, 2610);
  battle.advance(1000);
  assert.equal(lord.warning?.move, 'sweep');
  archer.recovery = battle.ms;
  battle.advance(1200);
  const [first, second] = warningsFor(lord);
  assert.equal(first.start, 4810);
  assert.deepEqual([first.impact, second.impact], [5810, 6260]);
  assert.equal(archer.warning, null);
  assert.equal(dot(first.direction!, second.direction!), 1);
  battle.advance(1450);
  assert.equal(lord.recovery, 8060);
});

test('a fresh free run plays all twenty stages, drafts at the end of the campaign and clears stage 21', t => {
  const run = new CourtyardRun(undefined, seededRandom(199));
  run.activate('primary');
  const times = [];
  for (let stage = 1; stage <= 21; stage++) {
    const battle = run.battle;
    assert.equal(battle.stage.number, stage);
    if (stage === 20) run.reviveUsed = true; // Stand in for the existing run's future revive callback.
    while (battle.phase === 'battle' && battle.ms < 165_000) {
      playStep(battle);
      run.update(20);
      assert.ok(battle.enemies.length <= LIVE_LIMIT);
      assert.ok(battle.enemies.filter(e => e.kind !== 'soldier').flatMap(warningsFor).length <= 2);
    }
    assert.equal(battle.phase, 'won', JSON.stringify({
      stage, time: battle.ms, life: battle.health, kills: battle.kills, remain: battle.enemies.map(e => [e.kind, e.hp]),
    }));
    assert.ok(battle.ms >= MINIMUM_MS);
    assert.equal(battle.pending, 0);
    assert.equal(battle.kills, battle.arrivals.length);
    const offer = run.offer!;
    const score = run.total;
    times.push(battle.ms);
    run.activate('pick1');
    run.activate('primary');
    assert.equal(run.claimOffer(offer, 'all'), false);
    assert.equal(run.summary, null);
    assert.equal(run.total, score);
    assert.equal(run.battle.health, battle.health);
    assert.equal(run.battle.rage, battle.rage);
    assert.equal(run.reviveUsed, stage >= 20);
    if (offer[0].kind === 'card') assert.equal(run.battle.ranks[offer[0].id], offer[0].rank);
    if (stage === 21) assert.equal(battle.result!.parts.clear, 2100 + (battle.score.clean ? 100 : 0));
  }
  t.diagnostic('Effective times (ms): ' + times.join(', '));
});
