import { Ink, V, Pose, Part, I, joint, pose, turn, between, part, add, mul } from './Ink'
import { Role, heights, Cue, smooth } from './Score'
import { boot, coat, fist, helm, sleeve } from './Carving'
import { equipment, mantle, standard } from './Insignia'

export interface Stance {
  t: number
  cue?: Cue
  open?: number
  idle?: boolean
  x?: number
  z?: number
  yaw?: number
  translate?: boolean
}
function pivot(parent: Pose, origin: V, x: number, y: number, z: number) {
  return joint(joint(parent, origin, turn(x, y, z)), mul(origin, -1))
}
/** Build once per role. The root scale is metres, Y up, +Z forward. */
export function carve(role: Role) {
  const bow = role === 'bow',
    shield = role === 'shield',
    twin = role === 'long' || role === 'short'
  const lord = role === 'lord',
    captain = role === 'captain'
  const head = helm(role),
    body = coat(role),
    leg = boot(bow),
    arm = sleeve(bow),
    hand = fist(bow)
  const prop = equipment(role),
    flag = twin ? standard(role === 'long') : null
  const wings = bow ? [] : [mantle(role, -1), mantle(role, 1)]
  const thread = new Ink()
  thread.loft(
    [
      [0, 0.003, 0.003],
      [1, 0.003, 0.003],
    ],
    40,
    5,
  )
  function sample({ t, cue, open = 0, idle = false, x = 0, z = 0, yaw = 0, translate = true }: Stance) {
    const out: Part[] = []
    const emit = (m: Ink, a: Pose) => out.push(part(m, a))
    const move = cue?.move,
      local = cue ? t - cue.start : 0,
      since = cue ? t - cue.hit : 0
    const prep = cue ? smooth(local / (cue.hit - cue.start)) : 0
    const recovery = cue ? smooth(since / Math.max(0.001, cue.end - cue.hit)) : 0
    const recoil = (d: number) => smooth(d / 0.06) * (1 - smooth((d - 0.06) / 0.34))
    const left = move === 'volley' ? recoil(local - (cue?.reverse ? 1.45 : 1)) : 0
    const right = move === 'volley' ? recoil(local - (cue?.reverse ? 1 : 1.45)) : 0
    const release = cue ? smooth((since + 0.142) / 0.142) : 0
    const handoff = lord && move === 'volley' && open > 0 ? 1 - smooth(local / 0.42) : 0
    const wind = move === 'open' || move === 'volley' ? 0 : prep * (1 - release)
    const strike = move === 'open' ? 0 : handoff + release * (1 - recovery)
    const lift = move === 'volley' ? smooth(local / 0.77) * (1 - recovery) : 0
    const sweep = move === 'sweep' || handoff > 0,
      push = move === 'push'
    const step = push ? 1.06 * strike : 0
    const breath = idle ? 0 : Math.sin((t * Math.PI * 2) / 2.8 + (role === 'short' ? Math.PI : 0))
    const sway = idle ? 0 : Math.sin((t * Math.PI * 2) / 1.4)
    const pace = twin && !idle ? 0.08 * breath : 0
    const scale = heights[role]
    const root = pose([x + pace, 0, z + (translate ? step : 0)], turn(0, yaw), scale)
    const lean =
      (bow ? 7 : 0) +
      breath * 0.6 +
      (sweep ? -14 * wind + 28 * strike : push ? 6 * wind + 21 * strike : -6 * lift + 5 * strike)
    const twist = sweep ? -49 * wind + 74 * strike : bow ? 24 * wind : 11 * (left - right)
    const dip = idle ? 0 : 0.006 * breath - 0.033 * strike - 0.018 * wind
    const torso = pivot(joint(root, [0, dip, 0]), [0, 0.35, 0], lean, twist, sweep ? wind * 6 : 0)
    emit(body, torso)
    emit(head, pivot(torso, [0, 0.639, 0], -lean * 0.55, -twist * 0.57, 0))
    if (flag) {
      const side = role === 'long' ? -1 : 1
      emit(
        flag,
        joint(root, [side * 0.103, 0, -0.153], turn(3 + 2 * sway, side === 1 ? 176 : 0, 16 + 2 * breath)),
      )
    }
    for (const s of [-1, 1]) {
      const foot: V = [
        s * (bow ? 0.104 : 0.123),
        (bow ? 0.027 : 0.066) * Math.sin((8 * Math.PI) / 180) + Math.max(0, s * pace * 0.26),
        s * 0.052 + s * strike * 0.036,
      ]
      emit(leg, joint(root, foot, turn(0, s * 14, s * 8)))
      if (!bow) {
        const cape = pivot(
          torso,
          [0, 0.604, -0.108],
          7 + 16 * wind + 8 * strike + 4 * sway,
          -s * (6 + 8 * breath),
          s * (lord ? open * 40 : 5),
        )
        emit(wings[s === -1 ? 0 : 1], cape)
      }
      const shoulder: V = [s * (bow ? 0.112 : 0.21), 0.547, 0]
      let grip: V = [s * 0.266, 0.359, 0.163]
      let angle = turn()
      const carries = bow || shield ? s === 1 : captain || s === -1
      if (bow) {
        grip =
          s === 1
            ? [0.325 + 0.111 * wind, 0.522 + 0.1 * wind, 0.21 + 0.067 * wind]
            : [-0.042 - 0.09 * wind, 0.49 + 0.103 * wind, 0.171]
        angle = turn(1, -14 - 14 * wind, 9 - 9 * wind)
      } else if (shield && carries) {
        grip = [0.144 - 0.11 * (wind + strike), 0.326 + 0.121 * wind + 0.044 * strike, 0.224 + 0.121 * strike]
        angle = turn(-7 * wind, -13 + 13 * (wind + strike), 0)
      } else if (captain) {
        const kick = s < 0 ? left : right
        grip = [
          s * (0.241 + 0.147 * lift),
          0.358 + 0.13 * lift + 0.031 * kick,
          0.156 + 0.135 * lift - 0.093 * kick,
        ]
        angle = turn(22 * (1 - lift) - 15 * kick, s * (8 - 8 * lift), 0)
      } else if (s === -1) {
        grip = [-0.296 - 0.095 * wind, 0.356 + 0.34 * wind - 0.036 * strike, 0.157 + 0.16 * strike]
        angle = turn(12 + 34 * strike + 19 * wind, 0, 13 + 26 * wind + 49 * strike)
      } else if (lord) {
        grip = [0.277 + 0.13 * lift, 0.361 + 0.237 * lift, 0.152 + 0.131 * lift]
      }
      const elbow: V = [s * (bow ? 0.19 : 0.301), 0.419 + 0.105 * wind + 0.087 * lift, -0.016 + 0.107 * strike]
      const a = joint(torso, shoulder),
        b = joint(torso, elbow),
        g = joint(torso, grip, angle)
      emit(arm, between(a.p, b.p, scale))
      emit(arm, between(b.p, g.p, scale))
      emit(hand, g)
      if (carries) {
        emit(prop, g)
        if (bow) {
          const draw = joint(torso, [-0.042 - 0.09 * wind, 0.49 + 0.103 * wind, 0.171])
          for (const k of [-1, 1]) {
            emit(thread, between(joint(g, [-0.232, k * 0.337, -0.02]).p, draw.p, scale))
          }
        }
      }
    }
    return out
  }
  return { role, sample }
}
