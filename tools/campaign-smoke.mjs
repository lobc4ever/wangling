import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { createServer } from 'vite';

const [chrome, output = 'evidence', stageAssets = 'v2.2.0'] = process.argv.slice(2);
if (!chrome) throw new Error('用法: node tools/campaign-smoke.mjs <Chrome 路径> [截图目录] [v2.2.0|placeholder]');
const screenshots = resolve(output);
await mkdir(screenshots, { recursive: true });
const profile = await mkdtemp(join(screenshots, '.browser-'));
const server = await createServer({
  configFile: resolve('preview/vite.config.ts'),
  server: { port: 0 },
  plugins: [{
    name: 'campaign-smoke',
    enforce: 'pre',
    transform(source, id) {
      if (!id.endsWith('/preview/src/main.ts')) return;
      return `import { playStep, watchLord } from '../../test/campaign-replay.ts';
${source.replace('journey.update(now - previous);', 'if (!window.replay) journey.update(now - previous);')}
window.replay = { get run() { return journey.run; }, playStep, watchLord };`;
    },
  }],
});
await server.listen();
const browser = spawn(chrome, ['--headless=new', '--no-first-run', '--remote-debugging-port=0',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--mute-audio',
  '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
const exited = once(browser, 'exit');
let socket;

async function until(check) {
  const end = Date.now() + 45_000;
  let problem;
  while (Date.now() < end) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) { problem = error; }
    await wait(150);
  }
  throw problem ?? new Error('浏览器等待超时');
}

try {
  const browserPort = await until(async () => Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]));
  const tabs = await (await fetch('http://127.0.0.1:' + browserPort + '/json/list')).json();
  socket = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
  await once(socket, 'open');
  const pending = new Map();
  let id = 0;
  socket.addEventListener('message', ({ data }) => {
    const reply = JSON.parse(data);
    if (!reply.id) return;
    const { resolve, reject, timer } = pending.get(reply.id) ?? {};
    if (!resolve) return;
    clearTimeout(timer);
    pending.delete(reply.id);
    if (reply.error) reject(new Error(JSON.stringify(reply.error)));
    else resolve(reply.result);
  });
  function send(method, params = {}) {
    const request = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(request);
        reject(new Error('Chrome command timed out: ' + method));
      }, 45_000);
      pending.set(request, { resolve, reject, timer });
      socket.send(JSON.stringify({ id: request, method, params }));
    });
  }
  async function evalPage(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }
  async function capture(name) {
    // Let the app paint its normal WebGL scene and overlay before capturing.
    await wait(400);
    const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    await writeFile(join(screenshots, name + '.png'), Buffer.from(data, 'base64'));
  }
  async function tap(x, y) {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 1, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const url = server.resolvedUrls.local[0];
  await send('Page.navigate', { url: new URL('?seed=199', url).href });
  const assets = await until(() => evalPage('document.querySelector("#controls")?.dataset.assets'));
  assert.equal(assets, stageAssets);
  await tap(180, 388);
  const trace = [];
  for (let stage = 1; stage <= 21; stage++) {
    const pauseAt = stage === 10 ? 'e.kind === "captain" && !!e.secondWarning'
      : stage === 15 ? 'e.kind === "short" && !!e.warning'
        : stage === 20 ? 'e.kind === "lord" && e.opened && !!e.secondWarning' : '';
    if (pauseAt) {
      const checkpoint = await evalPage(`(() => {
        const { run, playStep, watchLord } = window.replay, b = run.battle;
        while (b.phase === 'battle' && b.ms < 165000 && !b.enemies.some(e => ${pauseAt})) {
          ${stage === 20 ? 'watchLord' : 'playStep'}(b); run.update(20);
        }
        return { stage: b.stage.number, time: b.ms, visible: b.enemies.some(e => ${pauseAt}) };
      })()`);
      assert.ok(checkpoint.visible, JSON.stringify(checkpoint));
      await capture('stage-' + stage + '-boss');
      console.log('Boss checkpoint', checkpoint);
    }
    const result = await evalPage(`(() => {
      const { run, playStep } = window.replay, b = run.battle;
      while (b.phase === 'battle' && b.ms < 165000) { playStep(b); run.update(20); }
      return { stage: b.stage.number, phase: b.phase, ms: b.ms, kills: b.kills, health: b.health,
        rage: b.rage, total: run.total, results: b.result, offer: run.offer };
    })()`);
    assert.equal(result.stage, stage);
    assert.equal(result.phase, 'won', JSON.stringify(result));
    assert.ok(result.ms >= 60_000 && result.offer?.length === 3);
    trace.push(result);
    if (stage === 20 || stage === 21) await capture('stage-' + stage + '-draft');
    await tap(145, 190);
    await tap(96, 534);
    const next = await evalPage(`(() => {
      const { run } = window.replay, b = run.battle;
      return { stage: b.stage.number, phase: b.phase, ms: b.ms, health: b.health, rage: b.rage, total: run.total };
    })()`);
    assert.deepEqual(next, { stage: stage + 1, phase: 'battle', ms: 0,
      health: result.health, rage: result.rage, total: result.total });
    if (stage === 20) {
      await evalPage('for (let i = 0; i < 110; i++) { replay.playStep(replay.run.battle); replay.run.update(20); }');
      await capture('stage-21-entry');
    }
  }
  const browserInfo = await send('Browser.getVersion');
  await writeFile(join(screenshots, 'campaign-trace.json'), JSON.stringify({ browser: browserInfo.product, assets, stages: trace }, null, 2));
  console.log(browserInfo.product, assets, '21 consecutive clears, touch drafting, ' +
    trace.reduce((sum, record) => sum + record.kills, 0) + ' kills');
} finally {
  await server.close();
  if (socket) socket.close();
  if (browser.exitCode === null) browser.kill();
  await exited.catch(() => {});
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
}
