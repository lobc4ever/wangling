import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { PerfTelemetry } from '../../creator/qa/PerfTelemetry.ts';
import { actorIds, checkAnimations } from './animations.mjs';
import { visiblePixels } from './warnings.mjs';

async function sample(fps, badCount = false) {
  let time = 0;
  let draw;
  let panel;
  let actionEnd;
  let disposed = 0;
  const wx = {
    getDeviceInfo: () => ({ model: 'Mock Android', system: 'Android mock', platform: 'android' }),
    getAppBaseInfo: () => ({ version: 'mock', SDKVersion: 'mock' }),
  };
  const telemetry = new PerfTelemetry({
    now: () => time,
    afterDraw: callback => { draw = callback; return () => { draw = undefined; }; },
    webgl: () => 'WebGL 2',
    counters: () => ({ drawCalls: 90, triangles: 14700, heapBytes: 64000000 }),
    panel: value => { panel = value; },
  }, { wx });
  assert.equal(draw, undefined);
  telemetry.enable(0);
  time = 839;
  telemetry.markFirstScreen();
  const load = { name: 'ink0', cache: 'cold', attempt: 1, network: 'offline' };
  await assert.rejects(telemetry.measureLoad(load, () => {
    time += 80;
    throw Error('mock offline');
  }), /mock offline/);
  await telemetry.measureLoad({ ...load, attempt: 2, network: 'online' }, () => { time += 300; });
  await telemetry.measureLoad({ ...load, cache: 'warm', network: 'online' }, () => { time += 12; });
  const sampleStart = time;
  const report = telemetry.runStandard({ fps, quality: 'low', build: 'synthetic-self-test', source: 'wechat-tool' }, {
    prepare() {},
    visibleEnemies: () => badCount && time - sampleStart > 300 ? 23 : 24,
    flash(index) {
      telemetry.markFlashStart();
      actionEnd = time + 240;
      if (index === 2) telemetry.markGc(30, 'synthetic-event');
    },
    dispose() { disposed++; },
  });
  await Promise.resolve();
  for (let frame = 0; draw; frame++) {
    assert.ok(frame < 4000, 'Expected one minute of presented frames');
    time = sampleStart + frame * (1000 / fps);
    if (actionEnd !== undefined && time >= actionEnd) {
      telemetry.markFlashEnd();
      actionEnd = undefined;
    }
    draw();
  }
  const row = await report;
  assert.equal(row.valid, !badCount);
  assert.equal(row.frameGatePassed, !badCount && fps === 60, '33.333… ms exceeds the specified 33.3 ms gate');
  assert.ok(Math.abs(row.elapsedMs - 60_000) < 0.001);
  assert.equal(row.startupMs, 839);
  assert.equal(row.platform.model, 'Mock Android');
  assert.equal(row.flashes.length, 30);
  assert.ok(row.action.samples > 0 && row.frames.samples > row.action.samples);
  assert.equal(row.longFrames.count, 0);
  assert.equal(row.firstFlashFrameMs > 0, true);
  assert.equal(row.memory.gcEvents.length, 1);
  assert.equal(row.packages[1].ms, 300);
  assert.equal(row.offlineRetries[0].recovered, true);
  assert.equal(row.rendering.peakDrawCalls, 90);
  assert.match(panel, /P95/);
  telemetry.disable();
  assert.equal(panel, null);
  assert.equal(disposed, 1);
  return row;
}

function checkFixture() {
  const clips = {
    Idle: { endFrame: 60, fps: 60, seconds: 1, loop: true, marks: { ready: 0 } },
  };
  const characters = Object.fromEntries(actorIds.map(id => [id, { clips: structuredClone(clips), morphs: [] }]));
  for (const [id, name] of Object.entries({ spear: 'CloseHand', bow: 'Ink', long: 'Cape', short: 'Cape' })) {
    characters[id].morphs.push(name);
  }
  characters.hero.clips.Run_Long = clips.Idle;
  characters.hero.clips.Run_Long_Attack = { ...clips.Idle, loop: false };
  characters.hero.clips.Run_Brake = { ...clips.Idle, loop: false };
  characters.short.clips.SweepWindup = {
    endFrame: 66, fps: 60, seconds: 1.1, loop: false, marks: { high: 48, impact: 66 }, attackOnce: true,
  };
  const observed = Object.fromEntries(Object.entries(characters).map(([id, row]) => [id, {
    morphs: row.morphs, animatedMorphs: row.morphs,
    clips: Object.fromEntries(Object.entries(row.clips).map(([name, c]) => [name, {
      durationMs: c.endFrame / c.fps * 1000, loop: c.loop,
      marksMs: Object.fromEntries(Object.entries(c.marks).map(([mark, frame]) => [mark, 1000 * frame / c.fps])),
    }])),
  }]));
  observed.hero.longRun = { blendStartMs: 2400, blendEndMs: 2800, attackClip: 'Run_Long_Attack',
    continueClip: 'Run_Long', stopClip: 'Run_Brake' };
  observed.short.sweep = { repeatDeliveries: 2, damageEvents: 1 };
  observed.lord.phase2 = { healthRatio: 0.5, aboveHalfLaunches: 0, unfurls: 1, previousAttackEndMs: 100,
    unfurlAtMs: 100, unfurlMs: 1000, sweepAtMs: 1100, laneStartMs: 2300, line1Ms: 3300,
    line2Ms: 3750, stunEndMs: 5550 };
  const manifest = { schema: 1, characters }, trace = { schema: 1, characters: observed };
  const result = checkAnimations(manifest, trace);
  observed.short.sweep.damageEvents = 2;
  assert.throws(() => checkAnimations(manifest, trace), /landed damage count/);
  const background = Buffer.from([0, 0, 0, 255, 0, 0, 0, 255]);
  const actor = Buffer.from([255, 0, 0, 255, 0, 0, 0, 255]);
  assert.deepEqual(visiblePixels(Buffer.from([0, 255, 0, 255, 0, 0, 0, 255]), actor, background),
    { actor: 1, warning: 1, overlap: 1 });
  assert.deepEqual(visiblePixels(Buffer.from([255, 0, 0, 255, 0, 255, 0, 255]), actor, background),
    { actor: 1, warning: 1, overlap: 0 });
  return result;
}

const [output] = process.argv.slice(2);
const result = { source: 'synthetic-self-test', telemetry60: await sample(60), telemetry30: await sample(30),
  wrongEnemyCountRejected: !(await sample(60, true)).valid, animationFixture: checkFixture(), exitCode: 0 };
if (output) {
  mkdirSync(dirname(resolve(output)), { recursive: true });
  writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
}
console.log('Synthetic telemetry, animation and pixel assertions passed. Exit code 0.');
