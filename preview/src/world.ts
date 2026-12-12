import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { CourtyardRun } from '../../game/controls.ts';
import { ELEVATION, HEIGHT, METRE, WIDTH } from '../../game/field.ts';
import type { Point } from '../../game/field.ts';
import { landscape } from '../../game/scenery.ts';
import { atlasMotion, castOnScreen, heroPose } from '../../game/pose.ts';
import type { Pose } from '../../game/pose.ts';
import { FIRST_VOLUME, isAtlasEnemy } from '../../game/waves.ts';
import type { AtlasEnemy, ClassicEnemy, EnemyKind } from '../../game/waves.ts';
import type { Enemy } from '../../game/battle.ts';
import { carve } from '../../enemy-atlas/assets/Atlas/Actor.ts';
import type { Ink } from '../../enemy-atlas/assets/Atlas/Ink.ts';

const color = (value: number) => new T.MeshBasicMaterial({ color: value });
const ink = color(0x28302f);
const dark = color(0x464b47);
const bone = color(0xcfd1c5);
const shade = color(0x7f8882);
const scarf = color(0xa0372c);
const silver = color(0xdfded1);

function shape(parent: T.Object3D, geometry: T.BufferGeometry, mat: T.Material, x: number, y: number, z: number) {
  const mesh = new T.Mesh(geometry, mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function placeholder(hero: boolean, kind: EnemyKind = 'soldier') {
  const group = new T.Group();
  shape(group, new T.CylinderGeometry(0.37, 0.53, 0.58, 7), hero ? ink : dark, 0, 0.84, 0);
  shape(group, new T.SphereGeometry(0.26, 10, 7), hero ? shade : bone, 0, 1.24, 0);
  if (hero) {
    shape(group, new T.ConeGeometry(0.53, 0.3, 10), dark, 0, 1.51, 0);
    shape(group, new T.BoxGeometry(0.5, 0.17, 0.45), scarf, 0, 1.08, -0.07);
    shape(group, new T.BoxGeometry(0.12, 0.09, 0.55), scarf, 0.18, 1.09, -0.44);
  }
  if (kind === 'general') {
    shape(group, new T.BoxGeometry(1.2, 0.3, 0.57), ink, 0, 0.99, 0);
    for (const x of [-0.29, 0.29]) shape(group, new T.ConeGeometry(0.13, 0.65, 5), dark, x, 1.52, 0);
  }
  for (const [side, sign] of [['Right', -1], ['Left', 1]] as const) {
    const leg = new T.Group();
    leg.name = side + 'Leg';
    leg.position.set(sign * 0.19, 0.61, 0);
    group.add(leg);
    shape(leg, new T.CylinderGeometry(0.115, 0.07, 0.51, 5), hero ? dark : bone, 0, -0.26, 0);
  }
  const arm = new T.Group();
  arm.name = 'RightArm';
  arm.position.set(-0.31, 1, 0);
  group.add(arm);
  shape(arm, new T.CylinderGeometry(0.09, 0.07, 0.47, 6), hero ? shade : bone, 0, -0.19, 0);
  if (kind === 'spear') {
    shape(arm, new T.CylinderGeometry(0.037, 0.037, 2.45, 6), ink, 0, -0.35, 0.52).rotation.x = Math.PI / 2;
    shape(arm, new T.ConeGeometry(0.14, 0.43, 4), silver, 0, -0.35, 1.78).rotation.x = Math.PI / 2;
  } else {
    shape(arm, new T.BoxGeometry(0.08, 0.06, kind === 'general' ? 1.27 : 0.67), silver, 0, -0.39, 0.28);
  }
  return group;
}

function placeholderShore() {
  const group = new T.Group();
  shape(group, new T.BoxGeometry(36, 0.1, 60), color(0x85908c), 0, -0.08, 0);
  shape(group, new T.BoxGeometry(20, 0.11, 42), color(0xc4c7b9), 0, -0.065, -5);
  for (let i = 0; i < 80; i++) {
    const side = i % 2 ? -1 : 1;
    const x = side * (10.4 + (i % 7) * 0.19);
    const z = i * 0.73 - 29;
    const streak = shape(group, new T.BoxGeometry(0.24 + i % 4 * 0.12, 0.02, 1.6), i % 3 ? bone : shade, x, 0, z);
    streak.rotation.y = Math.sin(i * 3.9) * 0.46;
  }
  for (let i = 0; i < 190; i++) {
    const x = Math.sin(i * 31.7) * 9.8, z = Math.cos(i * 73.23) * 20 - 5;
    shape(group, new T.PlaneGeometry(0.05 + (i % 4) * 0.11, 0.025), i % 3 ? bone : shade, x, 0.003, z).rotation.x = -Math.PI / 2;
  }
  for (let i = 0; i < 18; i++) {
    shape(group, new T.BoxGeometry(2.85, 0.16, 0.26), dark, 12, 0.33, -14 - i * 0.29);
  }
  for (const x of [10.8, 13.2]) for (const z of [-14, -16.3, -18.6]) {
    shape(group, new T.CylinderGeometry(0.105, 0.13, 1.17, 6), ink, x, 0.5, z);
  }
  return group;
}

function placeholderStage(number: number) {
  if (number === 1) return placeholderShore();
  const group = new T.Group();
  const hues = [0, 0, 0xb7b9aa, 0xbcc4ad, 0xa6b8b2, 0xb9b7ac];
  shape(group, new T.BoxGeometry(36, 0.12, 60), shade, 0, -0.1, 0);
  shape(group, new T.BoxGeometry(26, 0.12, 45), color(hues[number]), 0, -0.08, -2);
  if (number === 2 || number === 5) {
    for (const x of (number === 2 ? [-11.48, 11.48] : [0])) {
      const z = number === 2 ? -21.46 : -23;
      const roof = number === 2 ? 3.2 : 7.6;
      for (const side of [-1, 1]) for (const depth of [-1, 1]) {
        shape(group, new T.BoxGeometry(0.32, 2.6, 0.32), ink, x + side * roof * 0.43, 1.3, z + depth * 1.6);
      }
      shape(group, new T.CylinderGeometry(roof * 0.55, roof, 0.82, 4), dark, x, 2.85, z).rotation.y = Math.PI / 4;
    }
  }
  if (number === 3) {
    shape(group, new T.BoxGeometry(4.4, 0.04, 53), bone, 0, -0.003, -3);
    for (let i = 0; i < 26; i++) {
      const x = (i % 2 ? 1 : -1) * (11.8 + (i % 4) * 0.57);
      shape(group, new T.CylinderGeometry(0.095, 0.13, 3.25 + i % 4 * 0.39, 6), dark, x, 1.65, i * 1.8 - 25);
    }
  }
  if (number === 4) {
    shape(group, new T.BoxGeometry(7.5, 6.8, 0.5), silver, 4.5, 3.3, -22.5);
    for (let i = 0; i < 24; i++) {
      shape(group, new T.BoxGeometry(0.8 + i % 3, 0.015, 0.09), bone, 7 * Math.sin(i * 3.1), 0.015, i * 1.45 - 19);
    }
  }
  if (number === 5) {
    shape(group, new T.RingGeometry(1.9, 2.1, 36), dark, 0, 0.02, -8.6).rotation.x = -Math.PI / 2;
  }
  return group;
}

type Unit = { kind: EnemyKind; object: T.Group; right?: T.Object3D; left?: T.Object3D;
  arm?: T.Object3D; cloth?: T.Object3D; off?: T.Object3D; size?: number; animate?: (enemy: Enemy, ms: number) => void };
function makeUnit(model: T.Group, scale: number, kind: EnemyKind = 'soldier'): Unit {
  const object = model.clone(true);
  object.scale.setScalar(scale);
  const get = (name: string) => object.getObjectByName(name);
  const arm = get('RightArm'), carried = get('Sabre') ?? get('Rust') ?? get('Standard') ?? get('MoonEdge');
  if (arm && carried) arm.attach(carried);
  return { kind, object, size:scale, right:get('RightLeg'), left:get('LeftLeg'),
    arm, off:get('LeftArm'), cloth:get('Scarf') ?? get('Cape') };
}

function pose(unit: Unit, point: Point, facing: Point, m: Pose) {
  unit.object.position.set(point.x, m.lift, point.z);
  unit.object.scale.setScalar((unit.size ?? 1) * m.scale);
  unit.object.rotation.set(m.tilt, Math.atan2(facing.x, facing.z) + m.twist, m.lean, 'YXZ');
  unit.left?.rotation.set(m.leg,-m.twist*0.47,0);
  unit.right?.rotation.set(-m.leg,-m.twist*0.47,0);
  unit.arm?.rotation.set(m.arm,m.yaw,-m.lean,'YXZ');
  unit.off?.rotation.set(m.left,-m.yaw*0.42,m.lean*0.56);
  unit.cloth?.rotation.set(-m.cloth*0.31,m.cloth-m.twist*0.48,m.lean*0.44);
}

export async function makeWorld(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setClearColor(0xb9c0b9);
  const scene = new T.Scene(), terrain = new T.Scene();
  const paper = document.createElement('canvas');
  paper.width = WIDTH*2; paper.height = HEIGHT*2;
  const ctx = paper.getContext('2d')!;
  ctx.scale(2,2); ctx.lineJoin = 'round';
  const washMap = new T.CanvasTexture(paper);
  washMap.colorSpace = T.SRGBColorSpace;
  washMap.generateMipmaps = false;
  washMap.minFilter = T.LinearFilter;
  const layer = new T.Scene(), lens = new T.OrthographicCamera(-1,1,1,-1,0,2);
  lens.position.z = 1;
  layer.add(new T.Mesh(new T.PlaneGeometry(2,2),new T.MeshBasicMaterial({map:washMap,transparent:true})));
  renderer.autoClear = false;
  const camera = new T.OrthographicCamera(-WIDTH / METRE / 2, WIDTH / METRE / 2, HEIGHT / METRE / 2, -HEIGHT / METRE / 2, 0.03, 130);
  const grounds = new Map<string, T.Group>();
  let heroModel = placeholder(true);
  const models: Record<ClassicEnemy, T.Group> = {
    soldier: placeholder(false), spear: placeholder(false, 'spear'), general: placeholder(false, 'general'),
  };
  let source = 'placeholder';
  const base = new URL('models/', document.baseURI);
  const modelNames = [...FIRST_VOLUME.map(stage => stage.model), 'Wayfarer', 'Skull', 'Sentinel', 'Marshal'];
  try {
    const manifest = await fetch(new URL('courtyard.json', base));
    const { assets } = await manifest.json();
    if (!Array.isArray(assets) || !modelNames.every(name => assets.includes(name + '.glb'))) {
      throw new Error('No complete local asset manifest');
    }
    const loader = new GLTFLoader();
    const loaded = await Promise.all(modelNames.map(name =>
      loader.loadAsync(new URL(name + '.glb', base).href)));
    FIRST_VOLUME.forEach((stage, i) => grounds.set(stage.model, loaded[i].scene));
    [heroModel, models.soldier, models.spear, models.general] = loaded.slice(FIRST_VOLUME.length).map(gltf => gltf.scene);
    source = 'v2.2.0';
  } catch {
    for (const stage of FIRST_VOLUME) grounds.set(stage.model, placeholderStage(stage.number));
  }
  const scale = source === 'v2.2.0' ? { soldier: 0.79, spear: 1.063, general: 1.02 }
    : { soldier: 0.79, spear: 1.22, general: 1.63 };
  let visibleGround: T.Group | undefined;
  const hero = makeUnit(heroModel, 0.68 * 1.29);
  scene.add(hero.object);
  const enemies = new Map<number, Unit>();
  const pool = new Map<EnemyKind, Unit[]>();
  const actors = new Map<AtlasEnemy, ReturnType<typeof carve>>();
  const meshes = new Map<Ink, T.BufferGeometry>();
  const wash = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });
  let previous: CourtyardRun['battle'] | null = null;
  let width = 0, height = 0;

  function createUnit(kind: EnemyKind): Unit {
    if (!isAtlasEnemy(kind)) return makeUnit(models[kind], scale[kind] * (kind === 'soldier' ? 1.09 : 1), kind);
    const actor = actors.get(kind) ?? carve(kind);
    actors.set(kind, actor);
    const object = new T.Group();
    return { kind, object, animate(enemy, ms) {
      const parts = actor.sample(atlasMotion(enemy, kind, ms));
      for (const [i, { mesh, transform }] of parts.entries()) {
        let geometry = meshes.get(mesh);
        if (!geometry) {
          geometry = new T.BufferGeometry();
          geometry.setAttribute('position', new T.Float32BufferAttribute(mesh.positions, 3));
          geometry.setAttribute('color', new T.Float32BufferAttribute(mesh.colors, 4));
          geometry.setIndex(mesh.indices);
          meshes.set(mesh, geometry);
        }
        const part = (object.children[i] as T.Mesh | undefined) ?? new T.Mesh(geometry, wash);
        if (!part.parent) object.add(part);
        part.geometry = geometry;
        part.position.set(...transform.p);
        part.quaternion.set(...transform.q);
        part.scale.set(...transform.s);
        part.visible = true;
      }
      for (const unused of object.children.slice(parts.length)) unused.visible = false;
    } };
  }

  return {
    source,
    draw(run: CourtyardRun) {
      const pxWidth = Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 2));
      const pxHeight = Math.round(canvas.clientHeight * Math.min(devicePixelRatio, 2));
      if (width !== pxWidth || height !== pxHeight) {
        width = pxWidth;
        height = pxHeight;
        renderer.setSize(width, height, false);
      }
      const b = run.battle;
      if (previous !== b) {
        if (visibleGround) terrain.remove(visibleGround);
        visibleGround = grounds.get(b.stage.model);
        if (visibleGround) terrain.add(visibleGround);
      }
      const back = run.camera.back;
      const focus = run.camera.focus;
      camera.position.set(focus.x + back.x * Math.cos(ELEVATION) * 38,
        Math.sin(ELEVATION) * 38, focus.z + back.z * Math.cos(ELEVATION) * 38);
      camera.lookAt(focus.x, 0, focus.z);
      const motion = heroPose(b,run.swipe);
      pose(hero,b.player,motion.facing,motion);
      const cast = castOnScreen(b,run.reducedEffects);
      const visible = new Set(cast.map(item=>item.enemy.id));

      for (const [id, enemy] of enemies) {
        if (previous !== b || !visible.has(id)) {
          scene.remove(enemy.object);
          const group = pool.get(enemy.kind) ?? [];
          group.push(enemy);
          pool.set(enemy.kind, group);
          enemies.delete(id);
        }
      }
      previous = b;
      for (const { enemy:e, pos, pose:stance } of cast) {
        let enemy = enemies.get(e.id);
        if (!enemy) {
          enemy = pool.get(e.kind)?.pop() ?? createUnit(e.kind);
          enemies.set(e.id, enemy);
          scene.add(enemy.object);
        }
        if (enemy.animate) {
          enemy.animate(e, b.ms);
          stance.twist = 0;
          if (e.hp) stance.tilt = 0;
        }
        pose(enemy,pos,e.facing,stance);
      }
      ctx.clearRect(0,0,WIDTH,HEIGHT);
      landscape({
        rect({x,y,w,h},color,r=0) {
          ctx.fillStyle=color; ctx.beginPath(); ctx.roundRect(x,y,w,h,r); ctx.fill();
        },
        path(points,color,width) {
          ctx.strokeStyle=color; ctx.lineWidth=width; ctx.beginPath();
          for(const point of points) ctx.lineTo(point.x,point.y);
          ctx.stroke();
        },
        polygon(points,color) {
          ctx.fillStyle=color; ctx.beginPath();
          for (const point of points) ctx.lineTo(point.x,point.y);
          ctx.closePath(); ctx.fill();
        },
        text() {},
      },run);
      washMap.needsUpdate = true;
      renderer.clear();
      renderer.render(terrain,camera);
      renderer.clearDepth();
      renderer.render(layer,lens);
      renderer.clearDepth();
      renderer.render(scene, camera);
    },
  };
}
