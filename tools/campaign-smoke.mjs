import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { build, createServer, preview } from 'vite';

const [chrome, output = 'evidence', stageAssets = 'v2.2.0', creator] = process.argv.slice(2);
if (!chrome) throw new Error('用法: node tools/campaign-smoke.mjs <Chrome 路径> [截图目录] [v2.2.0|placeholder]');
const screenshots = resolve(output);
await mkdir(screenshots, { recursive: true });
const profile = await mkdtemp(join(screenshots, '.browser-'));
const server = creator ? await preview({
  configFile: false, build: { outDir: resolve(creator) }, preview: { host: '127.0.0.1', port: 0 },
}) : await createServer({
  configFile: resolve('preview/vite.config.ts'),
  publicDir: stageAssets==='placeholder' ? false : undefined,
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
if (!creator) await server.listen();
const graphics = process.env.YANJIN_GPU ? ['--enable-gpu'] : ['--enable-unsafe-swiftshader','--use-angle=swiftshader'];
const browser = spawn(chrome, ['--headless=new', '--no-first-run', '--remote-debugging-port=0',
  ...graphics, '--disable-background-timer-throttling',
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
  const errors = [];
  socket.addEventListener('message', ({ data }) => {
    const reply = JSON.parse(data);
    if (reply.method === 'Runtime.exceptionThrown' || reply.method === 'Runtime.consoleAPICalled' && reply.params.type === 'error') {
      errors.push(reply.params.exceptionDetails?.exception?.description ?? reply.params.args?.map(a => a.value ?? a.description));
      if (errors.length <= 4) console.error(errors.at(-1));
    }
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
      }, 150_000);
      pending.set(request, { resolve, reject, timer });
      socket.send(JSON.stringify({ id: request, method, params }));
    });
  }
  async function evalPage(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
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
  await send('Runtime.enable');
  const url = server.resolvedUrls.local[0];
  const offline=process.env.YANJIN_CAPTURE==='offline';
  await send('Page.navigate', { url: offline ? pathToFileURL(resolve('dist/Yanjin.html')).href : new URL('?seed=199', url).href });
  if (creator) {
    // Test harness stays outside both release packages.
    const bundle = await build({ configFile: false, logLevel: 'error', build: { write: false, lib: {
      entry: 'test/campaign-replay.ts', formats: ['iife'], name: 'replayInputs',
    } } });
    await until(() => evalPage(`(async () => {
      if (!window.System) return false;
      const { director } = await System.import('cc');
      const entry = director.getScene()?.getChildByName('Main Camera')?.getComponent('CourtyardEntry');
      if (!entry?.journey) return false;
      window.entry = entry;
      return true;
    })()`));
    await evalPage(bundle[0].output[0].code + `
      entry.journey.fixedSeed = 199;
      window.advanceJourney = entry.journey.update.bind(entry.journey);
      entry.journey.update = () => {};
      window.replay = { get run() { return entry.run; }, ...replayInputs };
      true;`);
    await capture('hall');
  }
  const assets = creator ? 'v2.2.0' : await until(() => evalPage('document.querySelector("#controls")?.dataset.assets'));
  assert.equal(assets, stageAssets);
  await tap(180, 469);
  if (creator) {
    await until(() => evalPage("entry.run.battle.phase === 'battle'"));
    await capture('opening');
  }
  if (offline) {
    await until(()=>evalPage("document.querySelector('#controls').dataset.phase==='battle'"));
    await tap(298,367);
    await tap(298,367);
    await until(()=>evalPage("Number(document.querySelector('#controls').dataset.battleMs)>450"));
    await capture('offline');
    await tap(300,590);
    await until(()=>evalPage("document.querySelector('#controls').dataset.phase==='paused'"));
    assert.equal(await evalPage("performance.getEntriesByType('resource').filter(e=>/^https?:/.test(e.name)).length"),0);
    assert.deepEqual(errors,[]);
    console.log('Standalone HTML: file open, start, touch, battle clock, pause, zero HTTP assets.');
  } else if (['wash','particles'].includes(process.env.YANJIN_CAPTURE)) {
    const {captureWash}=await import('./capture-wash.mjs');
    await captureWash({send,evalPage,screenshots});
    assert.deepEqual(errors,[]);
  } else if (process.env.YANJIN_CAPTURE==='sj08') {
    const { captureSteps } = await import('./capture-steps.mjs');
    await captureSteps({send,evalPage,screenshots,creator});
    assert.deepEqual(errors,[]);
  } else if (process.env.YANJIN_CAPTURE==='banks' && creator) {
    // Inspect the movement limit under the actual camera in reduced-effects mode.
    const checks=[];
    for(let n=0;n<5;n++) {
      const row=await evalPage(`(() => {
        const run=entry.run;
        if(${n}===0) run.restart();
        else {
          while(run.battle.phase==='battle' && run.battle.ms<130000) {
            replay.playStep(run.battle); run.update(20);
          }
          if(!run.offer || !run.claimOffer(run.offer,0)) throw Error('stage change');
        }
        const b=run.battle, saved=structuredClone(run.snapshot());
        window.restoreBank=()=>{ run.restore(saved); run.battle.resume(); run.battle.advance(3000); };
        run.reducedEffects=true;
        const o=b.stage.obstacles[0];
        const x=o?o.right:b.stage.bounds.left;
        const z=o?(o.south+o.north)*0.5:b.player.z;
        b.player={x:x+0.7,z};
        b.move({x:x-1,z});
        for(let i=0;i<16;i++) run.update(20);
        return {stage:b.stage.number,edge:x,stopped:b.player.x,z:b.player.z,obstacle:!!o};
      })()`);
      assert.ok(Math.abs(row.stopped-row.edge)<0.051);
      checks.push(row);
      await capture('limit-'+row.stage);
      assert.ok(await evalPage('entry.terrain.active'));
      await evalPage("entry.run.activate('turn')");
      await capture('turn-'+row.stage);
      await evalPage("restoreBank(); entry.run.reducedEffects=false; true;");
    }
    assert.deepEqual(errors,[]);
    console.log(checks);
    await writeFile(join(screenshots,'bounds.json'),JSON.stringify(checks,null,2));
  } else if (process.env.YANJIN_CAPTURE==='turn') {
    await send('Emulation.setDeviceMetricsOverride', {width:360,height:640,deviceScaleFactor:2,mobile:true});
    const { turnSequence } = await import('./battle-capture.mjs');
    await evalPage('window.turnSequence = ('+turnSequence.toString()+'); true;');
    for(let n=0;n<100;n++) {
      await evalPage('turnSequence(replay.run,'+n+'); true;');
      await wait(22);
      if([0,10,18,24,30,37,43,49,50,51,55,62,70,86,99].includes(n)) await capture('turn-'+n);
    }
    assert.deepEqual(errors,[]);
  } else if (creator && process.env.YANJIN_CAPTURE) {
    const { measure } = await import('./battle-capture.mjs');
    await measure({ evalPage, screenshots, send, mode:process.env.YANJIN_CAPTURE });
    assert.deepEqual(errors, []);
  } else await verifyCampaign();

  async function verifyCampaign() {
    const trace = [];
    for (let stage = 1; stage <= 21; stage++) {
      if (stage <= 5) await capture('map-' + stage);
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
      await tap(96, 560);
      if (creator) await until(() => evalPage('!entry.book.turn.locked && !entry.loading && entry.run.battle.stage.number === ' + (stage + 1)));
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
    if (creator) {
      await tap(300,590);
      await until(() => evalPage("entry.run.battle.phase === 'paused'"));
      await tap(180,514);
      await until(() => evalPage('!!entry.run.summary'));
      await capture('result');
      await tap(180,604);
      await until(() => evalPage("!entry.book.turn.locked && entry.journey.screen === 'share'"));
      await capture('share');
      await tap(180,556);
      await tap(79,604);
      await until(() => evalPage("!entry.book.turn.locked && entry.journey.screen === 'rank'"));
      await capture('rank');
      await tap(180,556);
      await tap(180,554);
      await until(() => evalPage("!entry.book.turn.locked && !entry.loading && entry.run.battle.stage.number === 1 && entry.run.battle.phase === 'battle'"));
      await tap(180,220);
      assert.ok(await evalPage('entry.run.battle.startedMoving'));
      await tap(37,39);
      assert.equal(await evalPage('entry.run.camera.yaw'), Math.PI/4);
      await capture('turned');
      await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await capture('tall');
      await tap(321,720);
      await until(() => evalPage("entry.run.battle.phase === 'paused'"));
      await capture('tall-pause');
      await tap(195,451);
      await until(() => evalPage("entry.run.battle.phase === 'countdown'"));
      await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 1, mobile: true });
      // Isolate rendering cost. Hold enemies in recovery, no damage or scoring samples here.
      const count = await evalPage(`(() => {
        const run = entry.run;
        run.restart();
        for (let i=0;i<650;i++) {
          run.battle.enemies.forEach(e => e.recovery = 90000);
          run.update(100);
        }
        run.battle.startedMoving = true;
        run.battle.enemies.forEach((e,i) => {
          e.pos = run.camera.ground({ x: 45 + i%6*54, y: [194,272,334,454][Math.floor(i/6)] });
        });
        return [run.battle.enemies.length, run.battle.pending];
      })()`);
      assert.deepEqual(count, [24,42]);
      await capture('cap');
      const frames = await evalPage(`(async () => {
        const { director, Director } = await System.import('cc');
        return new Promise(resolve => {
        const ticks = [];
        function record() {
          ticks.push(performance.now());
          if (ticks.length === 61) {
            director.off(Director.EVENT_AFTER_DRAW, record);
            resolve(ticks.slice(1).map((v,i)=>Math.round((v-ticks[i])*10)/10));
          }
        }
        director.on(Director.EVENT_AFTER_DRAW, record);
        });
      })()`);
      const renderer = await evalPage(`(() => {
        const gl = document.querySelector('#GameCanvas').getContext('webgl2');
        const ext = gl?.getExtension('WEBGL_debug_renderer_info');
        return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
      })()`);
      const fps = 60000 / frames.reduce((a,b)=>a+b);
      console.log(renderer, '24 enemies, 60 frames:', fps.toFixed(1), 'fps');
      await writeFile(join(screenshots,'frames.json'), JSON.stringify({ renderer, fps, frames }));
    }
    assert.deepEqual(errors, []);
    await writeFile(join(screenshots, 'campaign-trace.json'), JSON.stringify({ browser: browserInfo.product, assets, stages: trace }, null, 2));
    console.log(browserInfo.product, assets, '21 consecutive clears, touch drafting, ' +
      trace.reduce((sum, record) => sum + record.kills, 0) + ' kills');
  }
} finally {
  await server.close();
  if (socket) socket.close();
  if (browser.exitCode === null) browser.kill();
  await exited.catch(() => {});
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
}
