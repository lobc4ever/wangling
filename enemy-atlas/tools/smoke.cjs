const { chromium } = require('playwright-core')
const fs = require('node:fs'),
  assert = require('node:assert/strict'),
  { pathToFileURL } = require('node:url')
async function smoke() {
  const browser = await chromium.launch({
    channel: process.env.BROWSER || 'chrome',
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    fs.mkdirSync('evidence', { recursive: true })
    const p = await browser.newPage({ viewport: { width: 1360, height: 820 } })
    const errors = []
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('request', (r) => {
      if (!r.url().startsWith('file:')) errors.push(r.url())
    })
    await p.goto(pathToFileURL('EnemyAtlas.html').href)
    const click = (s, i = 0) => p.locator(s).nth(i).click({ timeout: 2400 })
    const seek = async (t) =>
      p.locator('input').evaluate((el, t) => {
        el.value = String(t)
        el.dispatchEvent(new Event('input'))
      }, t)
    const snap = async (name) => {
      await p.waitForTimeout(130)
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow ' + name)
      await p.screenshot({ path: 'evidence/' + name + '.png', fullPage: true })
    }
    await seek(0.407)
    await snap('album')
    await p.screenshot({ path: 'evidence/album.jpg', quality: 91 })
    await click('.views button', 2)
    await snap('scale')
    await p.screenshot({ path: 'evidence/scale.jpg', quality: 91 })
    await click('.views button', 0)
    for (const [i, title] of ['弓手', '盾卫', '关弩校尉', '双生骨将', '雁津守将'].entries()) {
      await click('nav button', i)
      assert.equal(await p.textContent('h1'), title)
      await seek(0.67)
      if (i !== 3) await snap('profile-' + i)
    }
    await click('.views button', 1)
    await click('#replay')
    await click('.modes button', 1)
    await p.locator('#phase').filter({ hasText: '收招后换势' }).waitFor({ timeout: 2000 })
    await p.locator('#phase').filter({ hasText: '披风展开' }).waitFor({ timeout: 4000 })
    await p.setViewportSize({ width: 360, height: 640 })
    await click('#gray')
    await click('.views button', 1)
    for (const [i, t] of [0.67, 0.57, 0.9, 0.58, 1.8].entries()) {
      await click('nav button', i)
      if (i === 4) {
        await seek(0.1)
        await click('.modes button', 1)
      }
      await seek(t)
      await snap('grey-' + i)
    }
    await seek(3.105)
    await snap('chain')
    await click('#tone')
    await click('#camera button', 3)
    await snap('angle')
    await click('nav button', 2)
    await click('.modes button', 1)
    await click('#beats button', 1)
    await snap('reverse')
    assert((await p.textContent('#phase')).includes('右线'))
    await click('nav button', 0)
    assert.equal(await p.locator('#beats button').count(), 3)
    await click('.views button', 2)
    await snap('narrow')
    assert.deepEqual(errors, [])
    console.log(
      'Offline Chrome, 1360x820 + 360x640, 5 entries, boss phases, camera, grey and dark, no external requests',
    )
  } finally {
    await browser.close()
  }
}
smoke().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
