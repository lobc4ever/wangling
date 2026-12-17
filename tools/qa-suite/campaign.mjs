import assert from 'node:assert/strict';

export function checkCampaign({ CourtyardRun, seededRandom, playStep, warningsFor, LIVE_LIMIT }) {
  const run = new CourtyardRun(undefined, seededRandom(199));
  run.activate('primary');
  const stages = [];
  for (let stage = 1; stage <= 21; stage++) {
    const b = run.battle;
    assert.equal(b.stage.number, stage);
    const empty = [];
    let emptySince = b.enemies.length ? null : b.ms;
    let peakEnemies = 0;
    while (b.phase === 'battle' && b.ms < 165_000) {
      playStep(b);
      run.update(20);
      peakEnemies = Math.max(peakEnemies, b.enemies.length);
      assert.ok(b.enemies.length <= LIVE_LIMIT, 'Stage ' + stage + ' live cap');
      assert.ok(b.enemies.filter(e => e.kind !== 'soldier').flatMap(warningsFor).length <= 2, 'Elite warnings');
      if (b.phase === 'battle' && b.enemies.length === 0) emptySince ??= b.ms;
      else if (emptySince !== null) {
        empty.push({ startMs: emptySince, endMs: b.ms, durationMs: b.ms - emptySince });
        emptySince = null;
      }
    }
    assert.equal(b.phase, 'won', 'Stage ' + stage + ' at ' + b.ms + ' ms');
    assert.ok(b.ms >= 60_000, 'Effective combat minimum');
    assert.equal(b.enemies.length, 0);
    assert.equal(b.pending, 0);
    assert.equal(b.kills, b.arrivals.length);
    assert.equal(run.offer?.length, 3);
    assert.equal(run.reviveUsed, false, 'Free run');
    stages.push({
      stage, activeMs: b.ms, kills: b.kills, peakEnemies,
      longestEmptyMs: Math.max(0, ...empty.map(gap => gap.durationMs)),
      gapsOver2s: empty.filter(gap => gap.durationMs > 2000),
    });
    const offer = run.offer;
    run.activate('pick1');
    run.activate('primary');
    assert.equal(run.battle.stage.number, stage + 1);
    assert.equal(run.claimOffer(offer, 'all'), false, 'Replay of already consumed offer');
  }
  return { seed: 199, stepMs: 20, stages, longestEmptyMs: Math.max(...stages.map(s => s.longestEmptyMs)) };
}
