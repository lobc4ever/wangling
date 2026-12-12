const es = require('esbuild'),
  fs = require('node:fs')
const code = es.buildSync({
  stdin: {
    contents:
      "export * from './assets/Atlas/Stage'; export * from './assets/Atlas/Score'; export * from './assets/Atlas/Ink'; export * from './assets/Atlas/Actor'",
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
  tsconfig: 'tools/check.json',
})
const mod = { exports: {} }
new Function('exports', 'module', code.outputFiles[0].text)(mod.exports, mod)
const lib = mod.exports
const { carve, roles, Album, lens, Stage, rotate, add, mul, turn } = lib
function bounds(parts, l) {
  let lo = [Infinity, Infinity, Infinity],
    hi = lo.map((a) => -a)
  let [x, y, z, w] = turn(-l.pitch, l.yaw),
    inv = [-x, -y, -z, w]
  for (const {
    mesh,
    transform: { p, q, s },
  } of parts) {
    const a = mesh.positions
    for (let i = 0; i < a.length; i += 3) {
      let v = rotate(
        inv,
        add(add(p, rotate(q, [a[i] * s[0], a[i + 1] * s[1], a[i + 2] * s[2]])), mul(l.focus, -1)),
      )
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], v[k])
        hi[k] = Math.max(hi[k], v[k])
      }
    }
  }
  return [lo, hi]
}
if (require.main === module) {
  for (const r of roles) {
    const parts = carve(r).sample({ idle: true, t: 0 }),
      l = { focus: [0, 0, 0], yaw: 0, pitch: 0 }
    console.log(
      r,
      parts.reduce((s, t) => s + t.mesh.indices.length / 3, 0),
      bounds([parts[1]], l)[1][1],
      bounds(parts, l)[0][1],
    )
  }
  const a = new Album(),
    stage = new Stage()
  for (const v of ['portrait', 'field', 'scale']) {
    a.change(v)
    for (const i of [0, 1, 2, 3, 4]) {
      if (v !== 'scale') a.select(i, i === 4)
      const l = lens(a, 1),
        ll = lens(a, 2.6)
      let min = [0, 0],
        max = [0, 0]
      for (let t = 0; t < a.clip.duration; t += 0.16) {
        a.t = t
        const [lo, hi] = bounds(stage.render(a), l)
        for (let k = 0; k < 2; k++) {
          min[k] = Math.min(min[k], lo[k])
          max[k] = Math.max(max[k], hi[k])
        }
        if (v === 'scale') break
      }
      console.log(
        v,
        i,
        min.map((x) => x.toFixed(2)),
        max.map((x) => x.toFixed(2)),
        l.span / 2,
        ll.span / 2,
      )
      if (v === 'scale') break
    }
  }
}
module.exports = { ...lib, bounds }
