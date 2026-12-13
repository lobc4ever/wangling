import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { mkdirSync, openSync, closeSync, copyFileSync, writeFileSync, readFileSync } from 'node:fs';

const [zip, creator, output] = process.argv.slice(2);
if (!zip || !creator || !output) throw Error('需要 MUT-182 ZIP、Creator 3.8.7 可执行文件和新输出目录');
const root = resolve(output), project = join(root, 'Creator');
mkdirSync(root);
function run(command, args, log) {
  const fd = log && openSync(join(root, log + '.log'), 'w');
  try {
    const result = spawnSync(command, args, {
      windowsHide: true, stdio: fd ? ['ignore',fd,fd] : 'inherit',
    });
    if (result.error) throw result.error;
    if (result.status !== 0 && !(log && result.status === 36)) {
      throw Error((log || args[0]) + ' failed, status ' + result.status);
    }
  } finally { if (fd) closeSync(fd); }
}
const tool = (name, ...args) => run(process.execPath, ['tools/' + name + '.mjs', ...args]);
tool('assemble', zip, project, '--candidate');
for (const name of ['wechat','courtyard']) {
  console.log('Creator 3.8.7 · ' + name);
  run(resolve(creator), ['--project', project, '--build', 'configPath=' + join(project, name + '-build.json')], name);
}
const wx = join(project, 'build', 'wechatgame');
tool('wechat', wx);
tool('subpackages', wx, join(root, 'WeChat'));
tool('verify-wechat', join(root, 'WeChat'));
const web = join(root, 'Web');
tool('subpackages', join(project, 'build', 'courtyard'), web, 'web');
copyFileSync('tools/serve.mjs', join(web, 'serve.mjs'));
writeFileSync(join(web, 'Play.cmd'), '@echo off\r\ncd /d "%~dp0"\r\nnode serve.mjs --open\r\nif errorlevel 1 pause\r\n');
const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
writeFileSync(join(root, 'VERSION.txt'), 'Yanjin ' + version + ' / Creator 3.8.7\n');
console.log('Yanjin', version, '· WeChat / Web / Creator');
