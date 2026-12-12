const { buildSync } = require('esbuild')
const fs = require('node:fs')
const js = buildSync({
  entryPoints: ['web/main.ts'],
  bundle: true,
  write: false,
  target: 'es2020',
  minify: true,
  charset: 'utf8',
  tsconfig: 'tools/check.json',
}).outputFiles[0].text
fs.writeFileSync(
  'EnemyAtlas.html',
  fs.readFileSync('web/album.html', 'utf8').replace('/*APP*/', () => js),
)
