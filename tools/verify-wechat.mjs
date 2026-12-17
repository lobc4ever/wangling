// Local build contract, without claiming a successful DevTools launch.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Script, runInNewContext } from 'node:vm';
import { inflateSync } from 'node:zlib';

const dir = resolve(process.argv[2]);
const read = path => readFileSync(join(dir, path), 'utf8');
const json = path => JSON.parse(read(path));
const file = path => statSync(join(dir, path)).isFile();
const config = json('game.json');
const project = json('project.config.json');
const settings = json('src/settings.json');
assert.equal(project.compileType, 'game');
assert.equal(settings.CocosEngine, '3.8.7');
assert.equal(settings.engine.platform, 'wechatgame');
assert.equal(settings.assets.server, '');
assert.equal(config.deviceOrientation, 'portrait');
assert.equal(config.openDataContext, 'yanjin-board');
assert.ok(file(config.openDataContext + '/index.js'));
const packages = config.subpackages;
const sizes = { main: 0 };
let meshes = 0, scripts = 0;
for (const path of readdirSync(dir, { recursive:true }).map(p => p.replaceAll('\\','/'))) {
  if (!file(path)) continue;
  const root = packages.find(p => path.startsWith(p.root));
  const key = root?.name ?? 'main';
  sizes[key] = (sizes[key] ?? 0) + statSync(join(dir, path)).size;
  if (path.endsWith('.js')) { new Script(read(path), { filename:path }); scripts++; }
  if (path.startsWith('assets/main/native/') && path.endsWith('.bin')) {
    assert.ok(root);
    assert.ok(inflateSync(readFileSync(join(dir,path))).length);
    meshes++;
  }
}
assert.equal(meshes,25);
assert.equal(Object.keys(sizes).length, packages.length + 1);
assert.ok(sizes.main <= 4 * 1024 ** 2);
for (const pack of packages) if (pack.independent) assert.ok(sizes[pack.name]<=4*1024**2);
assert.ok(Object.values(sizes).reduce((a,b)=>a+b,0)<=30*1024**2);
for (const pack of packages) assert.ok(file(pack.root+'game.js'));
for (const platform of ['android','ios']) {
  const calls = [];
  const loaded = [];
  const stop = new Error('Creator entry');
  const prompts = [];
  const wx = { getSystemInfoSync: () => ({platform}), showLoading(){}, hideLoading(){},
    loadSubpackage: p => calls.push(p), showModal: p => prompts.push(p) };
  const GameGlobal = { requestAnimationFrame: cb => cb() };
  runInNewContext(read('game.js'), { wx, GameGlobal, require: path => { loaded.push(path); throw stop; } });
  assert.equal(GameGlobal.yanjin.board,true);
  assert.deepEqual(calls.map(c=>c.name), packages.map(p=>p.name));
  const last = calls.shift();
  calls.reverse().forEach(c => c.success());
  assert.deepEqual(loaded,[]);
  assert.throws(() => last.success(), error => error === stop);
  assert.deepEqual(loaded,['./web-adapter']);

  // Two simultaneous failures must share a prompt. Retry just the missed
  // packages and wait for the slower of the two before starting the engine.
  calls.length = loaded.length = 0;
  runInNewContext(read('game.js'), { wx, GameGlobal, require: path => { loaded.push(path); throw stop; } });
  const firstPass = calls.splice(0);
  firstPass[1].fail();
  firstPass[0].fail();
  firstPass.slice(2).forEach(p => p.success());
  assert.equal(prompts.length,1);
  assert.deepEqual(loaded,[]);
  prompts[0].success({ confirm:true });
  assert.deepEqual(calls.map(p => p.name),[firstPass[1].name,firstPass[0].name]);
  calls[1].success();
  assert.deepEqual(loaded,[]);
  assert.throws(() => calls[0].success(), error => error === stop);
  assert.deepEqual(loaded,['./web-adapter']);
}
console.log(JSON.stringify({ scripts, meshes, sizes, total: Object.values(sizes).reduce((a,b)=>a+b) }));
