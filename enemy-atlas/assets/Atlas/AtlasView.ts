import {
  _decorator,
  Camera,
  Canvas,
  Color,
  Component,
  EventKeyboard,
  EventTouch,
  gfx,
  input,
  Input,
  KeyCode,
  Label,
  Layers,
  Material,
  Mesh,
  MeshRenderer,
  Node,
  profiler,
  utils,
  view,
} from 'cc'
import { Ink, Part } from './Ink'
import { Album, entries, phase, View } from './Score'
import { camera, lens, Stage } from './Stage'
const { ccclass } = _decorator

/** Cache geometry by reference. Hiding unused slots also removes previous warnings on seek. */
export class InkRenderer {
  private cache = new Map<Ink, Mesh>()
  private slots = new Map<Ink, MeshRenderer[]>()
  private material = new Material()
  constructor(private host: Node, wet=false) {
    this.material.initialize({
      effectName: 'builtin-unlit',
      defines: { USE_VERTEX_COLOR: true },
      states: {
        rasterizerState: { cullMode: gfx.CullMode.NONE },
        ...(wet ? {
          depthStencilState: { depthWrite: false },
          blendState: { targets: [{ blend: true, blendSrc: gfx.BlendFactor.SRC_ALPHA,
            blendDst: gfx.BlendFactor.ONE_MINUS_SRC_ALPHA }] },
        } : {}),
      },
    })
  }
  show(parts: Part[]) {
    const count = new Map<Ink, number>()
    parts.forEach(({ mesh, transform }) => {
      let pool = this.slots.get(mesh)
      if (!pool) {
        pool = []
        this.slots.set(mesh, pool)
      }
      const i = count.get(mesh) || 0
      count.set(mesh, i + 1)
      if (i >= pool.length) {
        const node = new Node('InkPart')
        node.parent = this.host
        const renderer = node.addComponent(MeshRenderer)
        renderer.setSharedMaterial(this.material, 0)
        pool.push(renderer)
      }
      let asset = this.cache.get(mesh)
      if (!asset) {
        asset = utils.createMesh(mesh, undefined, { calculateBounds: true })
        this.cache.set(mesh, asset)
      }
      const slot = pool[i],
        n = slot.node
      n.active = true
      if (slot.mesh !== asset) slot.mesh = asset
      n.setPosition(...transform.p)
      n.setRotation(...transform.q)
      n.setScale(...transform.s)
    })
    this.slots.forEach((pool, mesh) => {
      for (let i = count.get(mesh) || 0; i < pool.length; i++) pool[i].node.active = false
    })
  }
  dispose() {
    this.slots.forEach((pool) => pool.forEach((s) => s.node.destroy()))
    this.cache.forEach((m) => m.destroy())
    this.cache.clear()
    this.material.destroy()
  }
}

@ccclass('AtlasView')
export class AtlasView extends Component {
  private book = new Album()
  private stage = new Stage()
  private ink!: InkRenderer
  private cam!: Camera
  private controls: { label: Label; x: number; y: number; size: number }[] = []
  private hud!: Node
  private label(x: number, y: number, size: number, action?: () => void) {
    const n = new Node('Label')
    n.layer = Layers.Enum.UI_2D
    n.parent = this.hud
    const l = n.addComponent(Label)
    l.color = new Color(29, 44, 45)
    l.fontFamily = 'sans-serif'
    l.enableWrapText = false
    if (action) n.on(Node.EventType.TOUCH_END, action)
    this.controls.push({ label: l, x, y, size })
    return l
  }
  start() {
    profiler.hideStats()
    this.ink = new InkRenderer(this.node)
    const root = new Node('Review Camera')
    root.parent = this.node
    this.cam = root.addComponent(Camera)
    this.cam.projection = Camera.ProjectionType.ORTHO
    this.cam.visibility = Layers.Enum.DEFAULT
    this.cam.near = 0.1
    this.cam.far = 100
    this.cam.clearColor = new Color(239, 238, 228)
    const hud = (this.hud = new Node('Atlas Menu'))
    hud.parent = this.node
    hud.layer = Layers.Enum.UI_2D
    const ui = new Node('Labels')
    ui.parent = hud
    ui.layer = Layers.Enum.UI_2D
    const overlay = ui.addComponent(Camera)
    overlay.projection = Camera.ProjectionType.ORTHO
    overlay.priority = 10
    overlay.clearFlags = Camera.ClearFlag.DEPTH_ONLY
    overlay.visibility = Layers.Enum.UI_2D
    overlay.far = 2000
    ui.setPosition(0, 0, 1000)
    hud.addComponent(Canvas).cameraComponent = overlay
    const a = this.book
    this.label(0, 0.438, 21)
    this.label(0, 0.354, 15)
    this.label(-0.32, -0.34, 16, () => a.select((a.index + 4) % 5)).string = '‹ 上一位'
    this.label(0, -0.34, 16, () => this.mode())
    this.label(0.32, -0.34, 16, () => a.select((a.index + 1) % 5)).string = '下一位 ›'
    this.label(-0.32, -0.44, 16, () => this.toggle())
    this.label(0, -0.44, 16, () => this.flip())
    this.label(0.32, -0.44, 16, () => {
      if (a.view !== 'scale') a.yaw = (a.yaw + 45) % 360
    }).string = '转镜 45°'
    input.on(Input.EventType.KEY_DOWN, this.key, this)
    input.on(Input.EventType.TOUCH_MOVE, this.drag, this)
  }
  private drag(e: EventTouch) {
    if (this.book.view !== 'scale') this.book.yaw += e.getUIDelta().x * 0.32
  }
  private mode() {
    const modes: View[] = ['field', 'portrait', 'scale']
    this.book.change(modes[(modes.indexOf(this.book.view) + 1) % 3])
  }
  private toggle() {
    if (this.book.view === 'scale') this.book.change('field')
    else this.book.playing = !this.book.playing
  }
  private flip() {
    const a = this.book
    if (a.index === 2 || a.index === 4) a.requestPhase(!a.low && !a.pending)
    else a.select(a.index)
  }
  private key(e: EventKeyboard) {
    const a = this.book,
      k = e.keyCode
    if (k >= KeyCode.DIGIT_1 && k <= KeyCode.DIGIT_5) a.select(k - KeyCode.DIGIT_1)
    if (k === KeyCode.DIGIT_0) a.change('scale')
    if (k === KeyCode.SPACE) this.toggle()
    if (k === KeyCode.KEY_H) this.flip()
    if (k === KeyCode.KEY_S) a.change('scale')
    if (k === KeyCode.KEY_R) a.select(a.index, a.low)
    if (k === KeyCode.KEY_V) this.mode()
    if (k === KeyCode.ARROW_RIGHT) a.seek(Math.min(a.t + 0.05, a.clip.duration))
    if (k === KeyCode.ARROW_LEFT) a.seek(Math.max(a.t - 0.05, 0))
  }
  update(dt: number) {
    const a = this.book,
      { width: w, height: h } = view.getVisibleSize()
    if (!w || !h) return
    a.tick(dt)
    const l = lens(a, w / (h * 0.57)),
      c = camera(l)
    this.cam.node.setPosition(...c.p)
    this.cam.node.setRotation(...c.q)
    this.cam.orthoHeight = l.span / 1.14
    this.ink.show(this.stage.render(a))
    const labels = this.controls.map((k) => k.label)
    const scale = a.view === 'scale',
      boss = a.index === 2 || a.index === 4
    labels[0].string = scale
      ? '雁津关   /   同尺对照'
      : '雁津关   /   ' + entries[a.index].name + (boss ? (a.low ? ' · 半血后' : ' · 半血前') : '')
    labels[1].string = scale
      ? '弓手    盾卫    校尉    长旗    短旗    守将'
      : phase(a.clip, a.t) + '     ' + a.t.toFixed(2) + ' s'
    labels[3].string = scale ? '看预警' : a.view === 'field' ? '看近景' : '看同尺'
    labels[5].string = scale ? '返回' : a.playing ? '暂停' : '播放'
    labels[6].string = a.pending ? '取消换势' : boss ? (a.low ? '半血前' : '半血后') : '重演'
    const factor = Math.min(w / 360, h / 435)
    for (const { label, x, y, size } of this.controls) {
      const fs = Math.round(size * factor)
      label.fontSize = fs
      label.lineHeight = fs * 1.8
      label.node.setPosition(x * w, y * h, 0)
    }
  }
  onDestroy() {
    input.off(Input.EventType.KEY_DOWN, this.key, this)
    input.off(Input.EventType.TOUCH_MOVE, this.drag, this)
    this.ink?.dispose()
  }
}
