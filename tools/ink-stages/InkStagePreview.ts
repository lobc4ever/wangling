// Installed only into the independent Creator preview. No gameplay code edits.
import { _decorator, Camera, Component, EffectAsset, EventKeyboard, EventTouch, input, Input, KeyCode, Node, Rect, Vec3, screen } from 'cc';
import { InkStageRenderer } from './Courtyard/InkStageRenderer';
import { ActorStage } from './Courtyard/ActorStage';
import { PerfTelemetry } from './Courtyard/qa/PerfTelemetry';
import { CourtyardBattle } from './Courtyard/game/battle';
import { CAMPAIGN, endlessStage } from './Courtyard/game/waves';
const { ccclass, property } = _decorator;

@ccclass('InkStagePreview')
export class InkStagePreview extends Component {
  @property(EffectAsset) ink: EffectAsset | null = null;
  private actors!: ActorStage;
  private busy = false;
  private degrees = 0;
  private index = 1;
  private level = 0;
  private width = 0;
  private height = 0;
  private grades = ['high','medium','low','off'];
  private units = new Node('Test units');
  private battle = new CourtyardBattle();
  private camera!: Camera;
  private angle = 0;
  private elevation = 43;
  private distance = 22;
  private ahead = 2.65;
  landscape!: InkStageRenderer;
  ready = false;
  error = '';

  async start() {
    try {
      this.camera = this.getComponent(Camera)!;
      this.camera.projection = Camera.ProjectionType.PERSPECTIVE;
      this.camera.fov = 43;
      this.resize();
      this.node.scene!.addChild(this.units);
      this.landscape = new InkStageRenderer(this.camera);
      this.actors = new ActorStage(this.units, this.camera, this.ink!,
        new PerfTelemetry({afterDraw: () => () => {}}));
      this.pose();
      await this.actors.prepare(this.battle, true);
      // Preview only. Match the target hero scale without touching ActorStage.
      (this.actors as any).hero.node.setScale(0.692, 0.692, 0.692);
      await this.show(1);
      this.ready = true;
      input.on(Input.EventType.KEY_DOWN, this.press, this);
      input.on(Input.EventType.TOUCH_END, this.tap, this);
    } catch (e) {
      this.error = String(e);
      console.error(e);
    }
  }

  private select(key: number) {
    if (this.busy) return;
    if (key >= 1 && key <= 5) { this.index = key; this.degrees = 0; }
    else if (key === 6) this.degrees = (this.degrees + 45) % 360;
    else this.level = (this.level + 1) % 4;
    this.busy = true;
    this.show(this.index, this.degrees, this.grades[this.level]).finally(() => this.busy = false);
  }
  private press(e: EventKeyboard) {
    if (e.keyCode >= KeyCode.DIGIT_1 && e.keyCode <= KeyCode.DIGIT_5) this.select(e.keyCode - KeyCode.DIGIT_1 + 1);
    if (e.keyCode === KeyCode.KEY_R) this.select(6);
    if (e.keyCode === KeyCode.KEY_Q) this.select(7);
  }
  private tap(e: EventTouch) {
    this.select(e.getLocationX() < screen.windowSize.width * 0.5 ? 6 : 1 + this.index % 5);
  }
  private resize() {
    const {width,height} = screen.windowSize;
    if (!width || !height || (width === this.width && height === this.height)) return;
    this.width = width;
    this.height = height;
    const scale = Math.min(width / 9, height / 16);
    const w = 9 * scale / width, h = 16 * scale / height;
    this.camera.rect = new Rect((1-w)/2, (1-h)/2, w, h);
  }
  update(dt: number) {
    this.resize();
    if (!this.ready || this.busy || (globalThis as any).inkTest) return;
    this.battle.ms += dt * 1000;
    this.landscape.update(this.battle);
  }

  async show(number: number, degrees = 0, quality = 'high', corner = -1,
             pitch = 43, fov = 43, dist = 22, ahead = 2.65, warning = false) {
    this.angle = degrees * Math.PI / 180;
    this.elevation = pitch;
    this.camera.fov = fov;
    this.distance = dist;
    this.ahead = ahead;
    const stage = CAMPAIGN[number - 1] ?? endlessStage(number - 20);
    this.battle = new CourtyardBattle(undefined, {stage});
    const b = this.battle;
    b.ms = 1825;
    if (corner >= 0) {
      b.player.x = corner & 1 ? stage.bounds.right : stage.bounds.left;
      b.player.z = corner & 2 ? stage.bounds.south : stage.bounds.north;
    }
    b.facing = {x: 0.72, z: -0.69};
    for (const [i, [x,z]] of [[-2.55,-2.9],[1.78,-4.2],[-0.57,-6.34],[2.15,0.78],[-1.95,2.6]].entries()) {
      const pos = {x:b.player.x+x,z:b.player.z+z};
      b.enemies.push({id:i+1,kind:'soldier',pos,hp:13,maxHp:13,markUntil:0,markedAtHalf:false,
        facing:{x:-x/Math.hypot(x,z),z:-z/Math.hypot(x,z)},recovery:0,walking:true,
        warning: warning && i===0 ? {pos,radius:1.15,start:1500,impact:2150} : null} as any);
    }
    this.landscape.setQuality(quality as any);
    this.pose();
    await this.landscape.prepare(stage);
    this.draw();
  }

  private pose() {
    const t = this.angle, e = this.elevation * Math.PI/180;
    const player = this.battle.player;
    const focus = new Vec3(player.x - Math.sin(t)*this.ahead,0,player.z - Math.cos(t)*this.ahead);
    this.node.setPosition(focus.x+Math.sin(t)*this.distance*Math.cos(e),this.distance*Math.sin(e),
      focus.z+Math.cos(t)*this.distance*Math.cos(e));
    this.node.lookAt(focus);
  }
  hideActors() { this.camera.visibility = 0; }
  draw() {
    const b = this.battle;
    this.landscape.update(b);
    this.actors.update(b, false);
    this.actors.late();
  }
  onDestroy() {
    input.off(Input.EventType.KEY_DOWN, this.press, this);
    input.off(Input.EventType.TOUCH_END, this.tap, this);
    this.landscape?.dispose();
    this.actors?.dispose();
    this.units.destroy();
  }
}
