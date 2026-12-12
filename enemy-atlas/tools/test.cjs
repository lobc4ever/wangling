const assert = require('node:assert/strict')
const fs = require('node:fs')
const {
  Album,
  Stage,
  carve,
  page,
  lanes,
  roles,
  heights,
  activeCue,
  lineWidth,
  shieldArc,
  radius,
  lens,
  bounds,
  warn,
  pose,
} = require('./measure.cjs')
const close = (a, b, tolerance = 1e-7) => assert(Math.abs(a - b) <= tolerance, a + ' ≠ ' + b)
const front = { focus: [0, 0, 0], pitch: 0, yaw: 0 }
const stage = new Stage(),
  a = new Album()
const scores = [
  [0, false, [[0, 1.1, 2.3]]],
  [1, false, [[0, 0.9, 1.9]]],
  [2, false, [[0, 1.45, 3.05]]],
  [2, true, [[0, 1.45, 3.05]]],
  [
    3,
    false,
    [
      [0, 1.1, 2.6],
      [1.4, 2.5, 4],
    ],
  ],
  [
    4,
    false,
    [
      [0, 1.2, 2.6],
      [2.6, 4.05, 5.45],
    ],
  ],
  [
    4,
    true,
    [
      [0, 1, 1],
      [1, 2.2, 2.2],
      [2.2, 3.65, 5.45],
    ],
  ],
]
for (const [idx, low, expected] of scores) {
  const clip = page(idx, low)
  assert.deepEqual(
    clip.cues.map((c) => [c.start, c.hit, c.end]),
    expected,
  )
  for (const c of clip.cues) {
    if (c.move !== 'volley') continue
    const [first, second] = lanes(c)
    close(first.at - c.start, 1)
    close(second.at - c.start, 1.45)
    assert.equal(first.x > 0, idx === 2 && low)
    close(Math.abs(first.x - second.x) - lineWidth, 2.2)
    const parts = []
    warn(c, c.start + 0.42, pose(), parts)
    const left = parts.filter((p) => p.transform.p[0] < 0),
      right = parts.filter((p) => p.transform.p[0] > 0)
    close(bounds(right, front)[0][0] - bounds(left, front)[1][0], 2.2)
  }
  for (let i = 0; i <= clip.duration * 100; i++) {
    const t = i / 100
    const live = clip.cues.filter((c) => c.start <= t && t < c.hit && c.move !== 'open')
    assert(live.length <= 1)
    if (idx === 3) assert(!live.length || live[0].role === (t < 1.4 ? 'long' : 'short'))
  }
}
close(radius('lord'), 4)
close(shieldArc, 120)
const twins = page(3)
assert.equal(activeCue(twins, 'short', 1.39), undefined)
assert.equal(activeCue(twins, 'long', 2.6), undefined)
a.select(4)
a.tick(0.4)
a.requestPhase(true)
a.tick(2.1)
assert(a.pending && !a.low)
a.tick(0.15)
assert(a.low && !a.pending)
close(a.t, 0.05)
a.tick(5.5)
close(a.t, 1.1)
a.select(4)
a.tick(3)
a.requestPhase(true)
a.tick(2.65)
close(a.t, 0.2)
a.select(4)
a.requestPhase(true)
a.select(1)
assert(!a.pending && !a.low)
close(a.t, 0)
a.seek(0.77)
a.tick(6)
close(a.t, 0.77)
a.select(2, true)
a.tick(1.2)
a.select(0)
const newPage = new Album()
newPage.select(0)
assert.deepEqual(
  stage.render(a).map((p) => p.mesh),
  stage.render(newPage).map((p) => p.mesh),
)
const meshes = new Set()
for (const role of roles) {
  const parts = carve(role).sample({ idle: true, t: 0 })
  close(bounds([parts[1]], front)[1][1], heights[role], 0.003)
  close(bounds(parts, front)[0][1], 0)
  for (const p of parts) meshes.add(p.mesh)
}
let frames = 0
for (const [idx, low] of scores) {
  a.select(idx, low)
  for (const mode of ['field', 'portrait', 'scale']) {
    a.change(mode)
    const l = lens(a, 1)
    const halfX = l.span / 2,
      halfY = lens(a, 3.9).span / 2
    const samples = new Set(a.clip.beats.map((b) => b.time))
    for (let j = 0; j <= a.clip.duration * 10; j++) samples.add(j / 10)
    for (const t of samples) {
      a.seek(t)
      const parts = stage.render(a)
      const [lo, hi] = bounds(parts, l)
      const msg = JSON.stringify({ idx, low, mode, t, lo, hi, halfX, halfY })
      assert(lo[0] >= -halfX && hi[0] <= halfX && lo[1] >= -halfY && hi[1] <= halfY, msg)
      for (const { mesh, transform } of parts) {
        meshes.add(mesh)
        close(Math.hypot(...transform.q), 1, 0.00001)
        assert(transform.s.every((n) => Number.isFinite(n) && n > 0))
      }
      frames++
      if (mode === 'scale') break
    }
  }
}
for (const { positions, colors, indices } of meshes) {
  assert(positions.length % 3 === 0 && positions.length > 0)
  assert(positions.every(Number.isFinite))
  assert(colors.length === (positions.length / 3) * 4)
  for (let j = 0; j < colors.length; j += 4) {
    assert(colors[j] === colors[j + 1] && colors[j + 1] === colors[j + 2])
    assert(colors[j] >= 0 && colors[j] <= 1 && colors[j + 3] === 1)
  }
  assert(indices.length % 3 === 0 && indices.length > 0)
  assert(indices.every((i) => Number.isInteger(i) && i >= 0 && i < positions.length / 3 && i <= 65535))
}
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const build = json('atlas-build.json'),
  scene = json('assets/EnemyAtlas.scene')
assert.equal(build.startScene, json('assets/EnemyAtlas.scene.meta').uuid)
assert.equal(scene[1]._id, build.startScene)
const hex = json('assets/Atlas/AtlasView.ts.meta').uuid.replaceAll('-', '')
let script = hex.slice(0, 5)
const b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
for (let i = 5; i < hex.length; i += 3) {
  const k = parseInt(hex.slice(i, i + 3), 16)
  script += b64[k >> 6] + b64[k % 64]
}
assert.equal(scene[scene[2]._components[0].__id__].__type__, script)
assert(!JSON.stringify(scene).includes('__uuid__'))
console.log(
  'PASS: 7 timelines, 6 heights, 2.2 m gap, phase queue, switch/reset, scene UUIDs, ' +
    meshes.size +
    ' meshes, ' +
    frames +
    ' framed poses',
)
