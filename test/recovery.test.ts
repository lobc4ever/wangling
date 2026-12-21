import assert from 'node:assert/strict';
import test from 'node:test';
import { PerfTelemetry } from '../creator/qa/PerfTelemetry.ts';
import { Journey } from '../game/journey.ts';
import { wechatHost } from '../game/platform.ts';

function probe() {
  const listeners = new Set<() => void>();
  let t = 0;
  const stats = new PerfTelemetry({
    now: () => t,
    afterDraw(f) { listeners.add(f); return () => { listeners.delete(f); }; },
  }, {});
  stats.enable(0);
  return { stats, listeners, advance(ms: number) { t += ms; }, draw() { listeners.forEach(f => f()); } };
}

const cold = { name: 'mountains', stage: 3, asset: 'Stage03', cache: 'cold', attempt: 1, network: 'offline' } as const;

test('a failed scroll can be recovered only by a later attempt on the same stage and asset', async () => {
  const { stats, advance } = probe();
  assert.equal(stats.network(), 'unknown');
  stats.setConnected(false);
  assert.equal(stats.network(), 'offline');
  const fail = Object.assign(Error('private message'), { code: 42 });
  const online = { ...cold, attempt: 2, network: 'online' } as const;
  await stats.measureLoad(online, () => 7);
  await assert.rejects(stats.measureLoad(cold, () => { advance(4); throw fail; }), e => e === fail);
  stats.setConnected(true);
  assert.equal(stats.network(), 'online');
  await stats.measureLoad({ ...online, asset: 'Stage04' }, () => 1);
  await stats.measureLoad({ ...online, stage: 8 }, () => 1);
  const before = stats.snapshot();
  assert.equal(before.offlineRetries[0].recovered, false);
  assert.deepEqual(before.packages[1], { ...cold, result: 'failed', error: '42', ms: 4 });
  assert.equal(await stats.measureLoad({ ...online, cache: 'warm' }, async () => 123), 123);
  before.packages[1].attempt = 900;
  const retry = stats.snapshot().offlineRetries[0];
  assert.equal(retry.failedAttempt, 1);
  assert.equal(retry.successfulAttempt, 2);
  assert.equal(retry.recovered, true);
});

test('cancelled loads, old sessions and separate attempts cannot produce phantom recoveries', async () => {
  const { stats } = probe();
  const late = stats.measureLoad(cold, () => 7);
  stats.disable();
  stats.enable();
  assert.equal(await late, 7);
  await stats.measureLoad(cold, () => 7, () => false);
  assert.equal(stats.snapshot().packages.length, 0);
  await assert.rejects(stats.measureLoad(cold, () => Promise.reject(Error('offline'))));
  await stats.measureLoad({ ...cold, network: 'online' }, () => 1);
  await stats.measureLoad({ ...cold, network: 'online', attempt: 2 }, () => 1);
  assert.equal(stats.snapshot().offlineRetries[0].recovered, false);
  for (let i = 0; i < 140; i++) await stats.measureLoad({ ...cold, attempt: i }, () => i);
  assert.equal(stats.snapshot().packages.length, 128);
});

test('a disconnect in flight keeps both network states and a later warm retry', async () => {
  const { stats } = probe();
  stats.setConnected(true);
  const stage = { ...cold, network: stats.network() };
  await assert.rejects(stats.measureLoad(stage, async () => {
    stats.setConnected(false);
    throw Error('request interrupted');
  }));
  const retry = { ...cold, cache: 'warm' as const, attempt: 2, network: stats.network() };
  await stats.measureLoad(retry, () => { stats.setConnected(true); });
  const { packages, offlineRetries } = stats.snapshot();
  assert.deepEqual(packages.map(r => [r.network, r.endNetwork]), [['online', 'offline'], ['offline', 'online']]);
  assert.equal(offlineRetries.length, 1);
  assert.equal(offlineRetries[0].successfulAttempt, 2);
  assert.equal(offlineRetries[0].recovered, true);
});

test('duplicate lifecycle events measure a single first draw, and shutdown removes the listener', () => {
  const { stats, listeners, advance, draw } = probe();
  stats.markShown();
  stats.markHidden();
  advance(70);
  stats.markHidden();
  advance(80);
  stats.markShown();
  stats.markShown();
  assert.equal(listeners.size, 1);
  advance(11);
  draw(); draw();
  assert.deepEqual(stats.snapshot().resumes, [{ backgroundMs: 150, firstDrawMs: 11 }]);
  stats.markHidden();
  stats.markShown();
  stats.markHidden();
  assert.equal(listeners.size, 0);
  stats.markShown();
  stats.disable();
  assert.equal(listeners.size, 0);
});

test('background does not advance combat or replay buffered audio, and foreground preserves manual pause', () => {
  const events: string[] = [];
  const audio = {
    currentTime: 1, state: 'running',
    createGain: () => ({ connect() {}, disconnect() { events.push('disconnect'); },
      gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} } }),
    createOscillator: () => ({ connect() {}, start() { events.push('note'); }, stop() {},
      frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }),
    suspend() { events.push('suspend'); },
    resume() { events.push('resume'); return Promise.resolve(); },
    close() { events.push('close'); },
  };
  const host = wechatHost({ getStorageSync: () => '', setStorageSync() {},
    createWebAudioContext: () => audio as unknown as AudioContext });
  const j = new Journey(host, {}, undefined, 199);
  j.action('primary');
  j.settings.music = true;
  j.update(20);
  assert.equal(j.run.battle.phase, 'battle');
  assert.ok(events.includes('note'));
  const time = j.run.battle.ms;
  events.length = 0;
  j.background(); j.background();
  j.update(10000);
  host.feedback!(j.settings, 'ready');
  assert.deepEqual(events, ['disconnect', 'suspend']);
  j.foreground(); j.foreground();
  assert.equal(j.run.battle.phase, 'paused');
  assert.equal(j.run.battle.ms, time);
  assert.deepEqual(events, ['disconnect', 'suspend', 'resume']);
  j.action('primary');
  assert.equal(j.run.battle.phase, 'countdown');
  for (let i = 0; i < 150; i++) j.update(20);
  assert.equal(j.run.battle.phase, 'battle');
  j.update(20);
  assert.ok(j.run.battle.ms > time);
  j.dispose();
  host.feedback!(j.settings, 'ready');
  assert.equal(events.at(-1), 'close');
});
