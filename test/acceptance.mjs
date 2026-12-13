// Observe each 10 ms combat tick, including ticks inside slower render frames.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { PAIRS } from '../game/cards.ts';
import { Journey } from '../game/journey.ts';
import { playStep } from './campaign-replay.ts';

function play(seed, pair, frameMs, inputMs) {
  let slot;
  const host = { read: () => slot, write: data => { slot = data; } };
  const j = new Journey(host, {}, undefined, seed);
  j.action('primary');
  const stages = [];
  let activeMs = 0, firstLink = null;
  for (let n = 1; n <= 22; n++) {
    const b = j.run.battle;
    assert.equal(b.stage.number, n);
    const row = { n, map: b.stage.model, target: b.targetMs, peak: 0, queue: 0, emptyMs: 0, breaks: [],
      hit: false, down: false, finalWave: null, link: null, autoOnly: [0,0,0] };
    const blows = new Map();
    const damage = b.damage.bind(b);
    b.damage = (enemy, amount, cast, segment) => {
      const hits = (blows.get(enemy.id) ?? 0) + (segment?.kind === 'auto' ? 1 : Infinity);
      blows.set(enemy.id, hits);
      const contact = damage(enemy, amount, cast, segment);
      if (enemy.kind === 'soldier' && !enemy.hp && Number.isFinite(hits)) row.autoOnly[Math.min(2, hits-1)]++;
      return contact;
    };
    let empty = 0, chain = 0;
    const step = b.step.bind(b);
    b.step = () => {
      step();
      const entered = b.arrivals.length - b.pending;
      assert.equal(b.enemies.length + b.kills, entered);
      assert.ok(b.enemies.length <= 24);
      if (b.ms < 60000) {
        assert.ok(b.pending >= 6);
        assert.equal(j.run.offer, null);
      } else if (row.finalWave === null && b.pending === 0) row.finalWave = b.ms;
      row.peak = Math.max(row.peak, b.enemies.length);
      let due = entered;
      while (b.arrivals[due]?.due <= b.ms) due++;
      row.queue = Math.max(row.queue, due - entered);
      empty = b.enemies.length || !b.pending ? 0 : empty + 10;
      row.emptyMs = Math.max(row.emptyMs, empty);
      if (chain && !b.score.chain) row.breaks.push(b.ms);
      chain = b.score.chain;
    };
    for (let elapsed = 0; b.phase === 'battle' && elapsed < 180000; elapsed += frameMs) {
      if (elapsed % inputMs === 0) playStep(b);
      j.update(frameMs);
    }
    activeMs += b.ms;
    Object.assign(row, { ms: b.ms, kills: b.kills, health: b.health, hit: !b.score.clean, down: j.run.down,
      chain: b.score.bestChain, score: j.run.total });
    stages.push(row);
    if (row.down) break;
    assert.equal(b.phase, 'won', JSON.stringify(row));
    assert.ok(b.ms >= 60000 && row.finalWave >= 60000 && b.pending === 0);
    assert.equal(b.kills, b.arrivals.length);
    assert.equal(b.score.parts.clear, n * 100 + (b.score.clean ? 100 : 0));
    assert.ok(row.emptyMs <= 2000, JSON.stringify(row));
    const hand = j.run.offer;
    assert.equal(hand.length, 3);
    const priority = [pair.active, pair.partner, 'return', 'shadow', 'echo', 'fracture', 'armor', 'drum', 'sigil', 'lantern'];
    const choice = priority.map(id => hand.findIndex(p => p.id === id)).find(i => i >= 0) ?? 0;
    row.pick = hand[choice].id;
    j.action('pick' + (choice + 1));
    j.update(5000);
    assert.equal(b.ms, row.ms);
    j.action('primary');
    if (!firstLink && j.links.length) firstLink = { n, name: j.links[0] };
    row.link = j.links.join('/');
    assert.equal(j.run.battle.stage.number, n + 1);
    assert.equal(j.run.total, row.score);
    assert.equal(j.run.reviveUsed, false);
  }
  return { seed, pair: pair.name, frameMs, inputMs, firstLink, activeMs, stages };
}

// Same deal at different reaction cadences. Retain the slow runs, including losses.
const trials = [[199,20,20], [201,20,20], [31,100,100], [42,20,20],
  [199,40,120], [201,40,120], [31,20,20], [42,20,80]];
const results = trials.map(([seed, frame, input], i) => play(seed, PAIRS[i % 4], frame, input));
for (const r of results) {
  const end = r.stages.at(-1);
  console.log(r.pair, r.firstLink, r.activeMs, 'ms, last stage', end.n, end.link, end.down ? 'down' : end.score);
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(results, null, 2) + '\n');
for (const r of results.slice(0, 4)) {
  assert.equal(r.stages.length, 22);
  assert.ok(!r.stages.some(s => s.down));
  assert.ok(r.stages[19].link.includes(r.pair));
}
assert.ok(results.some(r => r.inputMs >= 100 && r.stages.length === 22 && !r.stages.at(-1).down));
