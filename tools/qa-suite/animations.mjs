import assert from 'node:assert/strict';

export const actorIds = ['hero', 'soldier', 'spear', 'general', 'bow', 'shield', 'captain', 'long', 'short', 'lord'];
const close = (actual, expected, label) => {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= 0.01, label);
};

export function checkAnimations(manifest, trace) {
  assert.equal(manifest.schema, 1);
  assert.equal(trace.schema, 1);
  assert.deepEqual(Object.keys(manifest.characters).sort(), [...actorIds].sort());
  assert.deepEqual(Object.keys(trace.characters).sort(), [...actorIds].sort());
  let clipsChecked = 0;
  for (const id of actorIds) {
    const char = manifest.characters[id];
    const actual = trace.characters[id];
    const clips = Object.entries(char.clips);
    assert.ok(clips.length > 0, id + ' clip manifest is empty');
    assert.deepEqual(Object.keys(actual.clips).sort(), Object.keys(char.clips).sort(), id + ' imported clip names');
    assert.equal(new Set(char.morphs).size, char.morphs.length, id + ' duplicate morphs');
    assert.deepEqual([...actual.morphs].sort(), [...char.morphs].sort(), id + ' imported morph names');
    assert.ok(char.morphs.every(name => typeof name === 'string' && name.length > 0), id + ' invalid morph name');
    if (['spear', 'bow', 'long', 'short'].includes(id)) {
      assert.ok(char.morphs.length > 0 && Array.isArray(actual.animatedMorphs)
        && char.morphs.some(name => actual.animatedMorphs.includes(name)), id + ' no observable morph variation');
    }
    for (const [name, clip] of clips) {
      const label = id + '/' + name;
      const observed = actual.clips[name];
      assert.ok(Number.isInteger(clip.fps) && clip.fps > 0 && Number.isInteger(clip.endFrame) && clip.endFrame > 0, label);
      close(clip.seconds, clip.endFrame / clip.fps, label + ' declared duration');
      close(observed.durationMs, 1000 * clip.endFrame / clip.fps, label + ' imported duration');
      assert.equal(typeof clip.loop, 'boolean', label);
      assert.equal(observed.loop, clip.loop, label + ' loop');
      assert.deepEqual(Object.keys(observed.marksMs).sort(), Object.keys(clip.marks).sort(), label + ' cues');
      for (const [mark, frame] of Object.entries(clip.marks)) {
        assert.ok(Number.isInteger(frame) && frame >= 0 && frame <= clip.endFrame, label + '/' + mark);
        const ms = observed.marksMs[mark];
        const expectedMs = frame / clip.fps * 1000;
        assert.ok(Number.isFinite(ms) && ms >= 0 && Math.abs(ms - expectedMs) <= 1000 / clip.fps,
          label + '/' + mark + ' exceeds one source frame');
      }
      clipsChecked++;
    }
  }

  const { hero, spear, short, lord } = trace.characters;
  const longRun = hero.longRun;
  assert.ok(hero.clips.Run_Long && hero.clips.Run_Long_Attack && hero.clips.Run_Brake);
  assert.equal(hero.clips.Run_Long.loop, true);
  assert.equal(hero.clips.Run_Long_Attack.loop, false);
  assert.ok(longRun.blendStartMs >= 2400 && longRun.blendEndMs <= 2800
    && longRun.blendEndMs > longRun.blendStartMs, 'Hero long run blend bounds');
  assert.equal(longRun.attackClip, 'Run_Long_Attack');
  assert.equal(longRun.continueClip, 'Run_Long');
  assert.equal(longRun.stopClip, 'Run_Brake');
  assert.ok(spear.animatedMorphs.includes('CloseHand'), 'Spear CloseHand variation');

  const sweep = manifest.characters.short.clips.SweepWindup;
  assert.equal(sweep.attackOnce, true);
  assert.equal(sweep.marks.impact, sweep.endFrame);
  close((sweep.endFrame - sweep.marks.high) / sweep.fps * 1000, 300, 'Short banner final sweep');
  close(sweep.seconds * 1000, 1100, 'Short banner full windup');
  assert.ok(short.sweep.repeatDeliveries >= 2, 'Exercise overlapping callbacks');
  assert.equal(short.sweep.damageEvents, 1, 'Short banner landed damage count');

  const p2 = lord.phase2;
  assert.ok(p2.healthRatio >= 0 && p2.healthRatio <= 0.5 && p2.aboveHalfLaunches === 0 && p2.unfurls === 1);
  assert.ok(p2.unfurlAtMs >= p2.previousAttackEndMs && p2.sweepAtMs >= p2.unfurlAtMs + 1000);
  close(p2.unfurlMs, 1000, 'Lord phase shift');
  close(p2.laneStartMs - p2.sweepAtMs, 1200, 'Lord P2 sweep');
  close(p2.line1Ms - p2.laneStartMs, 1000, 'Lord P2 first line');
  close(p2.line2Ms - p2.laneStartMs, 1450, 'Lord P2 second line');
  close(p2.stunEndMs - p2.line2Ms, 1800, 'Lord P2 stagger');
  return { actors: actorIds.length, clipsChecked };
}
