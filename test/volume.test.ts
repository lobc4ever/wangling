import assert from 'node:assert/strict';
import test from 'node:test';
import { CourtyardBattle } from '../game/battle.ts';
import type { Enemy } from '../game/battle.ts';
import { CARD_IDS, Draft, emptyRanks, seededRandom } from '../game/cards.ts';
import type { Card, Order } from '../game/cards.ts';
import { CourtyardRun } from '../game/controls.ts';
import { Journey } from '../game/journey.ts';
import type { RunResult } from '../game/controls.ts';
import { add, delta, dot, length, unit } from '../game/field.ts';
import type { Point } from '../game/field.ts';
import { FIRST_VOLUME, stageArrivals } from '../game/waves.ts';

test('five authored formations use the correct batches, targets and reinforcements', () => {
  const count = [66, 72, 75, 78, 79];
  const targets = [65, 66, 67, 68, 75];
  for (const [index, stage] of FIRST_VOLUME.entries()) {
    const arrivals = stageArrivals(stage);
    assert.equal(arrivals.length, count[index]);
    assert.equal(stage.targetMs, targets[index] * 1000);
    for (const [batch, size] of stage.troops.entries()) {
      assert.equal(arrivals.filter(e => e.kind === 'soldier' &&
        Math.min(Math.floor(e.due / 20_000), 2) === batch).length, size);
    }
    assert.equal(arrivals.filter(e => e.kind === 'soldier' && e.due === 60_000).length, 6);
    assert.ok(arrivals.every((e, i) => e.id === i + 1));
  }
  assert.deepEqual(stageArrivals(FIRST_VOLUME[2]).filter(e => e.kind === 'spear').map(e => e.due), [22_000]);
  assert.deepEqual(stageArrivals(FIRST_VOLUME[3]).filter(e => e.kind === 'spear').map(e => e.due), [18_000, 20_000]);
  assert.equal(stageArrivals(FIRST_VOLUME[4]).find(e => e.kind === 'general')?.due, 60_000);
});

test('deal locks through pause and invalid or repeated claims never advance it', () => {
  const draft = new Draft(seededRandom(198));
  const picks = draft.open();
  assert.equal(picks, draft.open());
  assert.equal(new Set(picks.map(p => p.id)).size, 3);
  assert.ok(picks[0].kind === 'card' && CARD_IDS.indexOf(picks[0].id) < 4);
  assert.ok(picks[1].kind === 'card' && CARD_IDS.indexOf(picks[1].id) >= 4);
  assert.equal(draft.claim(picks, -1), false);
  assert.equal(draft.claim(picks, 0), true);
  assert.equal(draft.claim(picks, 0), false);
  assert.equal(draft.ranks[picks[0].id], 1);
});

test('unseen partner is guaranteed on the third qualifying offer and five stars retire a card', () => {
  const draws = [0, 0.9, 0, 0, 0, 0, 0, 0];
  const draft = new Draft(() => draws.shift() ?? 0);
  for (let i = 0; i < 6; i++) {
    const offer = draft.open();
    assert.equal(new Set(offer.map(p => p.id)).size, 3);
    if (i === 1 || i === 2) assert.ok(!offer.some(p => p.id === 'sigil'));
    // The partner can naturally appear in an earlier slot on the guaranteed round.
    if (i === 3) assert.ok(offer.some(p => p.id === 'sigil'));
    const index = offer.findIndex(p => p.id === 'return');
    if (i < 5) assert.ok(draft.claim(offer, index));
    else assert.equal(index, -1);
  }
  assert.equal(draft.ranks.return, 5);
});

test('filling all eight ranks leaves three distinct one-stage orders, including with a single card remaining', () => {
  const draft = new Draft(seededRandom(198));
  for (let round = 0; round < 40 && Object.values(draft.ranks).some(rank => rank < 5); round++) {
    const choices = draft.open();
    const available = Object.values(draft.ranks).filter(rank => rank < 5).length;
    assert.equal(choices.filter(pick => pick.kind === 'card').length, Math.min(available, 3));
    assert.ok(draft.claim(choices, 'all'));
  }
  assert.deepEqual(Object.values(draft.ranks), Array(8).fill(5));
  const orders = draft.open();
  assert.deepEqual(orders.map(p => p.id).sort(), ['perfect', 'shield', 'wide']);
  assert.ok(draft.claim(orders, orders.findIndex(p => p.id === 'shield')));
  assert.deepEqual(draft.nextOrders, ['shield']);
  const b = new CourtyardBattle(undefined, { orders: draft.nextOrders });
  assert.equal(b.shield, 12);
  assert.equal(new CourtyardBattle().shield, 0);
});

function spar(ranks: Partial<Record<Card, number>>, orders: Order[] = []) {
  const battle = new CourtyardBattle(undefined, { ranks: { ...emptyRanks(), ...ranks }, orders });
  battle.start();
  battle.enemies.length = 0;
  let id = 100;
  const foe = (x: number, z: number, hp: number, kind: Enemy['kind'] = 'soldier'): Enemy => {
    const enemy = {
      id: id++, kind, pos: add(battle.player, { x, z }), hp, maxHp: hp,
      facing: { x: 0, z: -1 }, markUntil: 0, markedAtHalf: false,
      recovery: 90_000, warning: null, walking: false,
    };
    battle.enemies.push(enemy);
    return enemy;
  };
  return { battle, foe };
}

test('fixed inputs distinguish all four link thresholds and anchor delayed attacks', () => {
  for (const powered of [false, true]) {
    const rank = powered ? 3 : 2;
    {
      const { battle, foe } = spar({ return: rank, sigil: 2 });
      const armored = foe(0, -2.5, 200, 'spear');
      armored.crackedUntil = 2000;
      const behind = foe(0, -6.3, 80);
      assert.ok(battle.crescent({ x: 0, z: -1 }));
      battle.move({ x: 8, z: -4 });
      battle.advance(250);
      assert.equal(behind.hp, powered ? 59 : 80);
      assert.equal(armored.hp, powered ? 130 : 134);
    }
    {
      const { battle, foe } = spar({ fracture: rank, drum: 2 });
      const elite = foe(0, -5, 130, 'spear');
      elite.warning = { pos: elite.pos, start: 310, impact: 1210, radius: 0.6 };
      elite.recovery = 0;
      for (const z of [-3.1, -3.55, -4]) foe(0, z, 13);
      assert.ok(battle.beginCharge());
      battle.advance(820);
      assert.ok(battle.releaseCharge());
      assert.equal(battle.kills, 3);
      assert.equal(battle.rage, 33);
      assert.equal(elite.warning === null, powered);
      if (powered) assert.equal(elite.recovery, 1420);
    }
    {
      const { battle, foe } = spar({ shadow: rank, lantern: 2 });
      const marked = foe(0, -0.5, 40);
      marked.markUntil = 2000;
      const other = foe(2, -0.4, 110);
      assert.ok(battle.execute(marked));
      assert.ok(length(delta(other.pos, battle.player)) < 1);
      battle.advance(350);
      assert.ok(battle.roll(add(battle.player, { x: -3, z: 0 })));
      battle.advance(600);
      assert.equal(other.hp, powered ? 70 : 94);
    }
    {
      const { battle, foe } = spar({ echo: rank, armor: 2 });
      const guard = foe(0, 0, 140);
      guard.warning = { pos: guard.pos, start: 0, impact: 120, radius: 1.15 };
      assert.ok(battle.roll(add(battle.player, {x: 3, z: 0})));
      battle.advance(240);
      assert.equal(battle.armorShield, 5);
      const distant = foe(0, -6, 125);
      battle.rage = 100;
      assert.ok(battle.shock());
      battle.advance(600);
      assert.equal(distant.hp, powered ? 93 : 125);
      assert.equal(battle.rage, 0);
    }
  }
});

test('military orders alter the strike, dodge and shield while a blocked hit still breaks the chain', () => {
  const { battle, foe } = spar({}, ['wide', 'perfect', 'shield']);
  const target = foe(0, -4.1, 13);
  assert.ok(battle.crescent({ x: 0, z: -1 }));
  assert.equal(target.hp, 0);
  const warning = foe(0, 0, 120);
  warning.warning = { pos: warning.pos, start: 0, impact: 200, radius: 1.15 };
  assert.ok(battle.roll(add(battle.player, {x: 3, z: 0})));
  battle.advance(240);
  assert.ok(battle.score.counterUntil > 0);
  warning.warning = { pos: battle.player, start: 0, impact: 250, radius: 1.15 };
  battle.advance(10);
  assert.equal(battle.shield, 8);
  assert.equal(battle.health, 100);
  assert.equal(battle.score.chain, 0);
  assert.equal(battle.score.clean, false);
});

test('Cold Pool right-side spears announce separately and a left-side exit stays open', () => {
  const battle = new CourtyardBattle(undefined, { stage: FIRST_VOLUME[3] });
  battle.start();
  const firsts: Record<number, { start: number; impact: number; pos: Point }> = {};
  while (battle.ms < 24_000) {
    // Let the two actual queue entries approach while keeping the foot soldiers out of this check.
    for (const foe of battle.enemies) if (foe.kind === 'soldier') {
      foe.recovery = 90_000;
      foe.markUntil = 1000 + battle.ms;
      foe.pos = add(battle.player, { x: -1, z: 0 });
    }
    const foot = battle.enemies.find(e => e.kind === 'soldier');
    if (foot) battle.execute(foot);
    if (battle.ms === 20_100) battle.player = { x: 8, z: 0 };
    for (const foe of battle.enemies) if (foe.kind === 'spear' && foe.warning) {
      firsts[foe.id] ??= foe.warning;
      assert.equal(foe.warning.impact - foe.warning.start, 900);
      assert.ok(foe.warning.direction);
    }
    battle.advance(10);
  }
  const [a, b] = Object.values(firsts);
  assert.ok(a && b);
  assert.ok(b.start - a.start >= 700);
  assert.ok(a.pos.z < 0 && b.pos.z > 0);
});

function play(battle: CourtyardBattle, until = 110_000) {
  while (battle.phase === 'battle' && battle.ms < until) {
    if (battle.chargeAt !== null) {
      if (battle.ms - battle.chargeAt >= 820) battle.releaseCharge();
      battle.advance(20);
      continue;
    }
    const urgent = battle.enemies.find(e => {
      const w = e.warning;
      if (!w || w.impact - battle.ms > 125) return false;
      const rel = delta(battle.player, w.pos);
      if (!w.direction) return length(rel) <= w.radius + 0.35;
      return dot(rel, w.direction) >= -0.35 && dot(rel, w.direction) <= (w.reach ?? 0) + 0.35 &&
        Math.abs(dot(rel, { x: -w.direction.z, z: w.direction.x })) < 0.95;
    });
    if (urgent?.warning) {
      const direction = urgent.warning.direction ? { x: -urgent.warning.direction.z, z: urgent.warning.direction.x }
        : unit(delta(battle.player, urgent.pos));
      const target = add(battle.player, direction, 5);
      if (!battle.roll(target)) battle.move(target);
      battle.advance(20);
      continue;
    }
    const near = [...battle.enemies].sort((a, b) => length(delta(a.pos, battle.player)) - length(delta(b.pos, battle.player)));
    const foe = near[0];
    if (foe) {
      const distance = length(delta(foe.pos, battle.player));
      const heading = unit(delta(foe.pos, battle.player));
      if (!battle.execute() && !(battle.rage === 100 && (near.length > 3 || foe.kind === 'general') &&
          distance < 4.7 && battle.shock())) {
        if (foe.kind === 'general' && foe.recovering && distance < 2.7 && foe.recovery - battle.ms > 850) {
          battle.beginCharge();
        }
        if (distance < 3.52) battle.crescent(heading);
        if (foe.kind === 'general' && foe.warning && distance < 4.2) {
          battle.move(add(battle.player, heading, -5));
        } else {
          battle.move(add(foe.pos, heading, 0.7));
        }
      }
    } else if (battle.nextArrival && battle.nextLocation && battle.nextArrival.due - battle.ms <= 400) {
      battle.move(battle.nextLocation);
    }
    battle.advance(20);
  }
}

test('normal action APIs clear all five maps, freeze each draft, carry run state and finish once', t => {
  const results: RunResult[] = [];
  const run = new CourtyardRun(undefined, seededRandom(198), { onFinish: result => results.push(result) }, FIRST_VOLUME);
  run.activate('primary');
  for (const stage of FIRST_VOLUME) {
    const battle = run.battle;
    assert.equal(battle.stage.number, stage.number);
    play(battle);
    assert.equal(battle.phase, 'won', [stage.name, battle.ms, battle.health, battle.kills,
      ...battle.enemies.map(e => e.kind + ':' + e.hp)].join(' '));
    assert.equal(battle.kills, battle.arrivals.length);
    assert.equal(battle.result?.parts.kills, [660, 720, 820, 920, 1280][stage.number - 1]);
    assert.ok(battle.ms >= 60_000);
    const offer = run.offer!;
    const frozenAt = battle.ms;
    run.background();
    run.update(10_000);
    assert.equal(run.offer, offer);
    assert.equal(battle.ms, frozenAt);
    const total = run.total;
    run.activate('pick1');
    assert.equal(run.offer, offer);
    run.activate('primary');
    assert.equal(run.claimOffer(offer, 'all'), false);
    if (stage.number < 5) {
      assert.equal(run.battle.health, battle.health);
      assert.equal(run.battle.rage, battle.rage);
      assert.equal(run.battle.score.chain, 0);
      assert.equal(run.total, total);
      assert.equal(run.battle.ms, 0);
      if (offer[0].kind === 'card') assert.equal(run.battle.ranks[offer[0].id], offer[0].rank);
    }
  }
  assert.equal(results.length, 1);
  assert.equal(results[0].cleared, 5);
  assert.equal(results[0].kills, 370);
  t.diagnostic('Effective times (ms): ' + results[0].stages.map(result => result.ms).join(', '));
  run.activate('primary');
  assert.equal(run.battle.stage.number, 1);
  assert.equal(run.total, 0);
  assert.equal(run.battle.health, 100);
  assert.ok(Object.values(run.ranks).every(rank => !rank));
});

test('five real stages with cold boots before and after every free pick produce the same results as uninterrupted play', t => {
  let save = '', finishes = 0;
  const load = () => new Journey({ read: () => save, write: s => { save = s; } },
    { onFinish: () => finishes++ }, FIRST_VOLUME, 198);
  const baseline = new CourtyardRun(undefined, seededRandom(198), {}, FIRST_VOLUME);
  baseline.activate('primary');
  let j = load();
  for (const stage of FIRST_VOLUME) {
    j.action('primary');
    for (let i = 0; i < 30 && j.run.battle.phase === 'countdown'; i++) j.update(100);
    assert.equal(j.run.battle.stage.number, stage.number);
    play(j.run.battle);
    play(baseline.battle);
    assert.equal(j.run.battle.phase, 'won');
    j = load();
    assert.equal(j.hasSave, true);
    assert.deepEqual(j.run.offer, baseline.offer);
    assert.deepEqual(j.run.battle.result, baseline.battle.result);
    j.action('primary'); j.action('pick1'); j.action('primary');
    baseline.activate('pick1'); baseline.activate('primary');
    if (stage.number < FIRST_VOLUME.length) j = load();
  }
  assert.equal(finishes, 1);
  assert.deepEqual(j.run.summary, baseline.summary);
  assert.equal(load().hasSave, false);
  assert.equal(load().best?.total, baseline.summary!.total);
  t.diagnostic('Restored total: ' + j.run.summary!.total + ', kills: ' + j.run.summary!.kills);
});

test('the general can fall first, with healing and stage score awarded exactly once at full clear', () => {
  const battle = new CourtyardBattle(undefined, { stage: FIRST_VOLUME[4], health: 65 });
  battle.start();
  play(battle, 60_000);
  const general = battle.enemies.find(e => e.kind === 'general')!;
  assert.ok(general);
  assert.equal(general.maxHp, 480);
  general.recovery = battle.ms + 3200;
  for (const foe of battle.enemies) foe.recovery = general.recovery;
  battle.advance(Math.max(610, battle.remaining('crescent')));
  battle.player = add(general.pos, { x: 1, z: 0 });
  general.hp = 135;
  assert.equal(battle.executable(general), false);
  assert.ok(battle.crescent({x: -1, z: 0}));
  assert.equal(battle.executable(general), true);
  const hp = battle.health;
  assert.ok(battle.execute(general));
  assert.equal(battle.health, hp);
  assert.equal(battle.score.parts.clear, 0);
  for (const foe of battle.enemies) foe.recovery = battle.ms;
  play(battle);
  assert.equal(battle.phase, 'won');
  assert.equal(battle.health, Math.min(100, hp + 20));
  const result = battle.result;
  battle.advance(30_000);
  assert.equal(battle.result, result);
});
