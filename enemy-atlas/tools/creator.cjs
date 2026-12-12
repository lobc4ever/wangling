const { chromium } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  http = require('node:http')
const root = path.resolve('build/web-mobile')
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
}
const server = http.createServer((req, res) => {
  if (req.url === '/favicon.ico') return res.writeHead(204).end()
  const file = path.resolve(root, '.' + (req.url === '/' ? '/index.html' : req.url.split('?')[0]))
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
    return res.writeHead(404).end()
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream')
  fs.createReadStream(file).pipe(res)
})
async function test() {
  if (!fs.existsSync(root + '/index.html')) throw Error('Build atlas-build.json in Creator first')
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const browser = await chromium.launch({
    channel: process.env.BROWSER || 'chrome',
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    fs.mkdirSync('evidence', { recursive: true })
    const p = await browser.newPage({ viewport: { width: 360, height: 640 }, hasTouch: true })
    const errors = []
    p.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
      if (msg.type() === 'warning') console.warn(msg.text().slice(0, 200))
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('response', (r) => {
      if (r.status() >= 400 && !r.url().includes('favicon')) errors.push(r.url())
    })
    await p.goto('http://127.0.0.1:' + server.address().port)
    await p.waitForTimeout(3000)
    const snap = async (name) => {
      await p.waitForTimeout(450)
      await p.screenshot({ path: 'evidence/cc-' + name + '.png' })
    }
    await snap('twins')
    await p.touchscreen.tap(294, 538)
    await p.waitForTimeout(300)
    await p.touchscreen.tap(180, 602)
    await p.waitForTimeout(2900)
    await snap('lord')
    await p.touchscreen.tap(180, 538)
    await p.waitForTimeout(300)
    await p.touchscreen.tap(180, 538)
    await snap('scale')
    await p.waitForTimeout(650)
    await snap('later')
    await p.touchscreen.tap(294, 538)
    await snap('touch')
    const pc = await browser.newPage({ viewport: { width: 960, height: 540 } })
    await pc.goto(p.url())
    await pc.waitForTimeout(2600)
    await pc.mouse.click(480, 270)
    await pc.keyboard.press('3', { delay: 150 })
    await pc.waitForTimeout(450)
    await pc.screenshot({ path: 'evidence/cc-keys.png' })
    if (errors.length) throw Error(errors.slice(0, 6).join('\n'))
    console.log('Creator page loaded at 360x640, check cc-*.png for content')
  } finally {
    await browser.close()
  }
}
test()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => server.close())
