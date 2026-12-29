import {
  assetManager, AssetManager, Camera, director, Director, EffectAsset, gfx, instantiate, JsonAsset,
  Material, MeshRenderer, Node, Prefab, SkeletalAnimation, SkinnedMeshRenderer,
} from 'cc';
import type { CourtyardBattle, Enemy } from '../game/battle.ts';
import type { CourtyardRun } from '../game/controls.ts';
import type { EnemyKind } from '../game/waves.ts';
import { heroMotion, enemyMotion } from '../game/motion.ts';
import type { Motion } from '../game/motion.ts';
import { HeroBinding } from './VFX/Binding';
import { InkVfx } from './VFX/InkVfx';
import { Frame, V } from './VFX/Geometry';
import { COURTYARD_LANES } from './VFX/Warden';
import type { DrawFrame, WardenState } from './VFX/System';
import type { PerfTelemetry } from './qa/PerfTelemetry';
import { environment } from '../game/platform.ts';

type Id = 'hero' | EnemyKind;
// Metres, from boot sole to the highest visible mesh in the bind pose.
// Ignore the disabled SJ08 FX meshes. Never rescale a recycled unit.
function stature(source: number, target = source) {
  return { source, target, scale: target / source };
}
export const ACTOR_SIZE: Record<Id, ReturnType<typeof stature>> = {
  hero: stature(1.963, 1.360),
  soldier: stature(1.490),
  bow: stature(1.680),
  shield: stature(2.120),
  spear: stature(2.302),
  captain: stature(2.760),
  general: stature(3.090),
  short: stature(3.090),
  long: stature(3.298),
  lord: stature(3.563),
};
// The same-scale art reference has a ~0.61 m brim. SJ08's 1.684 m
// diameter would still span 1.17 m after the height correction alone.
const HEAD_WIDTH = 0.52;

type Actor = {
  loadPath: string; subpackage: string; useBakedAnimation: boolean;
  clips: Record<string,{seconds: number; loop: boolean; fps: number; marks: Record<string, number>}>;
};
type Index = Record<Id, Actor>;
const drawn = () => new Promise<void>(resolve=>director.once(Director.EVENT_AFTER_DRAW,()=>resolve()));
const RAD = 180/Math.PI;
const chunks = ['act01','act03','act06','act10','act15','act20'];
const socketNames = ['Relic','Hand.L','Hand.R','Gate'];

// Game.json pairs the import and native directories. Keep config.json and
// index.js in main so Creator's normal asset URLs and UUID redirects stay intact.
async function loadPair(name: string) {
  const api=environment();
  if(!api?.loadSubpackage || typeof GameGlobal==='undefined' || !GameGlobal.yanjin?.paired) return;
  const index=chunks.indexOf(name);
  if(index<0) throw Error('Unknown group '+name);
  for (const key of [name,'ink'+index]) {
    await new Promise<void>((success,reject)=>api.loadSubpackage!({name:key,success,fail:reject}));
  }
}
declare const GameGlobal: { yanjin?: { paired?: boolean } };

class Unit {
  readonly node: Node;
  readonly rig: SkeletalAnimation;
  readonly sockets = new Map<string,Node>();
  readonly binding?: HeroBinding;
  private head?: Node;
  presentAt = 0;
  clip = '';
  elapsed = 0;
  constructor(readonly kind: Id, readonly meta: Actor, prefab: Prefab, parent: Node, shared: Map<Material,Material>) {
    this.node=instantiate(prefab);
    const { scale } = ACTOR_SIZE[kind];
    this.node.setScale(scale, scale, scale);
    this.rig=this.node.getComponent(SkeletalAnimation)!;
    this.rig.useBakedAnimation=meta.useBakedAnimation;
    this.rig.playOnLoad=false;
    if (kind==='hero') {
      this.node.walk(node => { if (node.name === 'Head') this.head = node; });
      for (const renderer of this.node.getComponentsInChildren(MeshRenderer)) {
        if (/^FX_(Ink|Slash|Flecks)$/.test(renderer.node.name)) renderer.enabled=false;
      }
      this.binding=new HeroBinding(this.node);
    }
    const canInstance=director.root!.device.hasFeature(gfx.Feature.INSTANCED_ARRAYS);
    if (meta.useBakedAnimation && kind!=='lord' && canInstance) {
      for (const mesh of this.node.getComponentsInChildren(SkinnedMeshRenderer)) {
        mesh.sharedMaterials.forEach((source,slot)=>{
          if(!source) return;
          let variant=shared.get(source);
          if(!variant) {
            variant=new Material();
            variant.copy(source,{defines:{USE_INSTANCING:true}});
            shared.set(source,variant);
          }
          mesh.setSharedMaterial(variant,slot);
        });
      }
    }
    parent.addChild(this.node);
    for (const socket of this.rig.sockets) {
      if (socket.target) this.sockets.set(socket.path.split('/').pop()!,socket.target);
    }
    if (kind==='lord' && !this.sockets.has('Relic')) throw Error('Missing baked Relic socket');
  }
  sampleHero() {
    // Animation clips key Head scale at 1. Apply an absolute XZ scale after
    // blending. Brim inherits it, while the Neck's scarf and sword do not.
    this.head?.setScale(HEAD_WIDTH, 1, HEAD_WIDTH);
    return this.binding!.sample();
  }
  play(m: Motion) {
    const state=this.rig.getState(m.clip);
    if (!state) throw Error(this.kind+'/'+m.clip);
    const change=this.clip!==m.clip;
    if (change) {
      this.rig.play(m.clip);
      this.clip=m.clip;
      state.speed=0;
    }
    const duration=state.duration*1000;
    this.elapsed=this.meta.clips[m.clip].loop ? m.ms%duration : Math.min(m.ms,duration);
    state.setTime(this.elapsed/1000);
    // AnimationManager consumes both weights on the same simulation tick.
    if (m.clip==='Run_Long') {
      const run=this.rig.getState('Run');
      const weight=m.blend ?? 1;
      if (weight<1) {
        if (!run.isPlaying) run.play();
        run.speed=0;
        run.weight=1-weight;
        run.setTime(m.ms/1000%run.duration);
      } else if (run.isPlaying) run.stop();
      state.weight=weight;
    } else {
      state.weight=1;
      const run=this.kind==='hero' && this.rig.getState('Run');
      if (run && run!==state && run.isPlaying) run.stop();
    }
  }
  place(x:number,z:number,yaw:number) {
    this.node.setPosition(x,0,z);
    this.node.setRotationFromEuler(0,yaw*RAD,0);
  }
}

export class ActorStage {
  private manifest?: JsonAsset;
  private index!: Index;
  private prefabs=new Map<Id,Prefab>();
  private variants=new Map<Id,Map<Material,Material>>();
  private bundles=new Map<string,AssetManager.Bundle>();
  private units=new Map<number,Unit>();
  private revision=0;
  private pool=new Map<Id,Unit[]>();
  private fallen=new Map<number,Enemy>();
  private hero!: Unit;
  private boss: WardenState={ root:new Frame(), clip:'Idle_P1',elapsedMs:0,layout:COURTYARD_LANES,guides:false };
  private anchors=socketNames.map(()=>new V());
  private bossUnit?: Unit;
  private frame: DrawFrame={ms:0};
  private battle?: CourtyardBattle;
  private signature='';
  private attempt=0;
  private attemptStage=0;
  private disposed=false;
  readonly vfx: InkVfx;

  constructor(private root:Node, camera:Camera, effect:EffectAsset, private telemetry:PerfTelemetry) {
    this.vfx=root.addComponent(InkVfx).initialize(camera,effect);
  }
  private async group(name:string) {
    const existing=this.bundles.get(name);
    if(existing) return existing;
    const result=await this.telemetry.measureLoad({name,stage:this.attemptStage,attempt:this.attempt,cache:assetManager.getBundle(name)?'warm':'cold',
      network:this.telemetry.network()},async()=>{
      await loadPair(name);
      return new Promise<AssetManager.Bundle>((ok,fail)=>assetManager.loadBundle(name,(err,b)=>err?fail(err):ok(b)));
    });
    if(this.disposed) throw Error('Stage disposed');
    this.bundles.set(name,result);
    return result;
  }
  private take(id:Id) {
    const existing=this.pool.get(id)?.pop();
    if (existing) { existing.node.active=true; existing.clip=''; return existing; }
    if(!this.variants.has(id)) this.variants.set(id,new Map());
    return new Unit(id,this.index[id],this.prefabs.get(id)!,this.root,this.variants.get(id)!);
  }
  private recycle(unit:Unit) {
    unit.node.active=false;
    if (!this.pool.has(unit.kind)) this.pool.set(unit.kind,[]);
    this.pool.get(unit.kind)!.push(unit);
  }
  private clearUnits() {
    for(const u of this.units.values()) this.recycle(u);
    this.units.clear();
    this.fallen.clear();
    this.vfx.reset();
  }
  trim(keep=new Set(this.prefabs.keys())) {
    for (const [id,list] of this.pool) {
      for (const u of list) u.node.destroy();
      this.pool.delete(id);
    }
    for (const [id,p] of this.prefabs) if(!keep.has(id)) {
      for (const mat of this.variants.get(id)?.values() ?? []) mat.destroy();
      this.variants.delete(id);
      this.prefabs.delete(id);
      p.decRef();
    }
    for (const [name,b] of this.bundles) {
      if(name==='act01' || Array.from(keep).some(k=>this.index[k].subpackage===name)) continue;
      assetManager.removeBundle(b);
      this.bundles.delete(name);
    }
  }
  // A restart within a level reuses the warm pool. The hall keeps only act01.
  required(b:CourtyardBattle,hall:boolean) {
    const ids=new Set<Id>(['hero','soldier']);
    if (!hall) {
      for (const a of b.arrivals) ids.add(a.kind);
      for (const e of b.enemies) ids.add(e.kind);
    }
    return ids;
  }
  matches(b:CourtyardBattle,hall:boolean) {
    return this.signature===(hall?'hall':String(b.stage.number));
  }
  async prepare(b:CourtyardBattle,hall:boolean) {
    this.attempt=this.attemptStage===b.stage.number?this.attempt+1:1;
    this.attemptStage=b.stage.number;
    this.signature='';
    this.clearUnits();
    const need=this.required(b,hall);
    this.trim(need);
    const base=await this.group('act01');
    if(!this.manifest) {
      const asset=await new Promise<JsonAsset>((ok,fail)=>base.load('character-manifest',JsonAsset,(err,a)=>err?fail(err):ok(a)));
      if(this.disposed) return;
      asset.addRef();
      this.manifest=asset;
      this.index=asset.json!.characters;
    }
    for (const id of need) {
      if(this.prefabs.has(id)) continue;
      const meta=this.index[id];
      const bundle=await this.group(meta.subpackage);
      const p=await new Promise<Prefab>((ok,fail)=>bundle.load(meta.loadPath,Prefab,(err,a)=>err?fail(err):ok(a)));
      if(this.disposed) return;
      p.addRef();
      this.prefabs.set(id,p);
    }
    this.hero ??= this.take('hero');
    this.hero.play({clip:'Three_Beats',ms:180});
    this.hero.place(b.player.x,b.player.z,0);
    this.frame.hero={pose:this.hero.sampleHero(),clip:'Three_Beats',elapsedMs:180,speed:0};
    const warm:Unit[]=[];
    try {
      for (const id of need) if(id!=='hero') {
        const count=id==='soldier' && !hall ? 24 : 1;
        for(let i=0;i<count;i++) {
          const u=this.take(id);
          warm.push(u);
          u.place(b.player.x+(i%5-2)*.7,b.player.z-Math.floor(i/5),0);
          u.play({clip:id==='lord'?'Combo_P2':'Idle',ms:0});
        }
      }
      await this.vfx.prewarm({ms:180,hero:this.frame.hero});
      if (this.disposed) return;
      this.hero.play({clip:'Roll',ms:140});
      this.frame.hero.clip='Roll';
      this.frame.hero.elapsedMs=140;
      this.frame.hero.speed=12.5;
      this.frame.hero.pose=this.hero.sampleHero();
      this.vfx.render({ms:320,hero:this.frame.hero});
      await drawn();
      this.vfx.reset();
    } finally {
      if(!this.disposed) for(const u of warm) this.recycle(u);
    }
    if(this.disposed) return;
    this.battle=b;
    this.signature=hall?'hall':String(b.stage.number);
    this.attempt=0;
  }
  reset() { this.battle=undefined; this.vfx.reset(); }
  update(b:CourtyardBattle,hall:boolean,run?:CourtyardRun) {
    if (b!==this.battle) { this.clearUnits(); this.battle=b; }
    const f=this.frame;
    f.ms=b.ms;
    f.warden=f.crescent=null;
    f.enemies=hall?undefined:b.enemies;
    f.skills=hall?undefined:b.effects;
    f.chargeAt=hall?null:b.chargeAt;
    f.onShockImpact=hall?undefined:run?.onShockImpact;
    const action:Motion=hall?{clip:'Rest',ms:0}:heroMotion(b,run?.shockPoseAge);
    f.hero!.skillPose=!!action.skillPose;
    this.hero.play(action);
    this.hero.place(b.player.x,b.player.z,hall?0:Math.atan2(b.facing.x,b.facing.z));
    f.hero!.clip=action.clip;
    f.hero!.elapsedMs=this.hero.elapsed;
    f.hero!.speed=hall?0:b.rollStart!==undefined?12.5:b.walking?5:0;
    if (hall) return;
    for(const cut of b.effects) {
      for(const hit of cut.contacts ?? []) if(hit.fallen) this.fallen.set(hit.id,hit.fallen);
    }
    for (const [id,e] of this.fallen) {
      if(b.ms-(e.lastHitAt??0)>=this.index[e.kind].clips.Death.seconds*1000) this.fallen.delete(id);
    }
    // Keep the existing recycle-before-spawn order without a closure and a
    // full enemies scan per unit. IDs can be reused with a different prefab.
    const revision=++this.revision;
    for (const e of b.enemies) {
      const current=this.units.get(e.id);
      if (current && current.kind===e.kind) current.presentAt=revision;
    }
    for(const [id,u] of this.units) {
      if(u.presentAt!==revision && !this.fallen.has(id)) {
        this.recycle(u);
        this.units.delete(id);
      }
    }
    for(const e of b.enemies) this.drawEnemy(b,e);
    for(const e of this.fallen.values()) this.drawEnemy(b,e);
  }
  private drawEnemy(b:CourtyardBattle,e:Enemy) {
    let unit=this.units.get(e.id);
    if(!unit) { unit=this.take(e.kind); this.units.set(e.id,unit); }
    const yaw=Math.atan2(e.facing.x,e.facing.z);
    unit.place(e.pos.x,e.pos.z,yaw);
    unit.play(enemyMotion(b,e));
    if(e.kind==='lord') {
      this.bossUnit=unit;
      const w=this.boss;
      w.clip=unit.clip;
      w.elapsedMs=unit.elapsed;
      w.disabledSides=e.disabledSides??0;
      w.root.set(e.pos.x,0,e.pos.z,yaw);
      this.frame.warden=w;
    }
  }
  late() {
    this.hero.sampleHero();
    if (this.frame.warden && this.bossUnit) {
      const r=this.boss.root;
      for (let i=0;i<socketNames.length;i++) {
        const p=this.bossUnit.sockets.get(socketNames[i])!.worldPosition;
        const x=p.x-r.origin.x,z=p.z-r.origin.z;
        this.anchors[i].set(x*r.right.x+z*r.right.z,p.y-r.origin.y,x*r.forward.x+z*r.forward.z);
      }
      this.boss.sockets=this.anchors;
    }
    this.vfx.render(this.frame);
  }
  dispose() {
    this.disposed=true;
    this.clearUnits();
    this.hero?.node.destroy();
    this.trim(new Set());
    this.manifest?.decRef();
    this.vfx.shutdown();
  }
}
