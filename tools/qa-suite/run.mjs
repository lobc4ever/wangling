import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkAnimations } from './animations.mjs';
import { checkCampaign } from './campaign.mjs';
import { checkPackage } from './package.mjs';
import { checkUi } from './ui.mjs';
import { checkWarnings } from './warnings.mjs';

const [mode, source, wechat, output, manifest, trace, captures] = process.argv.slice(2);
const strict = mode === 'candidate';
if (!['baseline', 'candidate'].includes(mode) || !source || !wechat || !output
    || (strict ? !(manifest && trace && captures) : !!(manifest || trace || captures))) {
  console.error('Usage: node tools/qa-suite/run.mjs baseline <source> <WeChat dir> <report.json>');
  console.error('       node tools/qa-suite/run.mjs candidate <source> <WeChat dir> <report.json> <manifest.json> <action-trace.json> <warning-index.json>');
  process.exit(2);
}

const root = resolve(source);
const fromGame = path => import(pathToFileURL(join(root, path)).href);
const read = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const report = { schema: 1, source: mode, engine: 'Cocos Creator 3.8.7', checks: {} };
let failed = false;
async function check(key, fn) {
  try {
    report.checks[key] = { status: 'pass', ...(await fn()) };
  } catch (error) {
    report.checks[key] = { status: 'fail', error: String(error.message ?? error) };
    failed = true;
  }
}

await check('nodeTests', () => {
  const tests = readdirSync(join(root, 'test')).filter(name => name.endsWith('.test.ts'));
  for (const required of ['campaign', 'volume', 'journey', 'integration', 'wechat', 'warning-rings']) {
    assert.ok(tests.includes(required + '.test.ts'), 'Missing regression test: ' + required);
  }
  const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...tests.map(f => join('test', f))],
    { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 ** 2, timeout: 180_000, windowsHide: true });
  process.stderr.write(result.stdout ?? '');
  process.stderr.write(result.stderr ?? '');
  if (result.error) throw result.error;
  assert.equal(result.status, 0, 'Baseline Node test exit code: ' + result.status);
  const count = Number(result.stdout.match(/^# pass (\d+)$/m)?.[1]);
  const skips = Number(result.stdout.match(/^# skipped (\d+)$/m)?.[1]);
  assert.ok(count >= 73 && skips === 0, 'Expected all baseline tests to execute');
  for (const label of [
    'fixed inputs distinguish all four link thresholds',
    'campaign into endless: reload during the twins, revive at 20',
    'settlement and three restarts invalidate delayed callbacks',
    'open data domain merges offline results',
    'share renders a separate card using only explicit public fields',
  ]) assert.ok(result.stdout.includes(label), 'Missing acceptance scenario: ' + label);
  return { exitCode: result.status, files: tests.length, passed: count, skipped: skips };
});

await check('campaign', async () => {
  const [controls, cards, replay, waves, battle] = await Promise.all([
    'game/controls.ts', 'game/cards.ts', 'test/campaign-replay.ts', 'game/waves.ts', 'game/battle.ts',
  ].map(fromGame));
  return checkCampaign({ ...controls, ...cards, ...replay, ...waves, ...battle });
});

await check('ui', async () => {
  const modules = await Promise.all(['game/journey.ts', 'game/book.ts', 'game/platform.ts', 'test/campaign-replay.ts'].map(fromGame));
  return checkUi(Object.assign({}, ...modules));
});

await check('wechatPackage', () => {
  const result = checkPackage(wechat);
  assert.equal(result.errors.length, 0, result.errors.join('\n'));
  return result;
});

if (strict) {
  await check('animation', () => checkAnimations(read(manifest), read(trace)));
  await check('warningPixels', () => ({ cases: checkWarnings(dirname(resolve(captures)), read(captures)) }));
} else {
  report.checks.animation = { status: 'pending-integration', required: 'manifest and imported runtime trace' };
  report.checks.warningPixels = { status: 'pending-integration', required: 'candidate all-shape frozen RGBA captures' };
}
report.exitCode = failed ? 1 : 0;
mkdirSync(dirname(resolve(output)), { recursive: true });
writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
for (const [name, c] of Object.entries(report.checks)) console.log(name, c.status, c.error ?? '');
console.log('Exit code', report.exitCode);
process.exitCode = report.exitCode;
