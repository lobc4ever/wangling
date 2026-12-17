import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const MiB = 1024 ** 2;
const banned = /\.(?:glb|gltf|blend|fbx|mp4|m4v|mov|avi|mkv|webm|gif|html?|zip|7z)$/i;
const devDirectory = /(?:^|\/)(?:\.git|node_modules|tests?|qa-suite|evidence|review)(\/|$)/i;

export function checkPackage(folder) {
  const root = resolve(folder);
  assert.ok(lstatSync(root).isDirectory(), 'Expected an expanded WeChat build directory');
  const errors = [];
  const sizes = { main: 0 };
  const packages = [];
  const files = new Map();
  function walk(directory = '') {
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
      const path = directory ? directory + '/' + entry.name : entry.name;
      if (devDirectory.test(path)) errors.push('QA or editor path: ' + path);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) {
        files.set(path, lstatSync(join(root, path)).size);
        if (banned.test(path)) errors.push('Forbidden build file: ' + path);
      } else errors.push('Unsupported build entry: ' + path);
    }
  }
  walk();
  function readJson(path) {
    assert.ok(files.has(path), path + ' missing');
    return JSON.parse(readFileSync(join(root, path), 'utf8').replace(/^\uFEFF/, ''));
  }
  const game = readJson('game.json');
  assert.equal(readJson('project.config.json').compileType, 'game');
  assert.ok(files.has('game.js'), 'Main game.js missing');
  const config = game.subPackages ?? game.subpackages ?? [];
  assert.ok(Array.isArray(config), 'Invalid game.json subpackages');
  for (const { name, root: rawRoot, independent } of config) {
    assert.ok(typeof rawRoot === 'string' && !rawRoot.includes('\\'), 'Use a relative subpackage root');
    const path = rawRoot.replace(/\/+$/, '');
    const key = name ?? path;
    assert.ok(path.split('/').every(part => part && part !== '.' && part !== '..' && !part.includes(':')),
      'Invalid subpackage root: ' + rawRoot);
    assert.ok(typeof key === 'string' && key && !Object.hasOwn(sizes, key) && key !== '__proto__',
      'Invalid/duplicate subpackage name: ' + key);
    assert.ok(!packages.some(p => path === p.path || path.startsWith(p.path + '/') || p.path.startsWith(path + '/')),
      'Overlapping subpackage roots: ' + path);
    if (!files.has(path + '/game.js')) errors.push('Missing subpackage game.js: ' + path);
    packages.push({ key, path, independent });
    sizes[key] = 0;
  }
  for (const [path, size] of files) {
    const pack = packages.find(p => path.startsWith(p.path + '/'));
    sizes[pack?.key ?? 'main'] += size;
  }
  const total = Object.values(sizes).reduce((a, b) => a + b, 0);
  if (sizes.main > 4 * MiB) errors.push('Main package > 4 MiB');
  if (total > 30 * MiB) errors.push('Total > 30 MiB');
  for (const { key, independent } of packages) {
    if (independent && sizes[key] > 4 * MiB) errors.push('Independent package > 4 MiB: ' + key);
  }
  return { source: 'local-directory-bytes', files: files.size, bytes: sizes, total, errors };
}
