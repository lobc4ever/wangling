/** Times are seconds from the first warning. Sampling never starts a timer. */
export type Role = 'bow' | 'shield' | 'captain' | 'long' | 'short' | 'lord'
export type Motion = 'shot' | 'push' | 'volley' | 'sweep' | 'open'
export type View = 'portrait' | 'field' | 'scale'
export const roles: Role[] = ['bow', 'shield', 'captain', 'long', 'short', 'lord']
export const names = {
  bow: '弓手',
  shield: '盾卫',
  captain: '关弩校尉',
  long: '长旗',
  short: '短旗',
  lord: '雁津守将',
}
export const heights = { bow: 1.68, shield: 2.12, captain: 2.76, long: 3.09, short: 3.09, lord: 3.36 }
export const formation = [-10.45, -8.25, -5.38, -0.78, 3.19, 8.42]
export const lineWidth = 0.64
export const lane = (2.2 + lineWidth) / 2
export const shieldArc = 120
export const entries = [
  {
    name: '弓手',
    stage: '06',
    hp: '68',
    power: '10',
    feature: '弧背 · 空心弓',
    hint: '等断线连成一笔，横穿箭路，贴近弓手。',
  },
  {
    name: '盾卫',
    stage: '07',
    hp: '140',
    power: '12',
    feature: '方盾 · 重甲',
    hint: '正面 120° 减伤六成。引它举盾，锁向后绕到身侧。',
  },
  {
    name: '关弩校尉',
    stage: '10',
    hp: '620',
    power: '18 / 道',
    feature: '横肩 · 双弩',
    hint: '两道箭线之间净宽 2.2 米。看准先连成实线的一侧，第二箭后回身。',
  },
  {
    name: '双生骨将',
    stage: '15',
    hp: '440 × 2',
    power: '18',
    feature: '长旗 · 短旗',
    hint: '长旗先举刃，短旗晚 1.4 秒接招。看脚下短墨线，绕出正在合拢的齿圈。',
  },
  {
    name: '雁津守将',
    stage: '20',
    hp: '960',
    power: '24 / 18',
    feature: '双雁纹 · 展披风',
    hint: '先走出四米横扫圈。气血降至 480 后，留一次翻滚躲随后的双线。',
  },
]
export interface Cue {
  role: Role
  move: Motion
  start: number
  hit: number
  end: number
  reverse: boolean
}
export interface Beat {
  time: number
  text: string
}
export interface Page {
  cues: Cue[]
  beats: Beat[]
  duration: number
}
export function page(index: number, low = false): Page {
  const cues: Cue[] = [],
    beats: Beat[] = []
  const add = (role: Role, move: Motion, start: number, prep: number, rest: number, reverse = false) => {
    const hit = +(start + prep).toFixed(3),
      end = +(hit + rest).toFixed(3)
    cues.push({ role, move, start, hit, end, reverse })
  }
  const mark = (time: number, text: string) => beats.push({ time, text })
  const volley = (start: number, reverse: boolean) => {
    mark(start, '双线齐亮')
    mark(+(start + 1).toFixed(3), reverse ? '右线落地' : '左线落地')
    mark(+(start + 1.45).toFixed(3), reverse ? '左线落地' : '右线落地')
  }
  switch (index) {
    case 0:
      add('bow', 'shot', 0, 1.1, 1.2)
      mark(0, '张弓瞄准')
      mark(1.1, '落线')
      break
    case 1:
      add('shield', 'push', 0, 0.9, 1)
      mark(0, '举盾')
      mark(0.3, '锁向')
      mark(0.9, '前压')
      break
    case 2:
      add('captain', 'volley', 0, 1.45, 1.6, low)
      volley(0, low)
      break
    case 3:
      add('long', 'sweep', 0, 1.1, 1.5)
      add('short', 'sweep', 1.4, 1.1, 1.5)
      mark(0, '长旗起')
      mark(1.1, '长旗扫')
      mark(1.4, '短旗起')
      mark(2.5, '短旗扫')
      break
    case 4:
      if (low) {
        add('lord', 'open', 0, 1, 0)
        add('lord', 'sweep', 1, 1.2, 0)
        add('lord', 'volley', 2.2, 1.45, 1.8)
        mark(0, '展披风')
        mark(1, '举刃')
        volley(2.2, false)
        beats[2].text = '横扫接双线'
      } else {
        add('lord', 'sweep', 0, 1.2, 1.4)
        add('lord', 'volley', 2.6, 1.45, 1.4)
        mark(0, '举刃')
        mark(1.2, '横扫')
        volley(2.6, false)
      }
      break
    default:
      throw new RangeError('No such page')
  }
  const duration = cues[cues.length - 1].end
  mark(duration, '收势')
  return { cues, beats, duration }
}
export function cast(index: number): Role[] {
  return index === 3 ? ['long', 'short'] : [roles[index === 4 ? 5 : index]]
}
export const clamp = (x: number) => Math.max(0, Math.min(1, x))
export function smooth(x: number) {
  x = clamp(x)
  return x * x * (3 - 2 * x)
}
export const radius = (r: Role) => (r === 'lord' ? 4 : 3.6)
export function lanes(c: Cue) {
  const x = c.reverse ? lane : -lane
  return c.move === 'shot'
    ? [{ x: 0, at: c.hit }]
    : [
        { x, at: c.start + 1 },
        { x: -x, at: c.hit },
      ]
}
export function activeCue(p: Page, r: Role, t: number) {
  return p.cues.find((c) => c.role === r && t >= c.start && t < c.end)
}
export function phase(p: Page, t: number) {
  const c = p.cues.find((c) => t >= c.start && t < c.hit)
  const prev = p.cues.filter((c) => c.hit <= t).pop()
  const who = (k: Cue) => (k.role === 'long' || k.role === 'short' ? names[k.role] + ' · ' : '')
  if (prev && t - prev.hit < 0.16)
    return (
      who(prev) + { shot: '落线', push: '前压', volley: '次箭落地', sweep: '横扫', open: '举刃' }[prev.move]
    )
  if (!c) return prev && t < prev.end ? who(prev) + '收招' : '收势'
  const d = t - c.start
  if (c.move === 'volley' && d >= 1) return (c.reverse ? '右' : '左') + '线落地'
  return (
    who(c) +
    { shot: '瞄准', push: d < 0.3 ? '举盾' : '锁向', volley: '双线预备', sweep: '举刃', open: '披风展开' }[
      c.move
    ]
  )
}

export class Album {
  index = 3
  low = false
  view: View = 'field'
  clip = page(3)
  t = 0
  playing = true
  speed = 1
  pending = false
  yaw = 0
  zoom = 1
  select(index: number, low = false) {
    this.pending = false
    this.index = index
    this.low = low && (index === 2 || index === 4)
    this.clip = page(index, this.low)
    this.t = 0
    this.yaw = 0
    this.zoom = 1
    this.playing = true
    if (this.view === 'scale') this.view = 'field'
  }
  requestPhase(low: boolean) {
    if (this.index === 4 && !this.low && this.playing && this.view !== 'scale') {
      this.pending = low
    } else this.select(this.index, low)
  }
  change(view: View) {
    this.view = view
    this.yaw = 0
    this.zoom = 1
  }
  seek(time: number) {
    this.playing = false
    this.t = clamp(time / this.clip.duration) * this.clip.duration
  }
  tick(dt: number) {
    if (!this.playing || this.view === 'scale') return
    let next = this.t + dt * this.speed
    if (this.pending) {
      const end = this.clip.cues.find((c) => this.t < c.end)?.end ?? this.clip.duration
      if (next >= end) {
        this.select(4, true)
        next -= end
      }
    }
    const reset = this.index === 4 && this.low ? 1 : 0
    const d = this.clip.duration
    this.t = next < d ? next : reset + ((next - d) % (d - reset))
  }
}
