import {
  _decorator, Camera, Canvas, Color, Component, EventKeyboard, EventTouch, Game, game,
  Graphics, input, Input, instantiate, KeyCode, Label, Layers, Node, Rect, screen, sys, UITransform, Vec3, view,
  Texture2D, Sprite, SpriteFrame, gfx, Material, Mesh, MeshRenderer, utils,
} from 'cc';
import { Book } from '../game/book.ts';
import { Journey } from '../game/journey.ts';
import { environment, localHost, wechatHost } from '../game/platform.ts';
import { BOARD } from '../game/standings.ts';
import type { CourtyardRun } from '../game/controls.ts';
import { ELEVATION, HEIGHT, METRE, portrait, safePortrait, WIDTH } from '../game/field.ts';
import type { Point } from '../game/field.ts';
import type { Painting } from '../game/overlay.ts';
import { modelWash, presentation, Wayfarer } from '../game/wayfarer.ts';
import { trailingInk } from '../game/brush.ts';
import { Wake,stamps } from '../game/wake.ts';
import { InkParticles } from '../game/ink-particles.ts';
import { groundArt, sheet } from '../game/terrain.ts';
import { landscape } from '../game/scenery.ts';
import { atlasMotion, castOnScreen } from '../game/pose.ts';
import type { Pose } from '../game/pose.ts';
import { isAtlasEnemy } from '../game/waves.ts';
import type { ClassicEnemy, EnemyKind } from '../game/waves.ts';
import { carve } from '../enemy-atlas/assets/Atlas/Actor.ts';
import { InkRenderer } from '../enemy-atlas/assets/Atlas/AtlasView.ts';

const { ccclass } = _decorator;
const COLOR_CACHE = new Map<string, Color>();
const toDegrees = 180 / Math.PI;
function color(hex: string) {
  let converted = COLOR_CACHE.get(hex);
  if (!converted) {
    converted = new Color();
    Color.fromHEX(converted, hex);
    COLOR_CACHE.set(hex, converted);
  }
  return converted;
}

class GraphicsPainting implements Painting {
  private labels: Label[] = [];
  private index = 0;
  private graphics: Graphics;

  constructor(private readonly root: Node) {
    const drawing = new Node('墨线');
    drawing.layer = root.layer;
    root.addChild(drawing);
    this.graphics = drawing.addComponent(Graphics);
  }

  begin() {
    this.index = 0;
    this.graphics.clear();
  }

  end() {
    for (let i = this.index; i < this.labels.length; i++) this.labels[i].node.active = false;
  }

  rect(box: Parameters<Painting['rect']>[0], fill: string, radius = 0) {
    this.graphics.fillColor = color(fill);
    const x = box.x - WIDTH / 2;
    const y = HEIGHT / 2 - box.y - box.h;
    if (radius) this.graphics.roundRect(x, y, box.w, box.h, radius);
    else this.graphics.rect(x, y, box.w, box.h);
    this.graphics.fill();
  }

  path(points: Parameters<Painting['path']>[0], stroke: string, width: number, close = false) {
    if (points.length === 0) return;
    this.graphics.strokeColor = color(stroke);
    this.graphics.lineWidth = width;
    this.graphics.moveTo(points[0].x - WIDTH / 2, HEIGHT / 2 - points[0].y);
    for (let i = 1; i < points.length; i++) {
      this.graphics.lineTo(points[i].x - WIDTH / 2, HEIGHT / 2 - points[i].y);
    }
    if (close) this.graphics.close();
    this.graphics.stroke();
  }

  polygon(points: Parameters<Painting['path']>[0], fill: string) {
    const g = this.graphics;
    g.fillColor = color(fill);
    g.moveTo(points[0].x - WIDTH / 2, HEIGHT / 2 - points[0].y);
    for (let i = 1; i < points.length; i++) g.lineTo(points[i].x - WIDTH / 2, HEIGHT / 2 - points[i].y);
    g.close();
    g.fill();
  }

  text(value: string, x: number, y: number, size: number, ink: string, align = 'left') {
    let label = this.labels[this.index++];
    if (!label) {
      const field = new Node('文字');
      field.layer = Layers.Enum.UI_2D;
      this.root.addChild(field);
      label = field.addComponent(Label);
      label.useSystemFont = true;
      label.fontFamily = 'sans-serif';
      label.cacheMode = Label.CacheMode.CHAR;
      this.labels.push(label);
    }
    label.string = value;
    label.color = color(ink);
    label.fontSize = size;
    label.lineHeight = size + 2;
    label.node.getComponent(UITransform)!.setAnchorPoint(align === 'center' ? 0.5 : align === 'right' ? 1 : 0, 0.5);
    label.node.setPosition(x - WIDTH / 2, HEIGHT / 2 - y);
    label.node.active = true;
  }
}

// Dedicated passes ensure that even tall foreground branches never occlude a live actor.
const WASH = 1 << 12;
function rig(node: Node, size = 1) {
  const bone = (key: string) => node.getChildByName(key);
  const arm = bone('RightArm');
  const carried = bone('Rust') ?? bone('Standard') ?? bone('MoonEdge');
  if (arm && carried) {
    const offset = Vec3.subtract(new Vec3(), carried.position, arm.position);
    carried.setParent(arm);
    carried.setPosition(offset);
  }
  return { node, arm, right: bone('RightLeg'), left: bone('LeftLeg'), off: bone('LeftArm'),
    cloth: bone('Cape'), size: node.scale.x * size };
}

function pose(parts: ReturnType<typeof rig>, pos: Point, facing: Point, m: Pose) {
  const { node, size } = parts;
  const scale = size * m.scale;
  node.setScale(scale, scale, scale);
  node.setPosition(pos.x, m.lift, pos.z);
  node.setRotationFromEuler(m.tilt * toDegrees, (Math.atan2(facing.x, facing.z) + m.twist) * toDegrees, m.lean * toDegrees);
  parts.right?.setRotationFromEuler(-m.leg * toDegrees, -m.twist * 27, 0);
  parts.left?.setRotationFromEuler(m.leg * toDegrees, -m.twist * 27, 0);
  parts.arm?.setRotationFromEuler(m.arm * toDegrees, m.yaw * toDegrees, -m.lean * toDegrees);
  parts.off?.setRotationFromEuler(m.left * toDegrees, -m.yaw * 24, m.lean * 32);
  parts.cloth?.setRotationFromEuler(-m.cloth * 18, (m.cloth - m.twist * 0.48) * toDegrees, m.lean * 25);
}

@ccclass('CourtyardEntry')
export class CourtyardEntry extends Component {
  private api = environment();
  private host = this.api ? wechatHost(this.api) : localHost(() => sys.localStorage);
  readonly journey = new Journey(this.host, {
    onResult: result => this.node.emit('courtyard-result', result),
    onDraft: offer => this.node.emit('volume-draft', offer),
    onFinish: result => this.node.emit('volume-result', result),
  });
  private book = new Book(this.journey);
  get run() { return this.journey.run; }
  private board?: Sprite;
  private texture?: Texture2D;
  private boardFrame?: SpriteFrame;
  private refresh = 0;
  private network = (event: { isConnected: boolean }) => { if (event.isConnected) this.journey.online(); };
  private hero = new Wayfarer();
  private wake=new Wake();
  private band?:Mesh;
  private stroke!:MeshRenderer;
  private shade=new Material();
  private ribbon() {
    const w=this.wake;
    w.update(this.run);
    this.stroke.node.active=w.indices.length>0;
    if(!this.stroke.node.active)return;
    const geometry={positions:w.positions,colors:w.colors,indices16:w.indices,minPos:w.minPos,maxPos:w.maxPos};
    if(!this.band){
      this.band=utils.MeshUtils.createDynamicMesh(0,geometry,undefined,{
        maxSubMeshes:1,maxSubMeshVertices:w.positions.length/3,maxSubMeshIndices:w.indices16.length
      });
      this.stroke.mesh=this.band;
    }
    this.band.updateSubMesh(0,geometry);
    this.stroke.onGeometryChanged();
  }
  private particles = new InkParticles();
  private figure!: InkRenderer;
  private bloom!: InkRenderer;
  private washCamera!: Camera;
  private washNode!: Node;
  private wash!: GraphicsPainting;
  private terrain!: Node;
  private paper?: Texture2D;
  private groundFrame?: SpriteFrame;
  private model = '';
  private templates!: Record<ClassicEnemy, Node>;
  private actors!: Node;
  private hudNode!: Node;
  private displayNode!: Node;
  private barsNode!: Node;
  private battleCamera!: Camera;
  private displayCamera!: Camera;
  private paint!: GraphicsPainting;
  private units = new Map<number, CreatorUnit>();
  private pool = new Map<EnemyKind, CreatorUnit[]>();
  private previous: CourtyardRun['battle'] | null = null;
  private previousWidth = 0;
  private previousHeight = 0;
  private viewport = portrait(WIDTH, HEIGHT);
  private aim = new Vec3();

  onLoad() {
    const scene = this.node.scene!;
    const soldier = scene.getChildByName('Skull');
    const spear = scene.getChildByName('Sentinel');
    const general = scene.getChildByName('Marshal');
    const camera = this.getComponent(Camera);
    if (!soldier || !spear || !general || !camera) throw new Error('请重新组装首卷工程。');
    const player = new Node('行者');
    scene.addChild(player);
    const streak=new Node('行墨');
    player.addChild(streak);
    this.stroke=streak.addComponent(MeshRenderer);
    this.shade.initialize({effectName:'builtin-unlit',defines:{USE_VERTEX_COLOR:true},
      states:{rasterizerState:{cullMode:gfx.CullMode.NONE},depthStencilState:{depthWrite:false},
        blendState:{targets:[{blend:true,blendSrc:gfx.BlendFactor.SRC_ALPHA,blendDst:gfx.BlendFactor.ONE_MINUS_SRC_ALPHA}]}}});
    this.stroke.setSharedMaterial(this.shade,0);
    this.figure = new InkRenderer(player);
    this.bloom = new InkRenderer(player,true);
    this.templates = { soldier, spear, general };
    this.battleCamera = camera;
    camera.projection = Camera.ProjectionType.ORTHO;
    camera.orthoHeight = HEIGHT / (2 * METRE);
    camera.visibility &= ~(Layers.Enum.UI_2D | WASH);
    const washLens = new Node('设色');
    scene.addChild(washLens);
    this.washCamera = washLens.addComponent(Camera);
    this.washCamera.projection = Camera.ProjectionType.ORTHO;
    this.washCamera.orthoHeight = HEIGHT/2;
    this.washCamera.visibility = WASH;
    this.washCamera.priority = -2;
    this.washCamera.clearColor = color(sheet.mist);
    this.washCamera.clearFlags = Camera.ClearFlag.SOLID_COLOR;
    camera.priority = 0;
    camera.clearFlags = Camera.ClearFlag.DEPTH_ONLY;
    this.washCamera.node.setPosition(0, 0, 12);
    this.washNode = new Node('景深');
    this.washNode.layer = WASH;
    this.washNode.addComponent(UITransform).setContentSize(WIDTH, HEIGHT);
    const washCanvas = this.washNode.addComponent(Canvas);
    washCanvas.alignCanvasWithScreen = false;
    washCanvas.cameraComponent = this.washCamera;
    scene.addChild(this.washNode);
    this.washNode.setPosition(0, 0, 0);
    const slope = new Node('地平面');
    slope.layer = WASH;
    slope.parent = this.washNode;
    slope.setScale(1, Math.sin(ELEVATION), 1);
    this.terrain = new Node('地貌');
    this.terrain.layer = WASH;
    this.terrain.parent = slope;
    this.wash = new GraphicsPainting(this.washNode);
    for (const child of scene.children) {
      if (/^(?:Skull|Sentinel|Marshal)(?:_\d+)?$/.test(child.name)) child.active = false;
    }
    this.actors = new Node('骨卒队列');
    scene.addChild(this.actors);

    this.barsNode = new Node('竖屏留边');
    scene.addChild(this.barsNode);
    const bars = this.barsNode.addComponent(Camera);
    bars.visibility = 0;
    bars.priority = -10;
    bars.clearFlags = Camera.ClearFlag.SOLID_COLOR;
    bars.clearColor = color('#19201f');

    this.displayNode = new Node('战况镜头');
    scene.addChild(this.displayNode);
    this.displayNode.setPosition(0, 0, 12);
    this.displayCamera = this.displayNode.addComponent(Camera);
    this.displayCamera.projection = Camera.ProjectionType.ORTHO;
    this.displayCamera.orthoHeight = HEIGHT / 2;
    this.displayCamera.clearFlags = Camera.ClearFlag.DEPTH_ONLY;
    this.displayCamera.priority = 10;
    this.displayCamera.visibility = Layers.Enum.UI_2D;
    this.displayCamera.far = 50;

    this.hudNode = new Node('战况');
    this.hudNode.layer = Layers.Enum.UI_2D;
    this.hudNode.addComponent(UITransform).setContentSize(WIDTH, HEIGHT);
    const canvas = this.hudNode.addComponent(Canvas);
    canvas.alignCanvasWithScreen = false;
    canvas.cameraComponent = this.displayCamera;
    scene.addChild(this.hudNode);
    this.hudNode.setPosition(0, 0, 0);
    this.paint = new GraphicsPainting(this.hudNode);
    this.resize();
  }

  onEnable() {
    input.on(Input.EventType.TOUCH_START, this.touchStart, this);
    input.on(Input.EventType.TOUCH_MOVE, this.touchMove, this);
    input.on(Input.EventType.TOUCH_END, this.touchEnd, this);
    input.on(Input.EventType.TOUCH_CANCEL, this.touchCancel, this);
    input.on(Input.EventType.KEY_DOWN, this.keyDown, this);
    game.on(Game.EVENT_HIDE, this.hide, this);
    game.on(Game.EVENT_SHOW, this.show, this);
    this.api?.onNetworkStatusChange?.(this.network);
    this.show();
  }

  onDisable() {
    input.off(Input.EventType.TOUCH_START, this.touchStart, this);
    input.off(Input.EventType.TOUCH_MOVE, this.touchMove, this);
    input.off(Input.EventType.TOUCH_END, this.touchEnd, this);
    input.off(Input.EventType.TOUCH_CANCEL, this.touchCancel, this);
    input.off(Input.EventType.KEY_DOWN, this.keyDown, this);
    game.off(Game.EVENT_HIDE, this.hide, this);
    game.off(Game.EVENT_SHOW, this.show, this);
    this.api?.offNetworkStatusChange?.(this.network);
    this.hide();
  }

  onDestroy() {
    for (const unit of this.units.values()) unit.ink?.dispose();
    for (const units of this.pool.values()) for (const unit of units) unit.ink?.dispose();
    this.paper?.destroy();
    this.groundFrame?.destroy();
    this.stroke?.node.destroy();this.band?.destroy();this.shade.destroy();
    this.figure?.dispose();
    this.bloom?.dispose();
    this.journey.dispose();
    this.boardFrame?.destroy();
    this.texture?.destroy();
    for (const node of [this.hudNode, this.actors, this.displayNode, this.barsNode, this.washCamera?.node, this.washNode]) {
      if (node?.isValid) node.destroy();
    }
  }

  update(dt: number) {
    this.resize();
    this.journey.update(dt * 1000);
    this.render();
    this.drawBoard(dt);
  }

  private hide() { this.book.background(); }
  private show() { this.previousWidth = 0; this.journey.foreground(); }

  private drawBoard(dt: number) {
    const canvas = 'canvas' in this.host ? this.host.canvas as HTMLCanvasElement : undefined;
    if (!canvas || !this.journey.shared) {
      if (this.board) this.board.node.active = false;
      this.refresh = 0;
      return;
    }
    this.refresh -= dt;
    if (this.refresh > 0) return;
    this.refresh = 0.1;
    try {
      if (!this.board) {
        const node = new Node('总榜');
        node.layer = Layers.Enum.UI_2D;
        this.hudNode.addChild(node);
        const { x, y, w, h } = BOARD;
        node.setPosition(x + w / 2 - WIDTH / 2, HEIGHT / 2 - y - h / 2);
        this.texture = new Texture2D();
        this.texture.reset({ width: canvas.width, height: canvas.height });
        this.boardFrame = new SpriteFrame();
        this.boardFrame.texture = this.texture;
        this.board = node.addComponent(Sprite);
        this.board.sizeMode = Sprite.SizeMode.CUSTOM;
        this.board.spriteFrame = this.boardFrame;
        node.getComponent(UITransform)!.setContentSize(w, h);
      }
      this.board.node.active = true;
      this.texture!.uploadData(canvas);
    } catch {
      this.journey.shared = false;
      this.journey.access = 'offline';
    }
  }

  private resize() {
    const { width, height } = screen.windowSize;
    if (width <= 0 || height <= 0 || (width === this.previousWidth && height === this.previousHeight)) return;
    this.previousWidth = width;
    this.previousHeight = height;
    const safe = sys.getSafeAreaRect(false);
    const visible = view.getViewportRect();
    const leftInset = Math.max(0, Math.round(safe.x * view.getScaleX() + visible.x));
    const bottomInset = Math.max(0, Math.round(safe.y * view.getScaleY() + visible.y));
    const safeWidth = Math.min(width - leftInset, Math.round(safe.width * view.getScaleX()));
    const safeHeight = Math.min(height - bottomInset, Math.round(safe.height * view.getScaleY()));
    const hasSafeArea = safeWidth > 0 && safeHeight > 0;
    this.viewport = hasSafeArea ? portrait(safeWidth, safeHeight) : portrait(width, height);
    if (hasSafeArea) {
      this.viewport.left += leftInset;
      this.viewport.top += height - bottomInset - safeHeight;
    }
    try {
      const info = this.api?.getWindowInfo?.();
      if (info) this.viewport = safePortrait(width, height, info, this.api?.getMenuButtonBoundingClientRect?.().bottom);
    } catch { /* Older runtimes use Creator's safe area. */ }
    const { left, top, scale } = this.viewport;
    const rect = new Rect(left / width, (height - top - HEIGHT * scale) / height, WIDTH * scale / width, HEIGHT * scale / height);
    this.battleCamera.rect = rect;
    this.displayCamera.rect = rect.clone();
    this.washCamera.rect = rect.clone();
  }

  private coordinates(event: EventTouch) {
    const location = event.getLocation();
    const { scale, left, top } = this.viewport;
    return { x: (location.x - left) / scale, y: (this.previousHeight - location.y - top) / scale };
  }

  private touchStart(event: EventTouch) { this.book.press(event.getID() ?? 0, this.coordinates(event)); }
  private touchMove(event: EventTouch) { this.book.drag(event.getID() ?? 0, this.coordinates(event)); }
  private touchEnd(event: EventTouch) { this.book.release(event.getID() ?? 0, this.coordinates(event)); }
  private touchCancel(event: EventTouch) { this.book.cancel(event.getID() ?? 0); }

  private keyDown(event: EventKeyboard) {
    switch (event.keyCode) {
      case KeyCode.ENTER: this.book.key('primary'); break;
      case KeyCode.DIGIT_1: this.book.key('pick1'); break;
      case KeyCode.DIGIT_2: this.book.key('pick2'); break;
      case KeyCode.DIGIT_3: this.book.key('pick3'); break;
      case KeyCode.KEY_R: this.book.key('turn'); break;
      case KeyCode.KEY_E: this.book.key('execute'); break;
      case KeyCode.KEY_Q: this.book.key('shock'); break;
      case KeyCode.KEY_V: this.book.key('video'); break;
      case KeyCode.KEY_H: this.book.key('hall'); break;
      case KeyCode.KEY_B: this.book.key('rank'); break;
      case KeyCode.KEY_F: this.book.key('settle'); break;
      case KeyCode.KEY_S: this.book.key('share'); break;
      case KeyCode.KEY_O: this.book.key('settings'); break;
      case KeyCode.KEY_N: this.book.key('new'); break;
      case KeyCode.KEY_P:
      case KeyCode.ESCAPE:
        this.book.key('back');
        break;
    }
  }

  private drawTerrain() {
    const { battle: {stage}, camera } = this.run;
    if (stage.model !== this.model) {
      this.model = stage.model;
      try {
        const canvas = document.createElement('canvas');
        groundArt(canvas,stage);
        if (!this.paper) {
          this.paper = new Texture2D();
          this.paper.reset({ width: canvas.width, height: canvas.height });
          this.groundFrame = new SpriteFrame();
          this.groundFrame.texture = this.paper;
          const sprite = this.terrain.addComponent(Sprite);
          sprite.sizeMode = Sprite.SizeMode.CUSTOM;
          sprite.spriteFrame = this.groundFrame;
          this.terrain.getComponent(UITransform)!.setContentSize(sheet.width*METRE,sheet.height*METRE);
        }
        this.paper.uploadData(canvas);
        canvas.width = canvas.height = 1;
        this.terrain.active = true;
      } catch (error) {
        this.terrain.active = false;
        console.warn('无法创建地貌画布，使用简化地面',error);
      }
    }
    const origin = camera.project({x:0,z:sheet.z});
    this.terrain.setPosition(origin.x-WIDTH/2,(HEIGHT/2-origin.y)/Math.sin(ELEVATION),0);
    this.terrain.setRotationFromEuler(0,0,-camera.yaw*toDegrees);
  }

  private render() {
    const b = this.run.battle;
    const { back, focus } = this.run.camera;
    this.node.setPosition(focus.x + back.x * Math.cos(ELEVATION) * 38,
      Math.sin(ELEVATION) * 38, focus.z + back.z * Math.cos(ELEVATION) * 38);
    this.aim.set(focus.x, 0, focus.z);
    this.node.lookAt(this.aim);
    const view=presentation(b.player,this.run.camera.yaw);
    const body=view.parts(this.hero.sample(b,this.run.swipe,this.run.camera.yaw));
    const front=view.front(body);
    this.figure.show(front);
    this.bloom.show(this.run.reducedEffects||this.run.ink!=='high'?[]:modelWash(front));
    this.drawTerrain();
    this.wash.begin();
    if (!this.terrain.active) {
      const slab = (b: typeof this.run.battle.stage.bounds, ink:string) => {
        this.wash.polygon([{x:b.left,z:b.north},{x:b.right,z:b.north},{x:b.right,z:b.south},{x:b.left,z:b.south}]
          .map(v=>this.run.camera.project(v)),ink);
      };
      slab(b.stage.bounds,'#bcc8b1');
      for (const obstacle of b.stage.obstacles) slab(obstacle,'#43382b');
    }
    landscape(this.wash, this.run);
    stamps(this.wash,this.run);
    this.ribbon();
    this.particles.update(this.run,body,this.hero.history[0]);
    this.particles.paint(this.wash,this.run.camera);
    trailingInk(this.wash, this.run, this.hero.history);
    this.wash.end();

    const cast = castOnScreen(b, this.run.reducedEffects);
    const visible = new Set(cast.map(item => item.enemy.id));
    for (const [id, unit] of this.units) {
      if (b !== this.previous || !visible.has(id)) {
        unit.node.active = false;
        const pool = this.pool.get(unit.kind) ?? [];
        pool.push(unit);
        this.pool.set(unit.kind, pool);
        this.units.delete(id);
      }
    }
    this.previous = b;

    for (const {enemy: e, pos, pose: stance} of cast) {
      let unit = this.units.get(e.id);
      if (!unit) {
        unit = this.pool.get(e.kind)?.pop() ?? this.createUnit(e.kind);
        unit.node.active = true;
        this.units.set(e.id, unit);
      }
      if (unit.ink && unit.actor) {
        const { scale, lean } = stance;
        unit.node.setScale(scale, scale, scale);
        unit.node.setPosition(pos.x, 0, pos.z);
        unit.node.setRotationFromEuler(e.hp ? 0 : stance.tilt * toDegrees, Math.atan2(e.facing.x, e.facing.z) * toDegrees, lean * toDegrees);
        unit.ink.show(unit.actor.sample(atlasMotion(e, unit.actor.role, b.ms)));
      } else pose(unit.rig!, pos, e.facing, stance);
    }

    this.paint.begin();
    this.book.paint(this.paint, body);
    this.paint.end();
  }

  private createUnit(kind: EnemyKind): CreatorUnit {
    if (isAtlasEnemy(kind)) {
      const node = new Node(kind);
      this.actors.addChild(node);
      return { node, kind, ink: new InkRenderer(node), actor: carve(kind) };
    }
    const node = instantiate(this.templates[kind]);
    this.actors.addChild(node);
    return { node, kind, rig: rig(node, kind === 'soldier' ? 1.09 : 1) };
  }
}

interface CreatorUnit {
  node: Node;
  kind: EnemyKind;
  rig?: ReturnType<typeof rig>;
  ink?: InkRenderer;
  actor?: ReturnType<typeof carve>;
}
