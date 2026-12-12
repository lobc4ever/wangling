import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const workspace = fileURLToPath(new URL('../', import.meta.url));
const SUPPORTED_MODEL_HASH = 'ea1aed067b9e956fea7970868584d7883fd7b690c4a8acd0f77dc54f69ef35b7';
const SCRIPT_UUID = '760bacce-d27c-4357-9e29-acd74ca0df53';
const SCENE_UUID = '8cdfd3bb-514c-4648-889f-5e1bbfb71a89';
const GAME_SCENE = '01_CourtyardBattle';

function serializeScriptId(uuid) {
  const hex = uuid.replaceAll('-', '');
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = hex.slice(0, 5);
  for (let i = 5; i < hex.length; i += 3) {
    const n = parseInt(hex.slice(i, i + 3), 16);
    result += chars[n >> 6] + chars[n & 63];
  }
  return result;
}

const json = async (path, value) => writeFile(path, JSON.stringify(value, null, 2) + '\n');

async function destinationMustBeNew(path) {
  try {
    await stat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error('输出目录已经存在，请使用一个新目录。');
}

async function assemble(archive, output) {
  if (!archive) throw new Error('用法 npm run assemble -- <山河卷 v2.2.0 ZIP> [新工程目录]');
  const hash = createHash('sha256').update(await readFile(archive)).digest('hex');
  if (hash !== SUPPORTED_MODEL_HASH) throw new Error('底稿的 SHA-256 与 MUT-182 v2.2.0 不符。');
  const target = resolve(output ?? join(workspace, 'creator-playtest'));
  await destinationMustBeNew(target);
  await mkdir(dirname(target), { recursive: true });
  const temp = await mkdtemp(join(dirname(target), '.courtyard-'));
  try {
    const unzip = process.platform === 'linux'
      ? spawnSync('unzip', ['-q', archive, '-d', temp], { stdio: 'inherit' })
      : spawnSync('tar', ['-xf', archive, '-C', temp], { stdio: 'inherit' });
    if (unzip.error || unzip.status !== 0) throw unzip.error ?? new Error('底稿解压失败。');

    const project = join(temp, 'Yanjin');
    const assets = join(project, 'assets');
    const src = join(assets, 'Courtyard');
    const game = join(src, 'game');
    await mkdir(game, { recursive: true });
    const files = await readdir(join(workspace, 'game'));
    for (const name of files.filter(name => name.endsWith('.ts'))) {
      const file = await readFile(join(workspace, 'game', name), 'utf8');
      await writeFile(join(game, name), file.replace(/(from '\.\/[^']+)\.ts'/g, "$1'"));
    }
    const entry = await readFile(join(workspace, 'creator', 'CourtyardEntry.ts'), 'utf8');
    await writeFile(join(src, 'CourtyardEntry.ts'), entry.replace(/(from ')\.\.\/game\/([^']+)\.ts'/g, "$1./game/$2'"));
    await json(join(src, 'CourtyardEntry.ts.meta'), {
      ver: '4.0.24', importer: 'typescript', imported: true, uuid: SCRIPT_UUID, files: [], subMetas: {}, userData: {},
    });

    const objects = JSON.parse(await readFile(join(assets, '01_Courtyard.scene'), 'utf8'));
    const [asset, scene] = objects;
    asset._name = GAME_SCENE;
    scene._name = GAME_SCENE;
    const cameraRef = scene._children.find(ref => objects[ref.__id__]._name === 'Main Camera');
    const camera = objects[cameraRef.__id__];
    const reviewMeta = JSON.parse(await readFile(join(assets, 'ModelReview.ts.meta'), 'utf8'));
    const id = serializeScriptId(reviewMeta.uuid);
    const reviewRef = camera._components.find(ref => objects[ref.__id__].__type__ === id);
    if (!reviewRef) throw new Error('找不到底稿 ModelReview 节点。');
    objects[reviewRef.__id__].__type__ = serializeScriptId(SCRIPT_UUID);
    const sceneMeta = JSON.parse(await readFile(join(assets, '01_Courtyard.scene.meta'), 'utf8'));
    sceneMeta.uuid = SCENE_UUID;
    await json(join(assets, GAME_SCENE + '.scene'), objects);
    await json(join(assets, GAME_SCENE + '.scene.meta'), sceneMeta);

    const build = JSON.parse(await readFile(join(project, 'review-build.json'), 'utf8'));
    const profile = JSON.parse(await readFile(join(project, 'settings/v2/packages/project.json'), 'utf8'));
    profile.general.designResolution = { width: 360, height: 640, fitWidth: true, fitHeight: true };
    await json(join(project, 'settings/v2/packages/project.json'), profile);
    const packageFile = join(project, 'package.json');
    const manifest = JSON.parse(await readFile(packageFile, 'utf8'));
    manifest.name = 'Yanjin-Courtyard';
    manifest.uuid = 'fa8a93f8-6836-4d61-888e-0b22304df23a';
    await json(packageFile, manifest);
    await json(join(project, 'courtyard-build.json'), {
      ...build, name: 'courtyard', outputName: 'courtyard',
      scenes: [{ url: 'db://assets/' + GAME_SCENE + '.scene', uuid: SCENE_UUID }],
      startScene: SCENE_UUID,
    });

    await destinationMustBeNew(target);
    await rename(project, target);
    const models = join(workspace, 'preview', 'public', 'models');
    await mkdir(models, { recursive: true });
    const names = ['Stage01.glb', 'Wayfarer.glb', 'Skull.glb'];
    for (const name of names) await cp(join(target, 'assets', 'Models', name), join(models, name));
    await json(join(models, 'courtyard.json'), { assets: names });
    console.log('Creator 工程 ' + (relative(workspace, target) || target));
    console.log('启动场景 assets/' + GAME_SCENE + '.scene');
    console.log('浏览器预览已识别本地底稿。');
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

await assemble(process.argv[2] && resolve(process.argv[2]), process.argv[3]).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
