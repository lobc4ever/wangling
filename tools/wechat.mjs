// Run on a local Creator WeChat build. Never put ad slots into the source tree.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { build } from 'vite';

const folder = resolve(process.argv[2] || 'dist/wechat');
const file = name => join(folder, name);
const domain = 'yanjin-board';
const pack = Boolean(process.argv[2]);
const config = pack ? JSON.parse(await readFile(file('game.json'), 'utf8')) : {};
const main = pack ? await readFile(file('game.js'), 'utf8') : '';
if (config.openDataContext && config.openDataContext !== domain) throw Error('构建已有其他开放数据域');
await build({
  configFile: false, publicDir: false,
  build: { target: 'es2018', outDir: file(domain), emptyOutDir: false,
    lib: { entry: 'wechat/index.ts', formats: ['iife'], name: 'YanjinBoard', fileName: () => 'index.js' } },
});
if (pack) {
  const settings = { all: process.env.YANJIN_ALL, revive: process.env.YANJIN_REVIVE, board: true,
    paired: process.argv.includes('--paired') || undefined };
  const prefix = 'GameGlobal.yanjin = ' + JSON.stringify(settings) + ';\n';
  if (process.env.YANJIN_APPID) {
    const project = JSON.parse(await readFile(file('project.config.json'), 'utf8'));
    project.appid = process.env.YANJIN_APPID;
    await writeFile(file('project.config.json'), JSON.stringify(project, null, 2));
  }
  config.openDataContext = domain;
  await writeFile(file('game.json'), JSON.stringify(config, null, 2));
  await writeFile(file('game.js'), prefix + main.replace(/^GameGlobal\.yanjin = .*;\r?\n/, ''));
}
