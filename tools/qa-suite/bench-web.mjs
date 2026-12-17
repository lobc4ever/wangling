// Exercises PerfTelemetry against the rc.2 Creator Web rehearsal. Requires Chrome and playwright-core.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const [source, web, playwright, output] = process.argv.slice(2);
assert.ok(source && web && playwright && output,
  'Usage: node tools/qa-suite/bench-web.mjs <rc.2 source> <Creator Web dir> <playwright-core/index.mjs> <report.json>');
const { chromium } = await import(pathToFileURL(resolve(playwright)));
const { reset } = await import(pathToFileURL(resolve(source, 'tools/folio-scenes.mjs')));
const code = stripTypeScriptTypes(await readFile(new URL('../../creator/qa/PerfTelemetry.ts', import.meta.url), 'utf8'));
const root = resolve(web);
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json',
  '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    const file = resolve(root, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root + sep)) throw Error('Outside Web root');
    const bytes = await readFile(file);
    res.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream' });
    res.end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', done);
});
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // Register after application code has initialized, but observe when the hall is first drawn.
  await page.addInitScript(() => {
    globalThis.firstHallMs = null;
    function painted() {
      const cc = globalThis.cc;
      const entry = cc?.director?.getScene()?.getChildByName('Main Camera')?.getComponent('CourtyardEntry');
      if (entry?.journey?.screen === 'hall') globalThis.firstHallMs = performance.now();
      else requestAnimationFrame(painted);
    }
    requestAnimationFrame(painted);
  });
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.waitForFunction(() => Number.isFinite(globalThis.firstHallMs), { timeout: 30_000 });
  await page.addScriptTag({ content: `{
    ${code.replace('export class PerfTelemetry', 'class PerfTelemetry')}
    globalThis.PerfTelemetry = PerfTelemetry;
    globalThis.qaReset = ${reset.toString()};
  }` });
  await page.touchscreen.tap(180, 389);
  await page.waitForFunction(() => cc.director.getScene().getChildByName('Main Camera')
    .getComponent('CourtyardEntry').run.battle.phase === 'battle');
  const sample = await page.evaluate(async () => {
    const { director, Director, gfx } = cc;
    const run = director.getScene().getChildByName('Main Camera').getComponent('CourtyardEntry').run;
    const originalFollow = run.camera.follow;
    function resetCrowd() {
      qaReset(run, 3);
      originalFollow.call(run.camera, run.battle.player);
      run.battle.startedMoving = true;
      run.battle.enemies.forEach((enemy, i) => {
        enemy.pos = run.camera.ground({ x: 130 + i % 6 * 20, y: 235 + Math.floor(i / 6) * 55 });
        enemy.recovery = 90_000;
      });
    }
    function tapFlashTarget() {
      const point = { x: 228, y: 367 };
      run.press(1, point);
      run.release(1, point);
    }
    const panel = document.createElement('div');
    panel.style.cssText = 'position:fixed;top:0;left:0;z-index:999;color:white;background:#222;'
      + 'white-space:pre;pointer-events:none;font:12px monospace';
    document.body.append(panel);
    let commandPending = false;
    let rolling = false;
    const telemetry = new PerfTelemetry({
      afterDraw(callback) {
        function render() {
          if (rolling && run.battle.rollStart === undefined) {
            telemetry.markFlashEnd();
            rolling = false;
          }
          callback();
          if (commandPending && run.battle.ms >= 180) {
            tapFlashTarget();
            commandPending = false;
          }
          if (run.battle.rollStart !== undefined && !rolling) {
            telemetry.markFlashStart();
            rolling = true;
          }
        }
        director.on(Director.EVENT_AFTER_DRAW, render);
        return () => director.off(Director.EVENT_AFTER_DRAW, render);
      },
      webgl() {
        const api = director.root?.device.gfxAPI;
        return api === gfx.API.WEBGL2 ? 'WebGL 2' : api === gfx.API.WEBGL ? 'WebGL 1' : null;
      },
      counters() {
        const device = director.root?.device;
        return { drawCalls: device?.numDrawCalls, triangles: device?.numTris };
      },
      panel(text) { panel.textContent = text; },
    });
    // The baseline boot observer lives outside the game. Save its original hall timestamp.
    const config = { fps: 60, quality: 'low', build: 'v0.9.0-rc.2', source: 'web' };
    const visibility = () => { if (document.hidden) telemetry.markHidden(); };
    document.addEventListener('visibilitychange', visibility);
    const previousEffects = run.reducedEffects;
    telemetry.enable();
    try {
      const report = await telemetry.runStandard(config, {
        prepare() {
          run.reducedEffects = true;
          run.camera.follow = () => {};
          resetCrowd();
        },
        visibleEnemies() {
          const b = run.battle;
          return b.enemies.filter(enemy => {
            const p = run.camera.project(enemy.pos);
            return p.x > 0 && p.x < 360 && p.y > 0 && p.y < 640;
          }).length;
        },
        flash() {
          resetCrowd();
          tapFlashTarget();
          commandPending = true;
        },
        dispose() {
          run.reducedEffects = previousEffects;
          run.camera.follow = originalFollow;
          run.restart();
        },
      });
      return { ...report, startupMs: globalThis.firstHallMs, startupSource: 'browser navigation to first visible hall rAF' };
    } finally {
      document.removeEventListener('visibilitychange', visibility);
      telemetry.disable();
      panel.remove();
    }
  });
  await writeFile(resolve(output), JSON.stringify({ ...sample, browser: browser.version(), errors }, null, 2) + '\n');
  assert.deepEqual(errors, []);
  assert.ok(sample.valid, '24 enemies / 30 flashes / 60 seconds workload invalid. Inspect ' + output);
  console.log(sample.frames, sample.action, sample.longFrames, 'Exit code 0 (measurement)');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(done => server.close(done));
}
