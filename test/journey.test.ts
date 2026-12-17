import test from 'node:test';
import assert from 'node:assert/strict';
import { Journey } from '../game/journey.ts';
import type { Host, Outcome } from '../game/journey.ts';
import { Book } from '../game/book.ts';
import { FIRST_VOLUME } from '../game/waves.ts';
import type { Stage } from '../game/waves.ts';
import { add, delta, length, unit } from '../game/field.ts';
import { CourtyardBattle } from '../game/battle.ts';
import { emptyRanks } from '../game/cards.ts';
import { standings, merge, pageOf } from '../game/standings.ts';
import { playStep } from './campaign-replay.ts';

function fixture(stages?: readonly Stage[], seed = 198) {
  let data = '', finishes = 0;
  const requests: ((result: Outcome) => void)[] = [];
  const host: Host = {
    read: () => data, write: s => { data = s; },
    video: (_, done) => { requests.push(done); return () => {}; },
  };
  const load = () => new Journey(host, { onFinish: () => finishes++ }, stages, seed);
  const game = load();
  game.action('primary');
  return { game, load, host, requests, count: () => finishes, save: () => JSON.parse(data) };
}

function advance(game: Journey, ms: number) {
  for (let i = 0; i < ms; i += 100) game.update(Math.min(ms - i, 100));
}
function down(game: Journey) {
  const b = game.run.battle;
  b.health = 1;
  const foe = b.enemies[0];
  foe.pos = { ...b.player };
  foe.warning = { pos: foe.pos, start: b.ms, impact: b.ms + 10, radius: 2 };
  game.update(10);
  assert.equal(b.phase, 'lost');
}
function clear(game: Journey, until = 90000) {
  const b = game.run.battle;
  while (b.ms < until && b.phase === 'battle') {
    const foe = b.enemies.sort((a, c) => length(delta(a.pos, b.player)) - length(delta(c.pos, b.player)))[0];
    if (foe) {
      const direction = unit(delta(foe.pos, b.player));
      b.move(add(foe.pos, direction, 0.6));
      if (length(delta(foe.pos, b.player)) < 3.6 && b.enemies.length >= 2) b.crescent(direction);
      if (b.enemies.length >= 4) b.shock();
      b.execute();
    } else if (b.nextLocation && b.nextArrival.due - b.ms <= 400) b.move(b.nextLocation);
    game.update(30);
  }
  if (until === 90000) assert.equal(b.phase, 'won');
}

test('pause and reload preserve active enemies, timers, queue, camera, credits, counter and cancel gestures', () => {
  const { game, load } = fixture();
  const b = game.run.battle;
  game.action('turn');
  advance(game, 2000);
  b.score.kill(77, 10, b.ms, false);
  b.score.dodge(b.ms);
  b.beginCharge();
  game.background();
  advance(game, 60000);
  const copy = load();
  assert.equal(copy.hasSave, true);
  assert.deepEqual(JSON.parse(JSON.stringify(copy.run.snapshot())), JSON.parse(JSON.stringify(game.run.snapshot())));
  copy.action('primary');
  advance(copy, 3000);
  assert.equal(copy.run.battle.ms, 2000);
  assert.equal(copy.run.battle.chargeAt, null);
  const score = copy.run.battle.score;
  score.kill(77, 10, 2000, false);
  assert.equal(score.total, 10);
  score.kill(78, 10, 2000, false);
  assert.equal(score.total, 50);
});

test('a saved delayed hit fires at its simulation time exactly once', () => {
  const opts = { ranks: { ...emptyRanks(), echo: 3 }, rage: 100 };
  const a = new CourtyardBattle(undefined, opts);
  a.start();
  a.shock();
  a.advance(300);
  a.pause();
  const b = new CourtyardBattle(undefined, opts);
  b.restore(structuredClone(a.snapshot()));
  for (const battle of [a,b]) {
    battle.resume(); battle.advance(3000); battle.advance(290);
    assert.equal(battle.effects.filter(e => e.kind === 'echo').length, 0);
    battle.advance(10);
    assert.equal(battle.effects.filter(e => e.kind === 'echo').length, 1);
  }
  assert.deepEqual(a.snapshot(), b.snapshot());
});

test('59s cold restore cannot skip the last six or advance in the background', () => {
  const { game, load } = fixture();
  clear(game, 59000);
  game.background();
  const copy = load();
  const b = copy.run.battle;
  assert.equal(b.pending, 6);
  copy.action('primary');
  advance(copy, 2000);
  copy.background(); advance(copy, 60000); copy.foreground();
  assert.equal(b.ms, 59010);
  copy.action('primary'); advance(copy, 3000 + 980);
  assert.equal(b.pending, 6);
  assert.equal(copy.run.offer, null);
  copy.update(10);
  assert.equal(b.enemies.length, 6);
  assert.equal(b.phase, 'battle');
});

test('revive at second 59 preserves the final wave, then a free choice consumes the hand once', () => {
  const { game, load, requests } = fixture();
  const b = game.run.battle;
  while (b.ms < 59000 && game.playing) {
    playStep(b);
    game.update(20);
  }
  assert.equal(b.ms, 59000);
  // Isolate the deadline: inject a lethal hit even if no attacker is left.
  b.health = 0;
  b.score.hit();
  (b as any).settle('lost');
  game.action('video');
  advance(game, 10000);
  requests[0]('complete'); requests[0]('complete');
  const copy = load();
  assert.equal(copy.run.reviveUsed, true);
  copy.action('primary');
  advance(copy, 3990);
  const restored = copy.run.battle;
  assert.equal(restored.ms, 59990);
  assert.equal(restored.health, 50);
  assert.equal(restored.pending, 6);
  assert.equal(copy.run.offer, null);
  copy.update(10);
  assert.equal(restored.enemies.length, 6);
  assert.equal(copy.run.offer, null);
  clear(copy);
  assert.equal(restored.score.parts.clear, 100);
  copy.action('pick1'); copy.action('primary'); copy.action('primary');
  assert.equal(copy.run.battle.stage.number, 2);
  assert.equal(copy.run.reviveUsed, true);
});

test('locked hand survives reload, cancel, load failure and double tap, free choice beats late completion', () => {
  const { game, load, requests } = fixture();
  clear(game);
  game.action('pick2');
  game.background();
  const copy = load();
  assert.deepEqual(copy.run.offer, game.run.offer);
  assert.equal(copy.run.selected, 1);
  copy.action('primary');
  const offer = copy.run.offer;
  const before = copy.run.battle.ms;
  for (const outcome of ['cancel', 'failed'] as const) {
    copy.action('video'); copy.action('video');
    advance(copy, 5000);
    assert.equal(copy.run.battle.ms, before);
    requests.at(-1)!(outcome);
    requests.at(-1)!('complete');
    assert.equal(copy.run.offer, offer);
  }
  assert.equal(requests.length, 2);
  copy.action('video'); copy.action('primary');
  requests.at(-1)!('complete');
  assert.equal(copy.run.battle.stage.number, 2);
  assert.equal(Object.values(copy.run.ranks).reduce((a,b) => a+b), 1);
  assert.equal(copy.run.claimOffer(offer!, 'all'), false);
  const next = load();
  assert.equal(next.run.battle.stage.number, 2);
  assert.equal(next.run.offer, null);
  assert.deepEqual(next.run.ranks, copy.run.ranks);
});

test('downed reload, cancel, failure, revive at 50, no extra tick or score, 2s protection, second down settles once', () => {
  const { game, load, requests, count } = fixture();
  game.run.battle.rage = 83;
  game.run.battle.score.kill(99, 10, 0, true);
  down(game);
  assert.equal(count(), 0);
  game.background();
  const copy = load();
  copy.action('primary');
  const b = copy.run.battle;
  assert.equal(copy.run.down, true);
  const before = [b.ms, b.rage, b.pending, b.enemies.length, copy.run.total];
  for (const state of ['failed','cancel'] as const) {
    copy.action('video'); requests.at(-1)!(state);
    assert.equal(b.health, 0); assert.equal(copy.run.reviveUsed, false);
  }
  copy.action('video');
  copy.background();
  requests.at(-1)!('complete'); requests.at(-1)!('complete');
  advance(copy, 30000);
  assert.equal(b.phase, 'paused');
  assert.equal(b.health, 50);
  assert.equal(b.score.clean, false);
  assert.equal(b.score.chain, 0);
  assert.equal(b.score.counterUntil, -Infinity);
  assert.ok(length(delta(b.enemies[0].pos, b.player)) >= 2.49);
  assert.deepEqual([b.ms, b.rage, b.pending, b.enemies.length, copy.run.total], before);
  const resumed = load();
  assert.equal(resumed.run.reviveUsed, true);
  resumed.action('primary'); advance(resumed, 3000);
  const current = resumed.run.battle;
  current.enemies[0].warning = { start: current.ms, impact: current.ms + 1990, radius: 10, pos: current.player };
  advance(resumed, 1990);
  assert.equal(current.health, 50);
  down(resumed);
  assert.equal(count(), 1);
  assert.equal(resumed.run.summary!.parts.clear, 0);
  assert.equal(resumed.run.settleNow(), false);
  resumed.action('video');
  assert.equal(requests.length, 3);
  assert.equal(load().hasSave, false);
  assert.equal(load().best?.total, 60);
});

for (const start of [1, 20]) {
  test('same-stage revive then all cards, once across ' + start + '–' + (start + 2) + ' (numbered fixture)', () => {
    const stages = [0,1,2].map(i => ({ ...FIRST_VOLUME[0], number: start + i }));
    const { game, load, requests } = fixture(stages);
    down(game);
    game.action('video'); requests.at(-1)!('complete');
    advance(game, 3000);
    let j = game;
    for (let i = 0; i < 3; i++) {
      clear(j);
      assert.ok(j.run.battle.ms >= 60000);
      const offer = j.run.offer!;
      assert.equal(j.run.battle.stage.number, start + i);
      j.action('video');
      requests.at(-1)!('complete'); requests.at(-1)!('complete');
      assert.equal(j.run.claimOffer(offer, 'all'), false);
      assert.equal(Object.values(j.run.ranks).reduce((a,b) => a+b), (i+1)*3);
      if (i < 2) {
        j = load();
        assert.equal(j.run.reviveUsed, true);
        j.action('primary'); advance(j, 3000);
      }
    }
    assert.equal(j.run.summary!.cleared, start + 2);
    assert.equal(j.run.summary!.stages.length, 3);
    assert.equal(requests.length, 4);
  });
}

test('campaign into endless: reload during the twins, revive at 20, take all at 20/21 and settle once at 22', t => {
  const { game, load, requests, count } = fixture(undefined, 199);
  let current = game;
  const times = [];
  const reload = () => {
    const { total, battle } = current.run;
    current.background();
    current = load();
    assert.ok(current.hasSave);
    assert.equal(current.run.total, total);
    assert.equal(current.run.battle.ms, battle.ms);
    assert.equal(current.run.battle.pending, battle.pending);
    assert.deepEqual(JSON.parse(JSON.stringify(current.run.battle.enemies)), JSON.parse(JSON.stringify(battle.enemies)));
    current.action('primary');
    if (current.run.battle.phase === 'countdown') advance(current, 3000);
  };
  for (let stage = 1; stage <= 21; stage++) {
    assert.equal(current.run.battle.stage.number, stage);
    if (stage === 20) {
      down(current);
      reload();
      current.action('video'); requests.at(-1)!('complete'); requests.at(-1)!('complete');
      assert.equal(current.run.battle.health, 50);
      advance(current, 3000);
    }
    let restored = false;
    while (current.playing && current.run.battle.ms < 165000) {
      const b = current.run.battle;
      if (!restored && ((stage === 15 && b.enemies.some(e => e.kind === 'short' && e.warning)) ||
          (stage >= 20 && b.ms >= 59000))) {
        restored = true;
        reload();
      }
      playStep(current.run.battle);
      current.update(20);
    }
    if (stage === 15 || stage >= 20) assert.ok(restored, 'resume point at stage ' + stage);
    const battle = current.run.battle;
    assert.equal(battle.phase, 'won', stage + ': ' + battle.ms);
    assert.ok(battle.ms >= 60000 && !battle.pending && !battle.enemies.length);
    times.push(battle.ms);
    if (stage >= 20) {
      reload();
      const total = current.run.total;
      const offer = current.run.offer!;
      current.action('video');
      requests.at(-1)!('complete'); requests.at(-1)!('complete');
      assert.equal(current.run.total, total);
      assert.equal(current.run.claimOffer(offer, 'all'), false);
      reload();
      assert.equal(current.run.reviveUsed, true);
    } else {
      current.action('pick1'); current.action('primary');
    }
  }
  assert.equal(current.run.battle.stage.number, 22);
  down(current);
  assert.equal(current.run.summary?.cleared, 21);
  assert.equal(count(), 1);
  assert.equal(requests.length, 3);
  assert.equal(load().best!.total, current.run.summary!.total);
  t.diagnostic('Stage 20 and 21 ms: ' + times.slice(-2) + ', total: ' + current.run.summary!.total);
});

test('settlement and three restarts invalidate delayed callbacks and only persist best', () => {
  const { game, load, requests, count } = fixture();
  for (let i = 0; i < 3; i++) {
    down(game);
    game.action('video');
    game.action('settle');
    assert.equal(count(), i+1);
    assert.equal(game.run.settleNow(), false);
    assert.equal(load().hasSave, false);
    game.action('primary');
    requests.at(-1)!('complete');
    assert.equal(game.run.battle.health, 100);
    assert.equal(game.run.reviveUsed, false);
    assert.equal(game.run.battle.ms, 0);
  }
});

test('hall confirmation, settings, denial, single board and explicit share allow-list', async () => {
  const { game, load, host, count } = fixture();
  let permissions = 0;
  host.authorize = async () => { permissions++; return 'denied'; };
  game.action('pause'); game.action('settings'); game.action('left'); game.action('back');
  game.action('hall'); game.action('new'); game.action('back');
  assert.equal(count(), 0);
  game.action('new'); game.action('confirm');
  assert.equal(count(), 1);
  assert.equal(load().settings.left, true);
  assert.equal(permissions, 0);
  game.action('pause'); game.action('settle');
  game.action('rank'); await Promise.resolve();
  assert.equal(game.access, 'denied');
  assert.equal(permissions, 1);
  const labels: string[] = [];
  const paint = () => new Book(game).paint({ text: s => labels.push(s), rect() {}, path() {} });
  paint();
  assert.ok(labels.includes('我'));
  game.action('back'); paint();
  game.action('share'); paint();
  assert.equal(game.shareText, '0 分 · 已清 0 关 · 最高 0 连 · 暂无联动');
  game.action('back'); game.action('hall'); paint();
  assert.equal(labels.filter(v => v === '总榜').length, 3);
  assert.doesNotMatch(labels.join(''), /助力|复活|全拿|免费|视频/);
});

test('ties skip rank, distinct users, personal row fixed, gap and better-only offline merges', () => {
  const score = (id: string, total: number, cleared: number) => ({ id, total, cleared });
  const rows = standings([score('a', 28000, 12), score('b', 28000, 12), score('c', 28000, 11),
    score('d', 8200, 4), score('e', 9000, 4)].map((best, i) =>
    ({ user: i === 3 ? 'c' : best.id, name: '行者', best })));
  assert.deepEqual(rows.map(r => r.rank), [1,1,3,4]);
  assert.equal(pageOf(rows, 'c', 10).own?.rank, 3);
  assert.match(pageOf(rows, 'c', 0).tip, /1 关/);
  assert.match(pageOf(rows, 'e', 0).tip, /19000 分/);
  const old = rows[2].best;
  assert.equal(merge(old, score('worse', 27999, 13)), old);
  assert.equal(merge(old, score('c', 29000, 12)), old);
  assert.equal(merge(old, score('new', 28000, 12))?.id, 'new');
});
