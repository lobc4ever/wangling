export type V = [number, number, number]
export type Q = [number, number, number, number]
export const O: V = [0, 0, 0],
  I: Q = [0, 0, 0, 1],
  D = Math.PI / 180
export const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const mul = (a: V, n: number): V => [a[0] * n, a[1] * n, a[2] * n]
export function cross([a, b, c]: V, [x, y, z]: V): V {
  return [b * z - c * y, c * x - a * z, a * y - b * x]
}
function unit(v: V) {
  return mul(v, 1 / (Math.hypot(...v) || 1))
}
export function product([a, b, c, d]: Q, [x, y, z, w]: Q): Q {
  return [
    a * w + d * x + b * z - c * y,
    b * w + d * y + c * x - a * z,
    c * w + d * z + a * y - b * x,
    d * w - a * x - b * y - c * z,
  ]
}
export function turn(x = 0, y = 0, z = 0) {
  const s = (n: number) => Math.sin((n * D) / 2),
    c = (n: number) => Math.cos((n * D) / 2)
  return product([0, s(y), 0, c(y)], product([s(x), 0, 0, c(x)], [0, 0, s(z), c(z)]))
}
export function rotate(q: Q, v: V): V {
  const a: V = [q[0], q[1], q[2]],
    b = mul(cross(a, v), 2)
  return add(v, add(mul(b, q[3]), cross(a, b)))
}
export interface Pose {
  p: V
  q: Q
  s: V
}
export function pose(p: V = O, q: Q = I, size = 1): Pose {
  return { p, q, s: [size, size, size] }
}
export function joint(root: Pose, v: V, q: Q = I, n = 1): Pose {
  return { p: add(root.p, rotate(root.q, mul(v, root.s[0]))), q: product(root.q, q), s: mul(root.s, n) }
}
export function between(a: V, b: V, w = 1): Pose {
  const delta = add(b, mul(a, -1)),
    [x, y, z] = unit(delta)
  const k = Math.sqrt(2 * (1 + y))
  return { p: a, q: k < 1e-5 ? [1, 0, 0, 0] : [z / k, 0, -x / k, k / 2], s: [w, Math.hypot(...delta), w] }
}
type Ring = [number, number, number, number?, number?] // y, x radius, z radius, x, z
/** Two-sided unlit triangles with baked wash. One batch per articulated part. */
export class Ink {
  positions: number[] = []
  colors: number[] = []
  indices: number[] = []
  private seed = 151
  v([x, y, z]: V, tone: number, fleck = 0) {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0
    const c = Math.min(1, Math.max(0.025, (tone + (this.seed / 4294967296 - 0.5) * fleck) / 255))
    this.positions.push(x, y, z)
    this.colors.push(c, c, c, 1)
    return this.positions.length / 3 - 1
  }
  tri(a: V, b: V, c: V, t: number) {
    this.indices.push(this.v(a, t), this.v(b, t), this.v(c, t))
  }
  quad(a: V, b: V, c: V, d: V, t: number, t2 = t, f = 0) {
    const k = this.v(a, t, f)
    this.v(b, t, f)
    this.v(c, t2, f)
    this.v(d, t2, f)
    this.indices.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }
  /** Closed bands also serve as lamellar skirts, helms and segmented bone. */
  loft(rings: Ring[], tone: number, n = 24, flute = 0) {
    for (let j = 0; j < rings.length; j++) {
      const [y, w, d, cx = 0, cz = 0] = rings[j]
      for (let i = 0; i < n; i++) {
        const a = (2 * Math.PI * i) / n,
          x = Math.sin(a),
          z = Math.cos(a)
        const shade = 0.79 + 0.18 * z - 0.23 * x + 0.09 * Math.cos(10 * a) - (i % 2) * flute
        const k = this.v([cx + x * w, y, cz + d * z], tone * shade, Math.min(tone * 0.46, 38))
        if (j) {
          const l = i ? k - 1 : k + n - 1
          this.indices.push(l - n, l, k, k, k - n, l - n)
        }
      }
    }
  }
  oval([x, y, z]: V, w: number, h: number, d: number, t: number, n = 14) {
    const rings: Ring[] = []
    const m = Math.max(4, Math.ceil(n * 0.56))
    for (let j = 0; j <= m; j++) {
      const a = (Math.PI * j) / m
      rings.push([y - h * Math.cos(a), w * Math.sin(a), d * Math.sin(a), x, z])
    }
    this.loft(rings, t, n)
  }
  box([x, y, z]: V, w: number, h: number, d: number, t: number) {
    const p = (i: number, j: number, k: number): V => [x + i * w, y + j * h, z + k * d]
    for (const k of [-1, 1]) {
      this.quad(p(-1, -1, k), p(1, -1, k), p(1, 1, k), p(-1, 1, k), t * 0.68, t, 20)
      this.quad(p(k, -1, -1), p(k, -1, 1), p(k, 1, 1), p(k, 1, -1), t * 0.51, t * 0.73, 16)
      this.quad(p(-1, k, -1), p(1, k, -1), p(1, k, 1), p(-1, k, 1), k < 0 ? t * 0.5 : t * 1.23)
    }
  }
  stroke(points: V[], radius: number | number[], tone: number, n = 8) {
    let u: V = [0, 0, 1]
    for (let j = 0; j < points.length; j++) {
      const p = points[j],
        dir = unit(add(points[Math.min(points.length - 1, j + 1)], mul(points[Math.max(j - 1, 0)], -1)))
      if (Math.abs(dir[2]) > 0.98 && j === 0) u = [1, 0, 0]
      const v = unit(cross(dir, u))
      u = unit(cross(v, dir))
      const r = typeof radius === 'number' ? radius : radius[j]
      for (let i = 0; i < n; i++) {
        const a = (2 * Math.PI * i) / n,
          normal = add(mul(u, Math.cos(a)), mul(v, Math.sin(a)))
        const k = this.v(
          add(p, mul(normal, r)),
          tone * (0.77 + 0.18 * normal[2] + 0.19 * normal[1] - 0.24 * normal[0]),
          tone * 0.17,
        )
        if (j) {
          const l = i ? k - 1 : k + n - 1
          this.indices.push(l - n, l, k, k, k - n, l - n)
        }
      }
    }
  }
  ring(x: number, y: number, z: number, r: number, w: number, t: number) {
    const pts: V[] = []
    for (let i = 0; i <= 20; i++)
      pts.push([x + r * Math.cos((i * Math.PI) / 10), y + r * Math.sin((i * Math.PI) / 10), z])
    this.stroke(pts, w, t, 6)
  }
  diamond(x: number, y: number, z: number, w: number, h: number, t: number) {
    this.quad([x - w, y, z], [x, y + h, z], [x + w, y, z], [x, y - h, z], t, t * 0.67)
  }
}
export interface Part {
  mesh: Ink
  transform: Pose
}
export function part(mesh: Ink, transform = pose()): Part {
  return { mesh, transform }
}
