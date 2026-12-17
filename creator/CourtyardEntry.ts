import {
  _decorator, Camera, Canvas, Color, Component, EventKeyboard, EventTouch, Game, game,
  director, EffectAsset, input, Input, KeyCode, Layers, Node, Rect, screen, sys, UITransform, Vec3, view,
  Texture2D, Sprite, SpriteFrame,
} from 'cc';
import { Book } from '../game/book.ts';
import { Journey } from '../game/journey.ts';
import { environment, localHost, wechatHost } from '../game/platform.ts';
import { BOARD } from '../game/standings.ts';
import { ELEVATION, HEIGHT, METRE, portrait, safePortrait, WIDTH } from '../game/field.ts';
import { ActorStage } from './ActorStage';
import { CanvasPainting } from './CanvasPainting';
import { PerfTelemetry } from './qa/PerfTelemetry';
import { cocosTelemetryHost } from './qa/CocosTelemetryHost';
import { groundArt, sheet } from '../game/terrain.ts';
import { landscape } from '../game/scenery.ts';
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

const WASH = 1 << 12;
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
  @_decorator.property(EffectAsset) ink: EffectAsset | null = null;
  private stage!: ActorStage;
  private loading=false;
  private failed=false;
  private lowDevice=false;
  private memoryPressure=false;
  private diagnostics=false;
  private hiddenHall=true;
  private lastBattle?: typeof this.run.battle;
  private wasDown=false;
  private rolling=false;
  private panelAt=0;
  private lastSceneTime=-1;
  private stats!: ReturnType<typeof cocosTelemetryHost>;
  readonly launchAt=performance.now();
  telemetry!: PerfTelemetry;
  private memoryWarning=()=>{
    this.memoryPressure=true;
    if(!this.loading) this.stage.trim();
    this.api?.triggerGC?.();
  };
  private benchmark=({benchmarkLevel}:{benchmarkLevel:number})=>{
    if (!this.api) return;
    const ios=this.api.getDeviceInfo?.().platform==='ios';
    this.lowDevice=benchmarkLevel>0 && benchmarkLevel<=(ios?29:22);
    const fps=this.lowDevice ? 30 : 60;
    game.frameRate=fps;
    this.api.setPreferredFramesPerSecond?.(fps);
    director.root!.pipeline.shadingScale=Math.min(1,(this.lowDevice?1.5:2)/screen.devicePixelRatio);
  };
  private washCamera!: Camera;
  private washNode!: Node;
  private wash!: CanvasPainting;
  private terrain!: Node;
  private paper?: Texture2D;
  private groundFrame?: SpriteFrame;
  private model = '';
  private actors!: Node;
  private hudNode!: Node;
  private displayNode!: Node;
  private barsNode!: Node;
  private battleCamera!: Camera;
  private displayCamera!: Camera;
  private paint!: CanvasPainting;
  private previousWidth = 0;
  private previousHeight = 0;
  private viewport = portrait(WIDTH, HEIGHT);
  private aim = new Vec3();

  onLoad() {
    const scene = this.node.scene!;
    const camera = this.getComponent(Camera);
    if (!camera || !this.ink) throw Error('缺少主镜头或水墨材质');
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
    this.wash = new CanvasPainting(this.washNode,1);
    this.actors = new Node('战斗角色');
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
    this.paint = new CanvasPainting(this.hudNode, this.api ? 1 : 2);
    this.stats=cocosTelemetryHost(this.hudNode);
    this.telemetry=new PerfTelemetry(this.stats);
    this.stage=new ActorStage(this.actors,camera,this.ink,this.telemetry);
    try {
      this.benchmark({benchmarkLevel:this.api?.getDeviceInfo?.().benchmarkLevel ?? 0});
      this.api?.getDeviceBenchmarkInfo?.({success:this.benchmark});
    } catch { /* Unknown device tier, retain WebGL capability fallback. */ }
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
    this.api?.onMemoryWarning?.(this.memoryWarning);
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
    this.api?.offMemoryWarning?.(this.memoryWarning);
    this.api?.offNetworkStatusChange?.(this.network);
    this.hide();
  }

  onDestroy() {
    this.telemetry?.disable();
    this.stage?.dispose();
    this.wash?.destroy();
    this.paint?.destroy();
    this.paper?.destroy();
    this.groundFrame?.destroy();
    this.journey.dispose();
    this.boardFrame?.destroy();
    this.texture?.destroy();
    for (const node of [this.hudNode, this.actors, this.displayNode, this.barsNode, this.washCamera?.node, this.washNode]) {
      if (node?.isValid) node.destroy();
    }
  }

  private loadingPage() {
    const p=this.paint;
    p.begin();
    p.rect({x:0,y:0,w:WIDTH,h:HEIGHT},'#162d2d');
    p.text('雁 津 关',180,267,28,'#f4f0df','center');
    p.rect({x:151,y:302,w:58,h:2},'#c59968');
    p.text(this.failed?'载入中断 · 点按重试':'展卷中　·　'+this.run.battle.stage.name,180,339,15,'#e0d5b0','center');
    p.end();
  }
  private async prepare(hall:boolean) {
    this.loading=true;
    this.loadingPage();
    try {
      this.cameraPose();
      this.drawTerrain();
      await this.stage.prepare(this.run.battle,hall);
      this.api?.triggerGC?.();
      this.lastSceneTime=-1;
      this.telemetry.markFirstScreen();
    } catch(error) {
      if(this.isValid) {
        console.error('关卡载入失败',error);
        this.failed=true;
        this.loadingPage();
      }
    } finally { this.loading=false; }
  }
  update(dt: number) {
    this.resize();
    if(this.loading || this.failed) return;
    if(this.journey.settings.diagnostics!==this.diagnostics) {
      this.diagnostics=!this.diagnostics;
      if(this.diagnostics) this.telemetry.enable(this.launchAt);
      else this.telemetry.disable();
      this.panelAt=0;
    }
    const b=this.run.battle;
    if(this.journey.screen==='hall') this.hiddenHall=true;
    else if(this.journey.screen==='play') this.hiddenHall=false;
    if (!this.stage.matches(b,this.hiddenHall)) {
      void this.prepare(this.hiddenHall);
      return;
    }
    if (this.lastBattle!==b || (this.wasDown && !this.run.down)) {
      this.lastBattle=b;
      this.lastSceneTime=-1;
      this.stage.reset();
    }
    this.wasDown=this.run.down;
    this.journey.update(dt*1000);
    if(b!==this.run.battle) return;
    const flash=b.rollStart!==undefined;
    if(flash!==this.rolling) {
      if(flash) this.telemetry.markFlashStart();
      else this.telemetry.markFlashEnd();
      this.rolling=flash;
    }
    this.stage.vfx.setQuality(this.run.ink==='mid'?'medium':this.run.ink,
      this.run.reducedEffects || this.lowDevice || this.memoryPressure);
    this.render();
    this.drawBoard(dt);
    if(this.diagnostics && performance.now()>=this.panelAt) {
      const c=this.stats.counters!();
      this.stats.panel?.(this.stats.webgl!()+' · '+this.stage.vfx.quality+' · '+Math.round(1/Math.max(dt,.001))+
        ' FPS · Draw '+c.drawCalls+' · '+b.enemies.length+' 敌');
      this.panelAt=performance.now()+500;
    }
  }
  lateUpdate() {
    if(!this.loading && !this.failed && this.lastBattle===this.run.battle) this.stage.late();
  }
  private hide() { this.telemetry?.markHidden(); this.book.background(); }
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

  private touchStart(event: EventTouch) {
    if(this.loading) return;
    if(this.failed) { this.failed=false; return; }
    this.book.press(event.getID() ?? 0, this.coordinates(event)); }
  private touchMove(event: EventTouch) { this.book.drag(event.getID() ?? 0, this.coordinates(event)); }
  private touchEnd(event: EventTouch) { this.book.release(event.getID() ?? 0, this.coordinates(event)); }
  private touchCancel(event: EventTouch) { this.book.cancel(event.getID() ?? 0); }

  private keyDown(event: EventKeyboard) {
    if(this.loading) return;
    if(this.failed) { this.failed=false; return; }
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

  private cameraPose() {
    const { back, focus } = this.run.camera;
    this.node.setPosition(focus.x + back.x * Math.cos(ELEVATION) * 38,
      Math.sin(ELEVATION) * 38, focus.z + back.z * Math.cos(ELEVATION) * 38);
    this.aim.set(focus.x, 0, focus.z);
    this.node.lookAt(this.aim);
  }

  private render() {
    const b=this.run.battle;
    this.cameraPose();
    this.stage.update(b,this.hiddenHall);
    this.drawTerrain();
    if(this.lastSceneTime<0 || b.ms-this.lastSceneTime>=50 || b.ms<this.lastSceneTime) {
      this.lastSceneTime=b.ms;
      this.drawScenery();
    }
    this.paint.begin();
    this.book.paint(this.paint);
    this.paint.end();
  }

  private drawScenery() {
    const b=this.run.battle;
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
    this.wash.end();
  }
}
