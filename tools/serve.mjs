// Local Creator Web export. No project dependencies are required.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, relative, isAbsolute, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
const root = dirname(fileURLToPath(import.meta.url));
const types = { '.mp3': 'audio/mpeg', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript',
  '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    const file = resolve(root, '.' + (path === '/' ? '/index.html' : path));
    const rel = relative(root, file);
    if (isAbsolute(rel) || rel.startsWith('..')) throw Error();
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache' });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
server.listen(4217, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:4217/';
  console.log(url, '· Ctrl+C 退出');
  if (process.platform === 'win32' && process.argv.includes('--open')) {
    spawn('explorer.exe', [url], { windowsHide: true, stdio: 'ignore' });
  }
});
