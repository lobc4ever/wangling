import { Ink, V, Pose, Part, D, I, turn, part, pose, joint, rotate, add, mul } from './Ink'
import {
  Album,
  cast,
  roles,
  Role,
  activeCue,
  Cue,
  lanes,
  lineWidth,
  radius,
  formation,
  heights,
  clamp,
  smooth,
  shieldArc,
} from './Score'
import { carve } from './Actor'

function flat(m: Ink, x: number, z: number, w: number, d: number, y: number, t: number) {
  m.quad([x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y, z + d], [x - w / 2, y, z + d], t)
}
const point = (a: number, r: number, y: number): V => [Math.sin(a * D) * r, y, Math.cos(a * D) * r]
function circle(m: Ink, r: number, w: number, y: number, t: number, range = 180) {
  const n = range === 180 ? 120 : 48
  for (let i = 0; i < n; i++) {
    const a = range * ((2 * i) / n - 1),
      b = range * ((2 * (i + 1)) / n - 1)
    m.quad(point(a, r, y), point(b, r, y), point(b, r - w, y), point(a, r - w, y), t)
  }
}
function shadow() {
  const m = new Ink()
  for (let i = 0; i < 34; i++) {
    const a = (i * Math.PI * 2) / 34,
      x = 0.367 * Math.cos(a),
      z = 0.166 * Math.sin(a)
    const r = 0.75 + 0.241 * Math.sin(91 * i)
    m.tri(
      [0, 0.001, 0],
      [x * r, 0.001, z * r],
      [0.33 * Math.cos(a + 0.4), 0.001, 0.156 * Math.sin(a + 0.4)],
      83,
    )
    flat(m, x * 0.7, z * 0.79, 0.13 + 0.111 * Math.cos(i * 23), 0.006, 0.002, 62)
  }
  return m
}
function warning(kind: 'sweep' | 'push') {
  const m = new Ink(),
    arc = kind === 'sweep' ? 180 : shieldArc / 2
  circle(m, 1, 0.074, 0.003, 252, arc)
  circle(m, 0.986, 0.045, 0.006, 16, arc)
  for (let a = -arc; a < arc; a += 12) {
    const tooth = (r: number, w: number, y: number, t: number) =>
      m.tri(point(a - w, 0.962, y), point(a + w, 0.962, y), point(a, r, y), t)
    tooth(0.826, 4.7, 0.007, 248)
    tooth(0.854, 3.7, 0.009, 18)
  }
  if (kind === 'push') {
    for (const s of [-1, 1]) {
      const p = (r: number, a: number) => point(s * (arc + a), r, 0.004)
      m.quad(p(0.14, -5), p(0.98, -1), p(0.98, 1), p(0.14, 5), 22)
    }
    for (let j = 0; j < 2; j++) {
      const z = 0.47 + j * 0.14
      for (const s of [-1, 1])
        m.quad(
          [0, 0.01, z],
          [s * 0.145, 0.01, z - 0.103],
          [s * 0.145, 0.01, z - 0.049],
          [0, 0.01, z + 0.054],
          22,
        )
    }
  }
  return m
}
function hatch() {
  const m = new Ink()
  for (let i = -12; i <= 12; i++) {
    const x = i * 0.07,
      z = Math.sqrt(Math.max(0, 0.84 * 0.84 - x * x))
    flat(m, x, -z, 0.012, 2 * z, 0.001, 161)
  }
  circle(m, 1, 0.006, 0.002, 55)
  return m
}
function line(solid: boolean) {
  const m = new Ink()
  for (let j = 0; j < 10; j++) {
    const z = 0.53 + j * 0.59,
      d = solid ? 0.59 : 0.379
    flat(m, 0, z, lineWidth, d, 0.01, 247)
    flat(m, 0, z + 0.008, lineWidth - 0.123, d - 0.016, 0.014, 20)
    if (!solid) flat(m, 0, z + 0.05, 0.102, 0.058, 0.016, 234)
  }
  flat(m, 0, 6.28, lineWidth, 0.25, 0.02, 252)
  flat(m, 0, 6.315, lineWidth - 0.04, 0.164, 0.023, 15)
  return m
}
function ruler() {
  const m = new Ink()
  for (let i = 0; i <= 4; i++) {
    const y = i === 0 ? 0.003 : i
    m.quad(
      [-11.6, y, -1.83],
      [11.6, y, -1.83],
      [11.6, y + 0.013, -1.83],
      [-11.6, y + 0.013, -1.83],
      i === 0 ? 36 : 171,
    )
  }
  return m
}
function ground() {
  const m = new Ink()
  for (let i = 0; i < 48; i++) {
    const r = 1.1 + (i % 14) * 0.06,
      t = 144 + Math.cos(19 * i) * 31
    const start = 73 * i
    for (let j = 0; j < 24; j++) {
      const a = start + j
      m.quad(
        point(a, r, -0.01),
        point(a + 1, r, -0.01),
        point(a + 1, r - 0.003 * j, -0.01),
        point(a, r - 0.003 * j, -0.01),
        t,
      )
    }
  }
  return m
}
const dash = line(false),
  bar = line(true),
  ring = warning('sweep'),
  fan = warning('push'),
  fill = hatch()
const brush = shadow(),
  grids = ruler(),
  wash = ground(),
  active = new Ink(),
  bead = new Ink()
flat(active, 0, 0.55, 1.35, 0.134, 0.032, 241)
flat(active, 0, 0.566, 1.27, 0.101, 0.037, 13)
flat(bead, 0, 0, lineWidth, 0.257, 0.029, 251)
flat(bead, 0, 0.035, lineWidth - 0.103, 0.187, 0.038, 19)
const trail = new Ink()
flat(trail, 0, 0, 0.21, 1, 0.021, 251)
flat(trail, 0, 0, 0.123, 1, 0.025, 13)
export function warn(c: Cue, t: number, base: Pose, out: Part[]) {
  const k = clamp((t - c.start) / (c.hit - c.start))
  if (c.move === 'open' || t < c.start || t >= c.hit + 0.125) return
  if (c.move === 'sweep' || c.move === 'push') {
    const r = radius(c.role)
    if (c.move === 'sweep') {
      out.push(part(fill, joint(base, [0, 0, 0], turn(0, 45), r)))
      out.push(part(ring, joint(base, [0, 0, 0], I, r * (1 + 0.125 * (1 - k)))))
    } else out.push(part(fan, joint(base, [0, 0, 0], I, 2.48 + 0.29 * k)))
    return
  }
  for (const { x, at } of lanes(c)) {
    if (t >= at + 0.125) continue
    const progress = clamp((t - c.start) / (at - c.start))
    out.push(part(t >= at - 0.154 ? bar : dash, joint(base, [x, 0, 0])))
    if (progress > 0 && t < at - 0.154) {
      const joined = joint(base, [x, 0, 0.54])
      joined.s[2] = progress * 5.612
      out.push(part(trail, joined))
    }
    out.push(part(bead, joint(base, [x, 0, 0.54 + progress * 5.612])))
  }
}
export interface Lens {
  focus: V
  yaw: number
  pitch: number
  span: number
}
/** Vertical orthographic span, with width guard for portrait phones. */
export function lens(a: Album, aspect: number): Lens {
  const scale = a.view === 'scale',
    field = a.view === 'field',
    pair = a.index === 3
  const tall = a.index >= 2
  let y = pair ? 1.93 : a.index === 4 ? 1.95 : heights[cast(a.index)[0]] * 0.49,
    z = 0,
    pitch = 8
  let h = pair ? 5.56 : a.index === 4 ? 5.21 : tall ? 4.28 : heights[cast(a.index)[0]] * 1.46
  let w = pair ? 10.85 : a.index === 4 ? 7.64 : h * 1.26
  if (scale) {
    y = 1.68
    pitch = 0
    h = 6.2
    w = 23.84
  } else if (field) {
    const ranged = a.index === 0 || a.index === 2
    y = a.index === 1 ? 0.66 : 0.48
    z = ranged ? 2.01 : a.index === 1 ? 0.93 : a.index === 4 ? 1.04 : 0
    pitch = 33
    h = pair ? 8.6 : ranged ? 7.65 : a.index === 1 ? 5.66 : 9.92
    w = pair ? 14.52 : ranged ? 8.8 : a.index === 1 ? 7.16 : 10.4
    if (Math.abs(a.yaw) > 0.01) {
      h = Math.max(h, pair ? 10.5 : 10.4)
      w = Math.max(w, 11.8)
    }
  }
  return {
    focus: [a.view === 'portrait' && pair ? -0.39 : 0, y, z],
    pitch,
    yaw: scale ? 0 : a.yaw,
    span: Math.max(h, w / aspect) / a.zoom,
  }
}
export function camera(l: Lens) {
  const q = turn(-l.pitch, l.yaw)
  return pose(add(l.focus, rotate(q, [0, 0, 32])), q)
}
export function project(v: V, l: Lens) {
  const [x, y, z, w] = turn(-l.pitch, l.yaw)
  return rotate([-x, -y, -z, w], add(v, mul(l.focus, -1)))
}
export class Stage {
  private models = new Map<Role, ReturnType<typeof carve>>()
  render(a: Album) {
    const scale = a.view === 'scale',
      out: Part[] = [],
      field = a.view === 'field'
    if (scale) out.push(part(grids))
    for (const role of scale ? roles : cast(a.index)) {
      let figure = this.models.get(role)
      if (!figure) {
        figure = carve(role)
        this.models.set(role, figure)
      }
      const side = role === 'long' ? -1 : role === 'short' ? 1 : 0
      const x = scale ? formation[roles.indexOf(role)] : side * (field ? 2.41 : 1.86)
      const t = scale ? 0 : a.t,
        cue = scale ? undefined : activeCue(a.clip, role, t)
      const open = role === 'lord' && a.low ? smooth(t) : 0
      let yaw = 0
      if (role === 'shield' && cue) yaw = -21 * (1 - smooth(t / 0.3))
      const base = pose([x, 0, 0], turn(0, yaw))
      if (!scale) out.push(part(wash, joint(base, [0, 0, 0], I, heights[role] * 0.44)))
      if (field) {
        for (const c of a.clip.cues) if (c.role === role) warn(c, t, base, out)
        if (side && cue && t < cue.hit) out.push(part(active, base))
      }
      const stride =
        role === 'shield' && cue
          ? 1.06 * smooth((t - cue.hit + 0.142) / 0.142) * (1 - smooth((t - cue.hit) / (cue.end - cue.hit)))
          : 0
      out.push(part(brush, joint(base, [0, 0.001, stride], I, heights[role])))
      out.push(...figure.sample({ x, yaw, t, cue, open, idle: scale }))
    }
    return out
  }
}
