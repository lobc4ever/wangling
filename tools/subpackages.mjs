// Creator 3.8.7, merge_dep, one imported scene. Preserve native UUID paths.
import { readFile, writeFile, readdir, cp, stat } from 'node:fs/promises';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { inflateSync, deflateSync } from 'node:zlib';
import { strict as assert } from 'node:assert';

const [source, destination, mode] = process.argv.slice(2);
if (!source || !destination) throw Error('需要原始微信构建目录和新的分包输出目录');
const dir = resolve(destination);
const file = name => join(dir, name);
const json = async name => JSON.parse(await readFile(file(name), 'utf8'));
const write = (name, data) => writeFile(file(name), JSON.stringify(data));
const rel = relative(resolve(source), dir);
assert.ok(isAbsolute(rel) || rel.startsWith('..'), '请使用原始构建外的新目录');
await assert.rejects(stat(dir), { code: 'ENOENT' });
await cp(resolve(source), dir, { recursive: true, force: false, errorOnExist: true });
const settings = await json('src/settings.json');
assert.equal(settings.CocosEngine, '3.8.7');
assert.equal(settings.engine.platform, mode === 'web' ? 'web-mobile' : 'wechatgame');
const main = 'assets/main/';
const native = main + 'native/';
const groups = (await readdir(file(native))).sort();
const meshes = (await readdir(file(native), { recursive: true })).filter(path => path.endsWith('.bin'));
const lengths = [], decoded = [];
let before = 0, after = 0;
for (const path of meshes) {
  const blob = await readFile(file(native + path));
  const compressed = deflateSync(blob, { level: 9 });
  assert.deepEqual(inflateSync(compressed), blob);
  before += blob.length;
  after += compressed.length;
  lengths.push(blob.length);
  await writeFile(file(native + path), compressed);
}
// Use the built-in cc.Mesh decompressor. Leave src/effect.bin and textures alone.
function mark(value) {
  if (value === null || typeof value !== 'object') return;
  if (value.vertexBundles && value.primitives) {
    assert.ok(!value.compressed && !value.encoded);
    const views = [...value.vertexBundles.map(v => v.view), ...value.primitives.map(p => p.indexView).filter(Boolean)];
    decoded.push(Math.max(...views.map(v => v.offset + v.length)));
    value.compressed = true;
  } else Object.values(value).forEach(mark);
}
for (const entry of await readdir(file(main + 'import'), { recursive: true })) {
  if (!entry.endsWith('.json')) continue;
  const path = main + 'import/' + entry;
  const data = await json(path);
  const count = decoded.length;
  mark(data);
  if (decoded.length !== count) await write(path, data);
}
assert.ok(meshes.length > 0);
assert.deepEqual(decoded.sort(), lengths.sort(), '网格元数据与二进制不匹配');
if (mode === 'web') {
  console.log(JSON.stringify({ meshes: meshes.length, before, after }));
  process.exit(0);
}

const config = await json('game.json');
assert.ok(config.openDataContext === 'yanjin-board' && !config.subpackages && !config.subPackages);
assert.equal(config.deviceOrientation, 'portrait');
const roots = ['assets/internal', 'cocos-js/assets', ...groups.map(group => native + group)];
const packages = [];
for (const root of roots) {
  // Each subpackage needs its own game.js. Native content is still loaded by Creator.
  const name = 'ink' + packages.length;
  await writeFile(file(root + '/game.js'), '// ' + name + '\n', { flag: 'wx' });
  packages.push({ name, root: root + '/' });
}
config.subpackages = packages;
await write('game.json', config);
const game = await readFile(file('game.js'), 'utf8');
assert.ok(game.includes('function __initApp ()'));
const boot = await readFile(new URL('preload.js', import.meta.url), 'utf8');
await writeFile(file('game.js'), game.replace('function __initApp ()', 'function startCreator ()') +
  '\n' + boot.replace("['PACKS']", JSON.stringify(packages.map(p => p.name))));
const sizes = { main: 0 };
for (const entry of await readdir(dir, { recursive: true })) {
  const item = await stat(file(entry));
  if (!item.isFile()) continue;
  const key = packages.find(p => entry.replaceAll('\\', '/').startsWith(p.root))?.name ?? 'main';
  sizes[key] = (sizes[key] ?? 0) + item.size;
}
console.log(JSON.stringify({ meshes: meshes.length, before, after, sizes }));
// Local byte checks only. DevTools upload stats are authoritative.
assert.ok(sizes.main<=4*1024**2, 'main exceeds 4 MiB');
for (const pack of packages) if (pack.independent) assert.ok(sizes[pack.name]<=4*1024**2);
assert.ok(Object.values(sizes).reduce((a,b)=>a+b,0)<=30*1024**2, 'total exceeds 30 MiB');
