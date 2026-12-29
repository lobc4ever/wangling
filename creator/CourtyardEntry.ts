import {
  _decorator, Camera, Canvas, Color, Component, EventKeyboard, EventTouch, Game, game,
  director, EffectAsset, input, Input, KeyCode, Layers, Node, Rect, screen, sys, UITransform, Vec3, view,
  Texture2D, Sprite, SpriteFrame,
} from 'cc';
import { Book } from '../game/book.ts';
import { markHeight } from '../game/battle.ts';
import { ENEMIES } from '../game/waves.ts';
import type { EnemyKind } from '../game/waves.ts';
import { Journey } from '../game/journey.ts';
import { environment, localHost, wechatHost } from '../game/platform.ts';
import { BOARD } from '../game/standings.ts';
import { BATTLE_LENS, HEIGHT, HERO_HALF_HEIGHT, portrait, safePortrait, WIDTH } from '../game/field.ts';
import { ACTOR_SIZE, ActorStage } from './ActorStage';
import { CanvasPainting } from './CanvasPainting';
import { PerfTelemetry } from './qa/PerfTelemetry';
import { cocosTelemetryHost } from './qa/CocosTelemetryHost';
import { InkStageRenderer } from './InkStageRenderer';
const { ccclass } = _decorator;
// World metres to the top of the mesh, then a fixed UI gap in portrait
// points. Reuse the two records per kind across enemies and frames.
const headMarkers = new Map((Object.keys(ENEMIES) as EnemyKind[]).map(kind => {
  const nominal = markHeight(kind), top = ACTOR_SIZE[kind].target;
  return [kind, { health: { nominal, top, gap: 5 }, execute: { nominal, top, gap: 14 } }] as const;
}));

function configureLens(camera: Camera) {
  camera.projection = Camera.ProjectionType.PERSPECTIVE;
  camera.fovAxis = Camera.FOVAxis.VERTICAL;
  camera.fov = BATTLE_LENS.fov;
  camera.near = BATTLE_LENS.near;
  camera.far = BATTLE_LENS.far;
  camera.orthoHeight = HERO_HALF_HEIGHT; // InkVfx stroke calibration only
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
  private networkRevision = 0;
  private network = (event: { isConnected: boolean }) => {
    this.networkRevision++;
    this.telemetry.setConnected(event.isConnected);
    if (event.isConnected) this.journey.online();
  };
  private hidden = true;
  private wxHide = () => this.hide();
  private wxShow = () => this.show();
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
  private stats!: ReturnType<typeof cocosTelemetryHost>;
  readonly launchAt=performance.now();
  telemetry!: PerfTelemetry;
  private memoryWarning=()=>{
    this.memoryPressure=true;
    if(!this.loading) this.stage.trim();
    this.api?.triggerGC?.();
  };
  private preferredSet=false;
  private benchmark=({benchmarkLevel}:{benchmarkLevel:number})=>{
    if (!this.api || !this.isValid) return;
    const ios=this.api.getDeviceInfo?.().platform==='ios';
    this.lowDevice=benchmarkLevel>0 && benchmarkLevel<=(ios?29:22);
    const fps=this.lowDevice ? 30 : 60;
    // The mini-game pacer forwards changes and restarts rAF. Its initial
    // value is 60, so an unchanged first 60 never reaches wx via the setter.
    if (game.frameRate !== fps) game.frameRate = fps;
    else if (!this.preferredSet && fps === 60) this.api.setPreferredFramesPerSecond?.(fps);
    this.preferredSet=true;
    director.root!.pipeline.shadingScale=Math.min(1,(this.lowDevice?1.5:2)/screen.devicePixelRatio);
  };
  private scenery!: InkStageRenderer;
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
    configureLens(camera);
    camera.visibility &= ~Layers.Enum.UI_2D;
    camera.priority = 0;
    this.actors = new Node('战斗角色');
    scene.addChild(this.actors);

    this.barsNode = new Node('竖屏留边');
    scene.addChild(this.barsNode);
    const bars = this.barsNode.addComponent(Camera);
    bars.visibility = 0;
    bars.priority = -10;
    bars.clearFlags = Camera.ClearFlag.SOLID_COLOR;
    bars.clearColor = new Color(25,32,31,255);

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
    // The scroll draws first, preserving colour but clearing depth for actors and tells.
    this.scenery = new InkStageRenderer(camera, this.telemetry);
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
    // Cocos usually forwards wx events. The raw pair also covers a missing
    // forwarded notification. Both paths enter the same idempotent state.
    if (this.api?.onHide && this.api.offHide && this.api.onShow && this.api.offShow) {
      this.api.onHide(this.wxHide);
      this.api.onShow(this.wxShow);
    }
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
    this.api?.offHide?.(this.wxHide);
    this.api?.offShow?.(this.wxShow);
    this.networkRevision++;
    this.api?.offMemoryWarning?.(this.memoryWarning);
    this.api?.offNetworkStatusChange?.(this.network);
    this.hide();
  }

  onDestroy() {
    this.telemetry?.disable();
    this.stage?.dispose();
    this.scenery?.dispose();
    this.paint?.destroy();
    this.journey.dispose();
    this.boardFrame?.destroy();
    this.texture?.destroy();
    for (const node of [this.hudNode, this.actors, this.displayNode, this.barsNode]) {
      if (node?.isValid) node.destroy();
    }
  }

  private loadingPage() {
    const p=this.paint;
    p.begin();
    p.rect({x:0,y:0,w:WIDTH,h:HEIGHT},'#151515');
    p.text('雁 津 关',180,267,28,'#f4f0df','center');
    p.rect({x:151,y:302,w:58,h:2},'#b12b20');
    p.text(this.failed?'载入中断 · 点按重试':'展卷中　·　'+this.run.battle.stage.name,180,339,15,'#e6e5e3','center');
    p.end();
  }
  private async prepare(hall:boolean) {
    this.loading=true;
    this.loadingPage();
    const battle = this.run.battle;
    try {
      this.cameraPose();
      await this.scenery.prepare(battle.stage);
      if (!this.isValid || this.run.battle !== battle) return;
      await this.stage.prepare(battle,hall);
      if (!this.isValid || this.run.battle !== battle) return;
      this.api?.triggerGC?.();
      this.telemetry.markFirstScreen();
    } catch(error) {
      if(this.isValid && this.run.battle === battle) {
        console.error('关卡载入失败',error);
        this.failed=true;
        this.loadingPage();
      }
    } finally { this.loading=false; }
  }
  update(dt: number) {
    if (this.hidden) return;
    this.resize();
    if(this.loading || this.failed) return;
    this.run.camera.useBattleLens();
    if (this.book.advanceUI(dt*1000,this.lowDevice || this.memoryPressure)) {
      this.paint.begin();
      this.book.paint(this.paint);
      this.paint.end();
      return;
    }
    if(this.journey.settings.diagnostics!==this.diagnostics) {
      this.diagnostics=!this.diagnostics;
      if(this.diagnostics) this.telemetry.enable(this.launchAt);
      else this.telemetry.disable();
      this.panelAt=0;
    }
    const b=this.run.battle;
    if(this.journey.screen==='hall') this.hiddenHall=true;
    else if(this.journey.screen==='play') this.hiddenHall=false;
    if (!this.stage.matches(b,this.hiddenHall) || this.scenery.model !== b.stage.model) {
      void this.prepare(this.hiddenHall);
      return;
    }
    if (this.lastBattle!==b || (this.wasDown && !this.run.down)) {
      this.lastBattle=b;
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
    const quality = this.run.ink === 'mid' ? 'medium' : this.run.ink;
    const reduced = this.run.reducedEffects || this.lowDevice || this.memoryPressure;
    this.stage.vfx.setQuality(quality, reduced);
    this.scenery.setQuality(quality, reduced);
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
    if(!this.hidden && !this.loading && !this.failed && this.lastBattle===this.run.battle) this.stage.late();
  }
  private hide() {
    if (this.hidden) return;
    this.hidden = true;
    this.networkRevision++;
    this.telemetry.markHidden();
    this.book.background();
  }
  private show() {
    if (!this.hidden) return;
    this.hidden = false;
    this.previousWidth = this.previousHeight = this.refresh = this.panelAt = 0;
    this.telemetry.markShown();
    this.stage.vfx.resume();
    this.journey.foreground(); // Gameplay stays paused until the player's countdown.
    if (this.failed || this.loading) this.loadingPage();
    const revision = ++this.networkRevision;
    try {
      this.api?.getNetworkType?.({ success: ({ networkType }) => {
        if (revision === this.networkRevision && networkType && networkType !== 'unknown') {
          this.telemetry.setConnected(networkType !== 'none');
        }
      } });
    } catch { /* Network events and the Web navigator remain available. */ }
  }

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
    // The scroll already clears the complete window on a full-bleed portrait.
    // Retain the extra clear only when the safe viewport exposes letterboxing.
    this.barsNode.active = left !== 0 || top !== 0 || WIDTH * scale < width || HEIGHT * scale < height;
    const rect = new Rect(left / width, (height - top - HEIGHT * scale) / height, WIDTH * scale / width, HEIGHT * scale / height);
    this.battleCamera.rect = rect;
    this.displayCamera.rect = rect.clone();
  }

  private coordinates(event: EventTouch) {
    const location = event.getLocation();
    const { scale, left, top } = this.viewport;
    return { x: (location.x - left) / scale, y: (this.previousHeight - location.y - top) / scale };
  }

  private touchStart(event: EventTouch) {
    if(this.hidden || this.loading) return;
    if(this.failed) { this.failed=false; return; }
    this.resize();
    this.run.camera.useBattleLens();
    this.book.press(event.getID() ?? 0, this.coordinates(event));
  }
  private touchMove(event: EventTouch) { if(!this.hidden) this.book.drag(event.getID() ?? 0, this.coordinates(event)); }
  private touchEnd(event: EventTouch) { if(!this.hidden) this.book.release(event.getID() ?? 0, this.coordinates(event)); }
  private touchCancel(event: EventTouch) { this.book.cancel(event.getID() ?? 0); }

  private keyDown(event: EventKeyboard) {
    if(this.hidden || this.loading) return;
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

  private cameraPose() {
    const { eye, focus } = this.run.camera;
    this.node.setPosition(eye.x, eye.y, eye.z);
    this.aim.set(focus.x, 0, focus.z);
    this.node.lookAt(this.aim);
  }

  private render() {
    const b=this.run.battle;
    this.cameraPose();
    this.scenery.update(b);
    this.stage.update(b,this.hiddenHall,this.run);
    for (const e of b.enemies) {
      const marked = b.marked(e);
      if (!marked && e.hp === e.maxHp) continue;
      const anchors = headMarkers.get(e.kind)!;
      this.run.camera.headMarkers.set(e.pos, marked ? anchors.execute : anchors.health);
    }
    this.paint.begin();
    this.book.paint(this.paint);
    this.paint.end();
  }

}
