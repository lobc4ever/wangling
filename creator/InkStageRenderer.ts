import {
  Asset, AssetManager, assetManager, BufferAsset, Camera, Color, director, EffectAsset,
  gfx, Material, Mesh, MeshRenderer, Node, Texture2D, utils, Vec4,
} from 'cc';
import type { Point } from '../game/field.ts';
import type { Stage } from '../game/waves.ts';
import { environment } from '../game/platform.ts';
import type { PerfTelemetry } from './qa/PerfTelemetry';

export type InkQuality = 'high' | 'medium' | 'low' | 'off';
export interface InkFrame {
  ms: number;
  player: Point;
  enemies?: readonly { pos: Point; hp: number }[];
}

const LAYER = 1 << 12; // reuse rc.1 WASH, distinct from VFX's density camera
const BUNDLE = 'mountains';
const minimum = { x: -112, y: -2, z: -112 };
const maximum = { x: 112, y: 80, z: 112 };
declare const GameGlobal: { yanjin?: { paired?: boolean } };

async function openBundle() {
  const wx = environment();
  if (wx?.loadSubpackage && typeof GameGlobal !== 'undefined' && GameGlobal.yanjin?.paired) {
    await new Promise<void>((success, fail) => wx.loadSubpackage!({ name: BUNDLE, success, fail }));
  }
  return new Promise<AssetManager.Bundle>((ok, fail) =>
    assetManager.loadBundle(BUNDLE, (err, bundle) => err ? fail(err) : ok(bundle)));
}

function acquire<T extends Asset>(bundle: AssetManager.Bundle, name: string, type: new () => T) {
  return new Promise<T>((ok, fail) =>
    bundle.load<T>(name, type, (err, asset) => {
      if (err) return fail(err);
      asset.addRef();
      ok(asset);
    }));
}

type Part = { offset: number; vertices: number; triangles: number };

// YJS1. One small vertex-colour mesh library per landscape. Instancing the
// shapes here keeps all world and bank geometry in one WebGL 1 index buffer.
function build(stage: Stage, id: number, bytes: ArrayBuffer) {
  const data = new DataView(bytes);
  if (data.getUint32(0) !== 0x594a5331) throw Error('Invalid ink geometry');
  const parts = new Map<string, Part>();
  let cursor = 4;
  while (cursor < data.byteLength) {
    const length = data.getUint8(cursor++);
    let key = '';
    for (let i = 0; i < length; i++) key += String.fromCharCode(data.getUint8(cursor++));
    const vertices = data.getUint16(cursor, true), triangles = data.getUint16(cursor + 2, true);
    cursor += 4;
    parts.set(key, { offset: cursor, vertices, triangles });
    cursor += 7 * vertices + 6 * triangles;
  }
  if (cursor !== data.byteLength) throw Error('Incomplete ink geometry');

  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  function vertex(x: number, y: number, z: number, mode: number, ink = 0) {
    positions.push(x, y, z);
    normals.push(mode, ink, 0);
  }
  function place(key: string, mode: number, x = 0, z = 0, scale = 1, sign = 1, height = 1) {
    const part = parts.get(key);
    if (!part) throw Error('Missing ink geometry ' + key);
    let offset = part.offset;
    const base = positions.length / 3;
    if (base + part.vertices > 65535) throw Error('Ink stage exceeds u16');
    for (let i = 0; i < part.vertices; i++, offset += 7) {
      const px = data.getInt16(offset, true) / 512;
      const py = data.getInt16(offset + 2, true) / 512;
      const pz = data.getInt16(offset + 4, true) / 512;
      const tone = data.getUint8(offset + 6) / 255;
      vertex(x + sign * px * scale, mode === 4 ? 0.012 : py * scale * height, z + pz * scale,
        mode, mode === 4 ? (tone > 0.53 ? 0.685 : 0.46) : tone * 0.93 + 0.046);
    }
    for (let j = 0; j < part.triangles * 3; j++, offset += 2) {
      const index = data.getUint16(offset, true);
      if (index >= part.vertices) throw Error('Bad ink index');
      indices.push(base + index);
    }
  }

  // The ground is at y=0 everywhere, including the bleed past the hard bounds.
  for (const z of [-110, 110]) for (const x of [-110, 110]) vertex(x, 0, z, 0);
  indices.push(0, 1, 2, 1, 3, 2);
  // The scroll folds back in the vertex program with the camera elevation.
  for (let i = 0; i <= 24; i++) {
    for (const h of [0, 1]) vertex((i - 12) * 1.7, h, 0, 2);
    const a = 4 + i * 2;
    if (i) indices.push(a - 2, a - 1, a, a, a - 1, a + 1);
  }
  // Leave clearance in front of the curved scroll for the long jetty.
  if (id === 1) place('bank', 1, 1.0, 4.65, 0.85);
  else if (id === 3 || id === 4) place('bank', 1, 0, 3.55);
  else place('bank', 1);
  const { left, right, north, south } = stage.bounds;
  for (const side of [-1, 1]) {
    const rim = side < 0 ? left : right;
    if (id === 1 || id === 4) {
      if (side < 0) place('tree', 1, -15, 2.4, 0.92);
      else place('rock', 1, 15.3, 3.8, 1.15);
      place('reed', 3, rim + side * 2.68, 0, 0.94, side);
      for (let j = 0; j < 6; j++) {
        const scale = 0.50 + (j % 3) * 0.16;
        place('rock', 3, rim + side * (scale * 3.44 + 0.05), north + 2 + 6.8 * j, scale, side);
      }
      place('tree', 3, rim + side * 3, side < 0 ? north + 7 : south - 7, 0.6, -side);
    } else if (id === 2) {
      place('post', 1, side * 8.2, 4.8);
      for (let z = north + 6; z < south; z += 7.2) place('lamp', 3, rim + side * 0.74, z);
    } else if (id === 3) {
      place('cane', 1, side * 10, 2.1, 1, -side);
      place('cane', 1, side * 15, 2.5, 0.78, side);
      place('rail', 3, rim + side * 0.29, -1.5, 1, side);
      for (let j = 0; j < 6; j++) {
        const z = north + 1 + (south - north - 2) * j / 5;
        place('cane', 3, rim + side * 1.8, z, j % 2 ? 0.95 : 0.71, -side);
        place('rock', 3, rim + side * 0.45, z, 0.81, side);
      }
    } else {
      for (let z = -14; z < 2; z += 7) place('lamp', 3, rim + side * 0.78, z);
      place('post', 3, rim + side * 0.89, -9.6, 0.83, side);
    }
  }
  if (id === 2) place('rail', 1);
  if (id === 5) {
    place('tower', 1);
    place('seal', 4, 0, -4.35, 0.55);
  }
  for (const box of stage.obstacles) {
    const x = (box.left + box.right) / 2, z = (box.north + box.south) / 2;
    place(id === 2 ? 'post' : 'lamp', 3, x, z,
      Math.min(box.right - box.left, box.south - box.north) / (id === 2 ? 2.2 : 1.6));
  }
  return utils.MeshUtils.createMesh({ positions, normals, indices, minPos: minimum, maxPos: maximum });
}

// A single transparent pass below the battle camera. Fixed capacity for
// hero + 24 enemies, ink reflections and rain. No per-frame node churn.
class Wash {
  private readonly capacity = 320;
  private readonly positions = new Float32Array(this.capacity * 12);
  private readonly normals = new Float32Array(this.capacity * 12);
  readonly mesh: Mesh;
  private count = 0;

  constructor() {
    const indices16 = new Uint16Array(this.capacity * 6);
    const uvs = new Float32Array(this.capacity * 8);
    for (let i = 0; i < this.capacity; i++) {
      const n = i * 4;
      indices16.set([n,n+1,n+2,n+2,n+1,n+3], i*6);
      uvs.set([-1,-1,1,-1,-1,1,1,1], i*8);
    }
    this.mesh = utils.MeshUtils.createDynamicMesh(0, {
      positions: this.positions, normals: this.normals, uvs, indices16, minPos: minimum, maxPos: maximum,
    }, undefined, { maxSubMeshes: 1, maxSubMeshVertices: this.capacity * 4, maxSubMeshIndices: indices16.length });
  }

  private quad(x: number, z: number, rx: number, rz: number, width: number, depth: number,
               kind: number, opacity: number, phase = 0, height = 0) {
    const start = this.count++ * 12;
    for (let i = 0; i < 4; i++) {
      const j = start + 3 * i;
      const a = i & 1 ? width : -width, b = i & 2 ? depth : -depth;
      this.positions[j] = x + rx * a - rz * b;
      this.positions[j + 1] = 0.006;
      this.positions[j + 2] = z + rz * a + rx * b;
      if (kind === 2) {
        const drift = i & 2 ? depth : 0;
        this.positions[j] = x + rx * (a + drift);
        this.positions[j + 1] = height + drift * 2;
        this.positions[j + 2] = z + rz * (a + drift);
      }
      this.normals[j] = kind;
      this.normals[j + 1] = opacity;
      this.normals[j + 2] = phase;
    }
  }

  draw(renderer: MeshRenderer, f: InkFrame, pose: Vec4, stage: number, detail: number) {
    this.count = 0;
    const rx = pose.w, rz = -pose.z, time = f.ms / 1000;
    const water = stage === 4;
    for (let i = -1; i < Math.min(f.enemies?.length ?? 0, 24); i++) {
      const unit = i === -1 ? undefined : f.enemies![i];
      if (unit && unit.hp <= 0) continue;
      const {x,z} = unit ? unit.pos : f.player;
      this.quad(x, z, rx, rz, 0.57, 0.38, 0, 0.38);
      if (water && detail) {
        this.quad(x - rz * 0.57, z + rx * 0.57, rx, rz, 0.43, 0.65, 3, 0.31, time * 5 + i);
        this.quad(x, z, rx, rz, 0.73, 0.62, 1, 0.31, time + i);
      }
    }
    if (water && detail) {
      const drops = detail === 2 ? 160 : 54;
      for (let i = 0; i < drops; i++) {
        const a = (i * 0.618034 % 1 - 0.5) * 16;
        const b = (i * 0.414214 % 1 - 0.6) * 21;
        const x = pose.x + rx*a - rz*b, z = pose.y + rz*a + rx*b;
        const phase = (i * 0.7393 + time * (1.6 + 0.017*(i%17))) % 1;
        this.quad(x, z, rx, rz, 0.008, 0.11 + (i%9)*0.021, 2, 0.46, 0, (1-phase)*6);
        if (i % 3 === 0) {
          const t = (i * 0.43 + time * 0.72) % 1, r = 0.08 + t * 0.58;
          this.quad(x, z, 1, 0, r, r, 1, 0.58*(1-t), time + i);
        }
      }
    }
    const sm = this.mesh.renderingSubMeshes[0];
    sm.vertexBuffers[0].update(this.positions.buffer);
    sm.vertexBuffers[1].update(this.normals.buffer);
    const ia = renderer.model!.subModels[0].inputAssembler;
    ia.indexCount = this.count * 6;
    ia.vertexCount = this.count * 4;
  }
}

/** One owner per battle camera. No control over battle timing, yaw or input. */
export class InkStageRenderer {
  private readonly root = new Node('InkStages');
  private readonly camera: Camera;
  private readonly ground: MeshRenderer;
  private readonly rain: MeshRenderer;
  private readonly originalLayer: number;
  private readonly originalClear: Camera['clearFlags'];
  private readonly pose = new Vec4();
  private readonly bank = new Vec4();
  private readonly pitch = new Vec4();
  private readonly bounds = new Vec4();
  private readonly webgl1 = director.root!.device.gfxAPI === gfx.API.WEBGL;
  private bundle?: AssetManager.Bundle;
  private effect?: EffectAsset;
  private atlas?: Texture2D;
  private material?: Material;
  private water?: Material;
  private wash?: Wash;
  private active?: Stage;
  private id = 0;
  private generation = 0;
  private retryStage?: number;
  private attempt = 0;
  private disposed = false;
  private pending: Promise<void> = Promise.resolve();
  private detail = this.webgl1 ? 0 : 2;

  constructor(private readonly battle: Camera, private readonly telemetry?: PerfTelemetry) {
    this.originalLayer = battle.visibility & LAYER;
    this.originalClear = battle.clearFlags;
    battle.visibility &= ~LAYER;
    // rc.1 ink warnings explicitly sit at clip.z = clip.w. Isolate the
    // landscape depth attachment from the actor/warning pass.
    battle.clearFlags = Camera.ClearFlag.DEPTH_ONLY;
    battle.node.scene!.addChild(this.root);
    const child = (name: string) => {
      const n = new Node(name);
      n.layer = LAYER;
      this.root.addChild(n);
      return n;
    };
    this.camera = child('Scroll camera').addComponent(Camera);
    this.camera.visibility = LAYER;
    this.camera.clearColor = new Color(221, 221, 221, 255);
    this.camera.clearFlags = Camera.ClearFlag.SOLID_COLOR;
    this.camera.projection = Camera.ProjectionType.PERSPECTIVE;
    this.camera.near = 0.12;
    this.camera.far = 200;
    this.ground = child('Stone and mist').addComponent(MeshRenderer);
    this.rain = child('Reflections').addComponent(MeshRenderer);
    this.ground.enabled = this.rain.enabled = false;
    this.follow();
  }

  get model() { return this.active?.model; }
  get quality() { return this.detail === 2 ? 'high' : this.detail === 1 ? 'medium' : 'low'; }
  setQuality(value: InkQuality, reduced = false) {
    this.detail = this.webgl1 || reduced ? 0 : value === 'high' ? 2 : value === 'medium' ? 1 : 0;
  }

  // Serialise loads. A late success can neither replace a newer map nor
  // resurrect a destroyed node. Failed loads leave the previous map intact.
  prepare(stage: Stage) {
    if (this.disposed) return Promise.reject(Error('InkStageRenderer disposed'));
    const token = ++this.generation;
    const job = this.pending.then(async () => {
      if (token !== this.generation) return;
      const stats = this.telemetry;
      if (!stats) return this.load(stage, token);
      const asset = stage.model;
      // An open mountains bundle alone says nothing about Stage03's texture or geometry.
      const warm = stage === this.active || !!(this.bundle?.get(asset, BufferAsset)
        && this.bundle.get(asset + '/texture', Texture2D));
      const attempt = this.retryStage === stage.number ? this.attempt + 1 : 1;
      this.retryStage = undefined;
      const current = () => token === this.generation && !this.disposed;
      try {
        await stats.measureLoad({
          name: BUNDLE, asset, stage: stage.number, cache: warm ? 'warm' : 'cold',
          attempt, network: stats.network(),
        }, () => this.load(stage, token), current);
      } catch (error) {
        if (current()) {
          this.retryStage = stage.number;
          this.attempt = attempt;
        }
        throw error;
      }
    });
    this.pending = job.catch(() => {});
    return job;
  }

  private async load(stage: Stage, token: number) {
    if (token !== this.generation || stage === this.active) return;
    if (!/^Stage0[1-5]$/.test(stage.model)) throw Error('Unknown landscape ' + stage.model);
    const id = Number(stage.model.slice(-1));
    const bundle = this.bundle ?? await openBundle();
    if (this.disposed) { assetManager.removeBundle(bundle); return; }
    this.bundle = bundle;
    if (token !== this.generation) return;
    if (!this.effect) {
      const effect = await acquire(bundle, 'Mountains', EffectAsset);
      if (this.disposed) { effect.decRef(); return; }
      this.effect = effect;
    }
    if (token !== this.generation) return;
    const atlas = await acquire(bundle, stage.model + '/texture', Texture2D);
    let mesh: Mesh | undefined;
    try {
      if (token !== this.generation) return;
      const binary = await acquire(bundle, stage.model, BufferAsset);
      try {
        if (token !== this.generation) return;
        mesh = build(stage, id, binary.buffer());
      } finally { binary.decRef(); }

      if (!this.material) this.material = this.pass(0, this.ground);
      if (!this.water) this.water = this.pass(1, this.rain);
      if (!this.wash) {
        this.wash = new Wash();
        this.rain.enabled = true;
        this.rain.mesh = this.wash.mesh;
      }
      this.unload();
      // 3.8.7 skips _updateModels on disabled renderers.
      this.ground.enabled = true;
      this.ground.mesh = mesh;
      const b = stage.bounds;
      this.bounds.set(b.left, b.north, b.right, b.south);
      this.material.setProperty('bounds', this.bounds);
      this.material.setProperty('scrollMap', atlas);
      this.active = stage;
      this.id = id;
      this.atlas = atlas;
      mesh = undefined;
      this.update({ ms: 0, player: stage.start });
    } finally {
      if (this.active !== stage) atlas.decRef();
      mesh?.destroy();
    }
  }

  private pass(technique: number, renderer: MeshRenderer) {
    const mat = new Material();
    mat.initialize({ effectAsset: this.effect!, technique });
    if (!mat.passes[0]?.tryCompile() || !mat.passes[0].getShaderVariant()) {
      mat.destroy();
      throw Error('Mountains shader ' + technique);
    }
    renderer.setSharedMaterial(mat, 0);
    return mat;
  }

  /** Call after lookAt, including on a paused turn. Read the actual lens, so
   * a 45-degree input turn and interpolated yaw use the same transformation. */
  follow(ms = 0) {
    const c = this.camera, battle = this.battle;
    if (battle.projection !== Camera.ProjectionType.PERSPECTIVE || battle.fovAxis !== 0) {
      throw Error('Ink stages require a vertical perspective lens');
    }
    if (c.priority !== battle.priority - 1) c.priority = battle.priority - 1;
    if (c.fov !== battle.fov) c.fov = battle.fov;
    if (c.targetTexture !== battle.targetTexture) c.targetTexture = battle.targetTexture;
    if (!c.rect.equals(battle.rect)) c.rect = battle.rect.clone();
    const eye = battle.node.worldPosition, dir = battle.node.forward;
    c.node.setWorldPosition(eye);
    c.node.setWorldRotation(battle.node.worldRotation);
    if (!this.active || !this.material) return;
    const sin = -dir.y, cos = Math.hypot(dir.x, dir.z);
    if (sin < 0.1 || cos < 0.1 || eye.y <= 0) throw Error('Camera must look down at the stage');
    const distance = eye.y / sin, bx = -dir.x / cos, bz = -dir.z / cos;
    const x = eye.x + distance * dir.x, z = eye.z + distance * dir.z;
    this.pose.set(x, z, bx, bz);
    const tan = Math.tan(c.fov * Math.PI / 360);
    // Intersect the Y=0 ray at the foot of the scroll. Its horizontal span
    // is 34 model metres in a 9:16 safe portrait. A small pan gives parallax.
    const rise = 0.355 * tan;
    const ahead = distance * rise / (sin - cos * rise);
    const scale = (distance + cos * ahead) * tan * 1.125 / 34;
    const offset = -1.42 * Math.tanh((x * bz - z * bx) * 0.07) - 0.73 * bx;
    this.bank.set(ahead, scale, offset, (ms % 60000) * 0.001);
    this.pitch.set(sin, cos, this.id, this.detail);
    this.material.setProperty('frame', this.pose);
    this.material.setProperty('bank', this.bank);
    this.material.setProperty('pitch', this.pitch);
  }

  update(f: InkFrame) {
    this.follow(f.ms);
    if (!this.active || !this.wash) return;
    this.rain.enabled = true;
    this.wash.draw(this.rain, f, this.pose, this.id, this.detail);
  }

  private unload() {
    const mesh = this.ground.mesh;
    this.ground.mesh = null;
    this.ground.enabled = this.rain.enabled = false;
    mesh?.destroy();
    if (this.atlas) {
      this.material?.setProperty('scrollMap', null);
      this.atlas.decRef();
      this.atlas = undefined;
    }
    this.active = undefined;
  }

  /** Cancel loading and free level data. Shared shader/stream stay warm. */
  release() {
    if (this.disposed) return;
    this.generation++;
    this.retryStage = undefined;
    this.unload();
  }

  dispose() {
    if (this.disposed) return;
    this.release();
    this.disposed = true;
    if (this.battle.isValid) {
      this.battle.visibility |= this.originalLayer;
      this.battle.clearFlags = this.originalClear;
    }
    this.rain.mesh = null;
    this.ground.setSharedMaterial(null, 0);
    this.rain.setSharedMaterial(null, 0);
    this.wash?.mesh.destroy();
    this.material?.destroy();
    this.water?.destroy();
    this.effect?.decRef();
    if (this.bundle) assetManager.removeBundle(this.bundle);
    this.root.active = false;
    this.root.destroy();
  }
}
