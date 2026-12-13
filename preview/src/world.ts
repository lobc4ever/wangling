import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { CourtyardRun } from '../../game/controls.ts';
import { ELEVATION, HEIGHT, METRE, WIDTH } from '../../game/field.ts';
import type { Point } from '../../game/field.ts';
import { modelWash, presentation, Wayfarer } from '../../game/wayfarer.ts';
import { trailingInk } from '../../game/brush.ts';
import { Wake,stamps } from '../../game/wake.ts';
import { InkParticles } from '../../game/ink-particles.ts';
import { groundArt, sheet } from '../../game/terrain.ts';
import { landscape } from '../../game/scenery.ts';
import { atlasMotion, castOnScreen } from '../../game/pose.ts';
import type { Pose } from '../../game/pose.ts';
import { isAtlasEnemy } from '../../game/waves.ts';
import type { AtlasEnemy, ClassicEnemy, EnemyKind } from '../../game/waves.ts';
import type { Enemy } from '../../game/battle.ts';
import { carve } from '../../enemy-atlas/assets/Atlas/Actor.ts';
import type { Ink, Part } from '../../enemy-atlas/assets/Atlas/Ink.ts';

const color = (value: number) => new T.MeshBasicMaterial({ color: value });
const ink = color(0x28302f);
const dark = color(0x464b47);
const bone = color(0xcfd1c5);
const silver = color(0xdfded1);

function shape(parent: T.Object3D, geometry: T.BufferGeometry, mat: T.Material, x: number, y: number, z: number) {
  const mesh = new T.Mesh(geometry, mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function placeholder(kind: EnemyKind = 'soldier') {
  const group = new T.Group();
  shape(group, new T.CylinderGeometry(0.37, 0.53, 0.58, 7), dark, 0, 0.84, 0);
  shape(group, new T.SphereGeometry(0.26, 10, 7), bone, 0, 1.24, 0);
  if (kind === 'general') {
    shape(group, new T.BoxGeometry(1.2, 0.3, 0.57), ink, 0, 0.99, 0);
    for (const x of [-0.29, 0.29]) shape(group, new T.ConeGeometry(0.13, 0.65, 5), dark, x, 1.52, 0);
  }
  for (const [side, sign] of [['Right', -1], ['Left', 1]] as const) {
    const leg = new T.Group();
    leg.name = side + 'Leg';
    leg.position.set(sign * 0.19, 0.61, 0);
    group.add(leg);
    shape(leg, new T.CylinderGeometry(0.115, 0.07, 0.51, 5), bone, 0, -0.26, 0);
  }
  const arm = new T.Group();
  arm.name = 'RightArm';
  arm.position.set(-0.31, 1, 0);
  group.add(arm);
  shape(arm, new T.CylinderGeometry(0.09, 0.07, 0.47, 6), bone, 0, -0.19, 0);
  if (kind === 'spear') {
    shape(arm, new T.CylinderGeometry(0.037, 0.037, 2.45, 6), ink, 0, -0.35, 0.52).rotation.x = Math.PI / 2;
    shape(arm, new T.ConeGeometry(0.14, 0.43, 4), silver, 0, -0.35, 1.78).rotation.x = Math.PI / 2;
  } else {
    shape(arm, new T.BoxGeometry(0.08, 0.06, kind === 'general' ? 1.27 : 0.67), silver, 0, -0.39, 0.28);
  }
  return group;
}

type Unit = { kind: EnemyKind; object: T.Group; right?: T.Object3D; left?: T.Object3D;
  arm?: T.Object3D; cloth?: T.Object3D; off?: T.Object3D; size?: number; animate?: (enemy: Enemy, ms: number) => void };
function makeUnit(model: T.Group, scale: number, kind: EnemyKind = 'soldier'): Unit {
  const object = model.clone(true);
  object.scale.setScalar(scale);
  const get = (name: string) => object.getObjectByName(name);
  const arm = get('RightArm'), carried = get('Rust') ?? get('Standard') ?? get('MoonEdge');
  if (arm && carried) arm.attach(carried);
  return { kind, object, size:scale, right:get('RightLeg'), left:get('LeftLeg'),
    arm, off:get('LeftArm'), cloth:get('Cape') };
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
  renderer.setClearColor(sheet.mist);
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
  const terrainCanvas=document.createElement('canvas');
  const map=new T.CanvasTexture(terrainCanvas);
  map.colorSpace=T.SRGBColorSpace;
  map.generateMipmaps=false;
  map.minFilter=T.LinearFilter;
  const surface=new T.Mesh(new T.PlaneGeometry(sheet.width,sheet.height),new T.MeshBasicMaterial({map}));
  surface.rotation.x=-Math.PI/2;
  surface.position.z=sheet.z;
  terrain.add(surface);
  const models: Record<ClassicEnemy, T.Group> = {
    soldier: placeholder(), spear: placeholder('spear'), general: placeholder('general'),
  };
  let source = 'placeholder';
  const base = new URL('models/', document.baseURI);
  const modelNames = ['Skull', 'Sentinel', 'Marshal'];
  if (location.protocol !== 'file:') try {
    const manifest = await fetch(new URL('courtyard.json', base));
    const { assets } = await manifest.json();
    if (!Array.isArray(assets) || !modelNames.every(name => assets.includes(name + '.glb'))) {
      throw new Error('No complete local asset manifest');
    }
    const loader = new GLTFLoader();
    const loaded = await Promise.all(modelNames.map(name =>
      loader.loadAsync(new URL(name + '.glb', base).href)));
    [models.soldier, models.spear, models.general] = loaded.map(gltf => gltf.scene);
    source = 'v2.2.0';
  } catch {
    // Public preview uses the same ground and articulated hero with stand-in enemies.
  }
  const scale = source === 'v2.2.0' ? { soldier: 0.79, spear: 1.063, general: 1.02 }
    : { soldier: 0.79, spear: 1.22, general: 1.63 };
  let visibleGround = '';
  const hero = new Wayfarer(), player = new T.Group(), bloom=new T.Group();
  const particles = new InkParticles();
  const wake=new Wake(), band=new T.BufferGeometry();
  const xyz=new T.BufferAttribute(wake.positions,3).setUsage(T.DynamicDrawUsage);
  const rgba=new T.BufferAttribute(wake.colors,4).setUsage(T.DynamicDrawUsage);
  const order=new T.BufferAttribute(wake.indices16,1).setUsage(T.DynamicDrawUsage);
  band.setAttribute('position',xyz);band.setAttribute('color',rgba);band.setIndex(order);
  const shade=new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,side:T.DoubleSide});
  shade.forceSinglePass=true;
  const ribbon=new T.Mesh(band,shade);
  ribbon.frustumCulled=false;ribbon.renderOrder=-1;
  scene.add(player,bloom,ribbon);
  const enemies = new Map<number, Unit>();
  const pool = new Map<EnemyKind, Unit[]>();
  const actors = new Map<AtlasEnemy, ReturnType<typeof carve>>();
  const meshes = new Map<Ink, T.BufferGeometry>();
  const wash = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });
  const wet = new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,transparent:true,depthWrite:false});
  wet.forceSinglePass=true;
  let previous: CourtyardRun['battle'] | null = null;
  let width = 0, height = 0;

  function drawParts(object:T.Group, parts:Part[]) {
    for (const [i, { mesh, transform }] of parts.entries()) {
      let geometry = meshes.get(mesh);
      if (!geometry) {
        geometry = new T.BufferGeometry();
        geometry.setAttribute('position', new T.Float32BufferAttribute(mesh.positions, 3));
        geometry.setAttribute('color', new T.Float32BufferAttribute(mesh.colors, 4));
        geometry.setIndex(mesh.indices);
        meshes.set(mesh, geometry);
      }
      const part = (object.children[i] as T.Mesh | undefined) ?? new T.Mesh(geometry, object===bloom?wet:wash);
      if (!part.parent) object.add(part);
      part.geometry = geometry;
      part.position.set(...transform.p);
      part.quaternion.set(...transform.q);
      part.scale.set(...transform.s);
      part.visible = true;
    }
    for (const unused of object.children.slice(parts.length)) unused.visible = false;
  }

  function createUnit(kind: EnemyKind): Unit {
    if (!isAtlasEnemy(kind)) return makeUnit(models[kind], scale[kind] * (kind === 'soldier' ? 1.09 : 1), kind);
    const actor = actors.get(kind) ?? carve(kind);
    actors.set(kind, actor);
    const object = new T.Group();
    return { kind, object, animate(enemy, ms) {
      const parts = actor.sample(atlasMotion(enemy, kind, ms));
      drawParts(object,parts);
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
        const detail=Math.min(6,Math.max(2,Math.ceil(width/WIDTH)));
        if(paper.width!==WIDTH*detail) {
          washMap.dispose();
          paper.width=WIDTH*detail;
          paper.height=HEIGHT*detail;
          ctx.scale(detail,detail);
          ctx.lineJoin='round';
        }
      }
      const b = run.battle;
      if (visibleGround !== b.stage.model) {
        visibleGround=b.stage.model;
        groundArt(terrainCanvas,b.stage);
        map.needsUpdate=true;
      }
      const back = run.camera.back;
      const focus = run.camera.focus;
      camera.position.set(focus.x + back.x * Math.cos(ELEVATION) * 38,
        Math.sin(ELEVATION) * 38, focus.z + back.z * Math.cos(ELEVATION) * 38);
      camera.lookAt(focus.x, 0, focus.z);
      const view=presentation(b.player,run.camera.yaw);
      const body=view.parts(hero.sample(b,run.swipe,run.camera.yaw));
      const front=view.front(body);
      drawParts(player,front);
      drawParts(bloom,run.reducedEffects||run.ink!=='high'?[]:modelWash(front));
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
      const paint: import('../../game/overlay.ts').Painting = {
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
      };
      landscape(paint,run);
      stamps(paint,run);
      wake.update(run);
      ribbon.visible=wake.indices.length>0;
      if(ribbon.visible) {
        band.setDrawRange(0,wake.indices.length);
        xyz.needsUpdate=rgba.needsUpdate=order.needsUpdate=true;
      }
      particles.update(run,body,hero.history[0]);
      particles.paint(paint,run.camera);
      trailingInk(paint,run,hero.history);
      washMap.needsUpdate = true;
      renderer.clear();
      renderer.render(terrain,camera);
      renderer.clearDepth();
      renderer.render(layer,lens);
      renderer.clearDepth();
      renderer.render(scene, camera);
      return body;
    },
  };
}
