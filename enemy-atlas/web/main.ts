import { Album, View, entries, roles, cast, heights, phase, names, formation } from '../assets/Atlas/Score'
import { Stage, lens, project } from '../assets/Atlas/Stage'
import { painter } from './Painter'
import { landscape } from './Landscape'

const one = (s: string) => document.querySelector<HTMLElement>(s)!
const all = (s: string) => Array.from(document.querySelectorAll<HTMLElement>(s))
const txt = (s: string, t: string) => {
  if (one(s).textContent !== t) one(s).textContent = t
}
const press = (b: HTMLElement, on: boolean) => b.setAttribute('aria-pressed', '' + on)
const nav = (s: string, i: number) => all(s).forEach((button, j) => press(button, j === i))
const a = new Album(),
  stage = new Stage()
const canvas = one('#scene') as HTMLCanvasElement,
  bg = one('#land') as HTMLCanvasElement
const slider = one('input') as HTMLInputElement
const views: View[] = ['portrait', 'field', 'scale']
const draw = (() => {
  try {
    return painter(canvas)
  } catch (e) {
    one('#art').textContent = String(e)
    throw e
  }
})()
function button(s: string, label: string, click: () => void) {
  const b = document.createElement('button')
  b.innerHTML = label
  b.onclick = click
  one(s).appendChild(b)
}
function select(i: number, low = false) {
  a.select(i, low)
  info()
}
function view(v: View) {
  a.change(v)
  info()
}
function info() {
  const i = a.index,
    entry = entries[i],
    scale = a.view === 'scale'
  nav('nav button', scale ? -1 : i)
  nav('.views button', views.indexOf(a.view))
  nav('.modes button', a.low ? 1 : 0)
  one('.modes').hidden = scale || !(i === 2 || i === 4)
  one('#camera').hidden = scale
  one('footer').hidden = scale
  one('h2').hidden = scale
  txt('h1', scale ? '同尺对照' : entry.name)
  txt('.eyebrow', scale ? '正交视图　/　六人列阵' : '初见　/　第 ' + entry.stage + ' 关')
  txt('#trait', scale ? '同一地平 · 每格一米' : entry.feature)
  txt('#hint', scale ? '从足底量至头饰顶。背旗、手持物和披风不计入身高。点选上方敌将可看预警。' : entry.hint)
  txt('#tip', scale ? '正交镜头 · 单位为米' : '拖动转镜 · 滚轮缩放')
  one('.stats').innerHTML = (
    scale
      ? [
          ['行者', '1.36'],
          ['骨卒', '1.49'],
          ['枪卫', '2.19'],
          ['骨将', '3.09'],
        ]
      : [
          ['气血', entry.hp],
          ['伤害', entry.power],
          ['身高', heights[cast(i)[0]].toFixed(2) + ' m'],
        ]
  )
    .map(([k, v]) => '<div><span>' + k + '</span><strong>' + v + '</strong></div>')
    .join('')
  one('#beats').replaceChildren()
  slider.max = String(a.clip.duration)
  if (!scale)
    for (const beat of a.clip.beats) {
      button('#beats', '<em>' + beat.time.toFixed(2) + '</em>' + beat.text, () => a.seek(beat.time))
    }
  one('#captions').innerHTML = scale
    ? roles.map((r) => '<span>' + names[r] + '<br><small>' + heights[r].toFixed(2) + '</small></span>').join('')
    : ''
}
function playback() {
  if (a.view === 'scale') {
    view('field')
    return
  }
  if (a.t >= a.clip.duration) a.t = 0
  a.playing = !a.playing
}
function zoom(k: number) {
  a.zoom = Math.min(2.2, Math.max(0.62, a.zoom * k))
}
entries.forEach((e, i) => button('nav', e.name, () => select(i)))
all('.views button').forEach((b, i) => (b.onclick = () => view(views[i])))
all('.modes button').forEach(
  (b, i) =>
    (b.onclick = () => {
      a.requestPhase(!!i)
      info()
    }),
)
all('#camera button').forEach(
  (b, i) =>
    (b.onclick = [
      () => zoom(0.85),
      () => {
        a.yaw = 0
        a.zoom = 1
      },
      () => zoom(1 / 0.85),
      () => (a.yaw = (a.yaw + 45) % 360),
    ][i]),
)
for (const [id, cls] of [
  ['tone', 'dark'],
  ['gray', 'gray'],
]) {
  const b = one('#' + id)
  press(b, false)
  b.onclick = () => press(b, document.body.classList.toggle(cls))
}
slider.oninput = () => a.seek(+slider.value)
one('#play').onclick = playback
one('#replay').onclick = () => select(a.index, a.low)
one('#speed').onclick = () => {
  a.speed = a.speed === 1 ? 0.5 : a.speed === 0.5 ? 0.25 : 1
  txt('#speed', a.speed + '×')
}
window.onkeydown = (e) => {
  if (e.altKey || e.metaKey || e.ctrlKey) return
  if ('12345'.includes(e.key)) select(+e.key - 1)
  if (e.key === '0') view('scale')
  if (e.key === ' ') {
    e.preventDefault()
    playback()
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    a.seek(a.t + (e.key === 'ArrowLeft' ? -0.05 : 0.05))
  }
  if (e.key.toLowerCase() === 'v') view(views[(views.indexOf(a.view) + 1) % 3])
  if (e.key.toLowerCase() === 'h') {
    a.requestPhase(!a.low && !a.pending)
    info()
  }
  if (e.key.toLowerCase() === 'r') select(a.index, a.low)
  if (e.key.toLowerCase() === 's') view('scale')
}
let x = 0
canvas.onpointerdown = (e) => {
  x = e.clientX
  canvas.setPointerCapture(e.pointerId)
}
canvas.onpointermove = (e) => {
  if (a.view === 'scale' || !canvas.hasPointerCapture(e.pointerId)) return
  a.yaw -= (e.clientX - x) * 0.42
  x = e.clientX
}
canvas.onwheel = (e) => {
  if (a.view !== 'scale') {
    e.preventDefault()
    zoom(e.deltaY > 0 ? 0.94 : 1.064)
  }
}
function resize() {
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  for (const c of [bg, canvas]) {
    c.width = Math.max(1, Math.round(c.clientWidth * ratio))
    c.height = Math.max(1, Math.round(c.clientHeight * ratio))
  }
  if (bg.clientWidth) landscape(bg)
}
const observer = new ResizeObserver(resize)
observer.observe(canvas)
observer.observe(bg)
a.change('portrait')
info()
resize()
let last = performance.now()
function tick(now: number) {
  const before = a.clip
  a.tick((now - last) * 0.001)
  last = now
  if (a.clip !== before) info()
  const l = lens(a, canvas.width / canvas.height)
  draw(stage.render(a), l)
  if (a.view === 'scale') {
    txt('#phase', '一米一格')
    all('#captions span').forEach((el, i) => {
      const [x, y] = project([formation[i], -0.18, 0], l),
        k = canvas.clientHeight / l.span
      el.style.left = canvas.clientWidth / 2 + x * k + 'px'
      el.style.top = canvas.clientHeight / 2 - y * k + 'px'
    })
  } else {
    txt('#phase', a.pending ? '收招后换势' : phase(a.clip, a.t))
    txt('#time', a.t.toFixed(2) + ' / ' + a.clip.duration.toFixed(2) + ' s')
    txt('#play', a.playing ? 'Ⅱ' : '▶')
    one('#play').title = a.playing ? '暂停' : '播放'
    slider.value = '' + a.t
    nav('#beats button', a.clip.beats.filter((b) => b.time <= a.t + 1e-7).length - 1)
  }
  requestAnimationFrame(tick)
}
document.addEventListener('visibilitychange', () => {
  last = performance.now()
})
requestAnimationFrame(tick)
