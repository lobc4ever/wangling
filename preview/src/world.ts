import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { CourtyardRun } from '../../game/controls.ts';
import { ELEVATION, HEIGHT, METRE, WIDTH } from '../../game/field.ts';
import type { Point } from '../../game/field.ts';
import { enemyPose, heroPose } from '../../game/pose.ts';
import type { Pose } from '../../game/pose.ts';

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

function placeholder(hero: boolean) {
  const group = new T.Group();
  shape(group, new T.CylinderGeometry(0.37, 0.53, 0.58, 7), hero ? ink : dark, 0, 0.84, 0);
  shape(group, new T.SphereGeometry(0.26, 10, 7), hero ? shade : bone, 0, 1.24, 0);
  if (hero) {
    shape(group, new T.ConeGeometry(0.53, 0.3, 10), dark, 0, 1.51, 0);
    shape(group, new T.BoxGeometry(0.5, 0.17, 0.45), scarf, 0, 1.08, -0.07);
    shape(group, new T.BoxGeometry(0.12, 0.09, 0.55), scarf, 0.18, 1.09, -0.44);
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
  shape(arm, new T.BoxGeometry(0.08, 0.06, 0.67), silver, 0, -0.39, 0.28);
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

type Unit = { object: T.Group; right?: T.Object3D; left?: T.Object3D; arm?: T.Object3D; saber?: T.Object3D };
function makeUnit(model: T.Group, scale: number): Unit {
  const object = model.clone(true);
  object.scale.setScalar(scale);
  return { object, right: object.getObjectByName('RightLeg'), left: object.getObjectByName('LeftLeg'),
    arm: object.getObjectByName('RightArm'), saber: object.getObjectByName('Sabre') };
}

function pose(unit: Unit, point: Point, facing: Point, motion: Pose) {
  unit.object.position.set(point.x, 0, point.z);
  unit.object.rotation.set(motion.tilt, Math.atan2(facing.x, facing.z), 0, 'YXZ');
  if (unit.left) unit.left.rotation.x = motion.leg;
  if (unit.right) unit.right.rotation.x = -motion.leg;
  if (unit.arm) {
    unit.arm.rotation.x = motion.arm;
    unit.arm.rotation.y = motion.yaw;
  }
  if (unit.saber) {
    unit.saber.rotation.x = motion.arm * 0.48;
    unit.saber.rotation.y = motion.yaw;
  }
}

export async function makeWorld(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setClearColor(0xb9c0b9);
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-WIDTH / METRE / 2, WIDTH / METRE / 2, HEIGHT / METRE / 2, -HEIGHT / METRE / 2, 0.03, 130);
  let stage: T.Object3D;
  let heroModel: T.Group;
  let skullModel: T.Group;
  let source = 'placeholder';
  const base = new URL('models/', document.baseURI);
  try {
    const ready = await fetch(new URL('courtyard.json', base));
    if (!(await ready.json()).assets) throw new Error('No local asset manifest');
    const loader = new GLTFLoader();
    const [ground, hero, skull] = await Promise.all(['Stage01', 'Wayfarer', 'Skull'].map(name =>
      loader.loadAsync(new URL(name + '.glb', base).href)));
    stage = ground.scene;
    stage.name = 'Stage01';
    heroModel = hero.scene;
    skullModel = skull.scene;
    source = 'v2.2.0';
  } catch {
    stage = placeholderShore();
    heroModel = placeholder(true);
    skullModel = placeholder(false);
  }
  scene.add(stage);
  const hero = makeUnit(heroModel, 0.68);
  scene.add(hero.object);
  const enemies = new Map<number, Unit>();
  const pool: Unit[] = [];
  let previous: CourtyardRun['battle'] | null = null;
  let width = 0, height = 0;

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
      const back = run.camera.back;
      const focus = run.camera.focus;
      camera.position.set(focus.x + back.x * Math.cos(ELEVATION) * 38,
        Math.sin(ELEVATION) * 38, focus.z + back.z * Math.cos(ELEVATION) * 38);
      camera.lookAt(focus.x, 0, focus.z);
      pose(hero, b.player, b.facing, heroPose(b));

      for (const [id, enemy] of enemies) {
        if (previous !== b || !b.enemies.some(e => e.id === id)) {
          scene.remove(enemy.object);
          pool.push(enemy);
          enemies.delete(id);
        }
      }
      previous = b;
      for (const e of b.enemies) {
        let enemy = enemies.get(e.id);
        if (!enemy) {
          enemy = pool.pop() ?? makeUnit(skullModel, 0.79);
          enemies.set(e.id, enemy);
          scene.add(enemy.object);
        }
        pose(enemy, e.pos, e.facing, enemyPose(e, b.ms));
      }
      renderer.render(scene, camera);
    },
  };
}
