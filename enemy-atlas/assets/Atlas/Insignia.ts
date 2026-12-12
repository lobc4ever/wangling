import { Ink, V } from './Ink'
import { Role } from './Score'

export function standard(long: boolean) {
  const m = new Ink(),
    top = long ? 1.284 : 1.09,
    length = long ? 0.638 : 0.318
  m.stroke(
    [
      [0, 0.299, 0],
      [0, top, 0],
      [0, top + 0.074, 0],
    ],
    [0.013, 0.012, 0],
    50,
  )
  m.oval([0, top, 0], 0.027, 0.027, 0.027, 148)
  const at = (u: number, v: number): V => [
    -u * length,
    top - 0.035 - v * (long ? 0.236 : 0.201) + 0.035 * Math.sin(u * 6),
    0.041 * Math.sin(9 * u) + 0.008 * v,
  ]
  const shade = long ? 28 : 194
  for (let i = 0; i < 30; i++) {
    const u = i / 30,
      b = (i + 1) / 30
    const edge = (a: number) => (a > 0.76 ? 1 - (a - 0.76) * 2 : 1)
    const tone = shade * (0.84 + 0.16 * Math.cos(u * 10))
    m.quad(at(u, 0), at(b, 0), at(b, edge(b)), at(u, edge(u)), tone, tone * 0.81, 12)
    for (const j of [0.072, 0.88]) {
      const val = long ? 186 : 27
      const p = (a: number, f: number): V => {
        const v = at(a, edge(a) * f)
        v[2] += 0.003
        return v
      }
      m.quad(p(u, j), p(b, j), p(b, j + 0.04), p(u, j + 0.04), val)
    }
  }
  for (let i = 0; i < 5; i++)
    m.stroke(
      [at(0.8, i * 0.16), at(0.93, i * 0.13), at(1.09 + (i % 2) * 0.11, i * 0.22)],
      [0.023, 0.015, 0],
      shade,
    )
  m.diamond(-length * 0.31, top - 0.114, 0.071, 0.072, 0.082, long ? 217 : 28)
  m.diamond(-length * 0.31, top - 0.114, 0.073, 0.043, 0.051, shade)
  return m
}
export function mantle(role: Role, s: number) {
  const m = new Ink(),
    lord = role === 'lord',
    width = lord ? 0.479 : 0.324
  const at = (u: number, v: number): V => [
    s * (0.028 + u * width) * (0.51 + 0.74 * v),
    0.618 - v * (0.534 - 0.148 * u * u),
    -0.121 - 0.28 * v * v + 0.042 * Math.sin(17 * u + v * 1.3),
  ]
  for (let i = 0; i < 28; i++) {
    const a = i / 28,
      b = (i + 1) / 28,
      t = 27 + 19 * Math.cos(16 * a) + (i % 2) * 12
    for (let j = 0; j < 7; j++) {
      const v = j / 7,
        w = j === 6 ? 1 + 0.044 * Math.sin(i * 3) : (j + 1) / 7
      m.quad(at(a, v), at(b, v), at(b, w), at(a, w), t + (6 - j) * 2, t, 19)
      if (j === 6) m.tri(at(a, 0.88), at(b, 0.88), at(b, 1.055 + 0.083 * Math.sin(i * 4)), t)
    }
    m.quad(at(a, 0.83), at(b, 0.83), at(b, 0.85), at(a, 0.85), 120)
  }
  if (lord) {
    for (const front of [-1, 1]) {
      const p = (u: number, v: number): V => {
        const [x, y, z] = at(u, v)
        return [x, y, z + 0.064 * front]
      }
      m.tri(p(0.074, 0.64), p(0.48, 0.343), p(0.992, 0.233), 240)
      m.tri(p(0.074, 0.64), p(0.853, 0.427), p(0.414, 0.449), 188)
      m.tri(p(0.074, 0.64), p(0.632, 0.54), p(0.282, 0.48), 218)
    }
  }
  return m
}
export function equipment(role: Role) {
  const m = new Ink()
  if (role === 'shield') {
    m.box([0, 0, 0], 0.258, 0.324, 0.037, 21)
    m.box([0, 0, 0.035], 0.238, 0.303, 0.009, 153)
    m.box([0, 0, 0.043], 0.226, 0.289, 0.01, 47)
    for (let i = -3; i <= 3; i++) {
      m.box([0.061 * i, 0, 0.053], 0.027, 0.282, 0.004, 49 + 15 * (i % 2))
      for (const j of [-1, 1]) m.oval([i * 0.061, j * 0.258, 0.059], 0.01, 0.01, 0.009, 186, 8)
    }
    m.diamond(0, 0, 0.069, 0.218, 0.247, 189)
    m.diamond(0, 0, 0.071, 0.195, 0.221, 19)
    m.ring(0, 0, 0.084, 0.103, 0.013, 152)
    m.oval([0, 0, 0.089], 0.08, 0.08, 0.037, 128)
    for (const s of [-1, 1])
      m.stroke(
        [
          [0, -0.08, 0.143],
          [s * 0.066, 0.021, 0.144],
          [s * 0.108, 0.04, 0.146],
        ],
        [0.002, 0.016, 0],
        34,
      )
  } else if (role === 'bow') {
    for (const s of [-1, 1]) {
      const path: V[] = [
        [0, 0, 0],
        [-0.042, s * 0.133, 0.015],
        [-0.119, s * 0.244, 0],
        [-0.232, s * 0.337, -0.02],
        [-0.253, s * 0.406, -0.049],
      ]
      m.stroke(path, [0.023, 0.027, 0.022, 0.013, 0], 32, 12)
      m.stroke(
        path.map(([x, y, z]) => [x + 0.013, y, z + 0.01]),
        [0.009, 0.009, 0.007, 0.005, 0],
        158,
      )
      m.oval(path[3], 0.019, 0.019, 0.02, 129)
    }
  } else if (role === 'captain') {
    m.box([0, 0, 0.031], 0.033, 0.03, 0.244, 36)
    m.box([0, 0.018, 0.217], 0.045, 0.039, 0.082, 90)
    for (const s of [-1, 1]) {
      m.stroke(
        [
          [0, 0, 0.175],
          [s * 0.092, 0.028, 0.157],
          [s * 0.19, 0.05, 0.071],
          [s * 0.23, 0.073, 0.084],
        ],
        [0.033, 0.025, 0.014, 0],
        46,
      )
      m.stroke(
        [
          [0, 0.02, -0.06],
          [s * 0.194, 0.052, 0.072],
        ],
        0.004,
        167,
      )
    }
    m.diamond(0, 0.016, 0.301, 0.039, 0.043, 24)
  } else {
    m.stroke(
      [
        [0, -0.284, 0],
        [0, 0.238, 0],
      ],
      0.017,
      35,
      12,
    )
    for (let i = 0; i < 4; i++)
      m.stroke(
        [
          [0, 0.074 + i * 0.04, 0],
          [0, 0.087 + i * 0.04, 0],
        ],
        0.02,
        143,
      )
    m.stroke(
      [
        [-0.114, 0.206, 0],
        [0.083, 0.206, 0],
      ],
      0.019,
      148,
    )
    const edge: V[] = [
      [-0.106, 0.212, 0],
      [-0.178, 0.34, 0],
      [-0.196, 0.487, 0],
      [-0.147, 0.631, 0],
      [-0.031, 0.781, 0],
    ]
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const p = (j: number, k: number): V => {
          const [x, y] = edge[j]
          return [x + k * [0.173, 0.173, 0.132, 0.074, 0][j], y, s * (0.002 + 0.018 * Math.sin(Math.PI * k))]
        }
        m.quad(p(i, 0), p(i + 1, 0), p(i + 1, 0.254), p(i, 0.254), 247, 171, 17)
        m.quad(p(i, 0.254), p(i + 1, 0.254), p(i + 1, 1), p(i, 1), 88 + i * 21, 52 + i * 24, 47)
      }
    }
    m.stroke(edge, 0.004, 19)
    for (let i = 0; i < 3; i++) m.ring(0.037 - i * 0.032, 0.251 + i * 0.067, 0, 0.033, 0.006, 132)
  }
  return m
}
