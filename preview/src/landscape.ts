/// <reference types="vite/client" />
import * as T from 'three';
import effect from '../../assets/InkStages/Mountains.effect?raw';
import { buildLandscape } from '../../game/stage-landscape.ts';
import { castLandscape, SHADOW_SIZE, SHADOW_SPAN } from '../../game/stage-shadow.ts';
import type { Stage } from '../../game/waves.ts';

// Keep the actual shading and cutaway identical to Creator. Only substitute
// the engine's attribute names, camera matrix and uniform declarations.
function program(name: string) {
  const glsl = effect.split('CCProgram ' + name + ' %{')[1]?.split('}%')[0];
  if (!glsl) throw Error('Missing Mountains.effect program ' + name);
  return glsl.replace('#include <mountain-uniforms>', 'uniform vec4 bounds, frame, weather;');
}
const vertexShader = program('landscape-vs')
  .replace('#include <builtin/uniforms/cc-global>', '')
  .replace('in vec3 a_position;', '').replace('in vec3 a_normal;', '')
  .replaceAll('a_position', 'position').replaceAll('a_normal', 'normal')
  .replace('cc_matViewProj', '(projectionMatrix * viewMatrix)')
  + '\nvoid main() { gl_Position = vert(); }';
const fragmentShader = program('landscape-fs') + '\nvoid main() { gl_FragColor = frag(); }';

function texture(data: Uint8Array, size: number) {
  const t = new T.DataTexture(data, size, size, T.RGBAFormat);
  t.magFilter = t.minFilter = T.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// A small tile of paper grain replaces the private atlas in the standalone build.
function paper() {
  const n = 256, data = new Uint8Array(n * n * 4);
  let seed = 347;
  for (let k = 0; k < n * n; k++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const u = k % n, v = Math.floor(k / n);
    data[k * 4] = 175 + (seed / 4294967296 - .5) * 57 + 10 * Math.sin(u*.17 + Math.sin(v*.14)*3)
      + 11 * Math.cos(u*.05 - v*.064 + Math.sin(v*.13+u*.19)*2);
  }
  return texture(data, n);
}

export class Landscape {
  readonly scene = new T.Scene();
  readonly frame = new T.Vector4();
  readonly weather = new T.Vector4(1, 2, 0, SHADOW_SPAN);
  private readonly bounds = new T.Vector4();
  private readonly grain = paper();
  private readonly material = new T.ShaderMaterial({
    vertexShader, fragmentShader, side: T.DoubleSide,
    uniforms: {
      bounds: { value: this.bounds }, frame: { value: this.frame }, weather: { value: this.weather },
      scrollMap: { value: this.grain }, sunMask: { value: null },
    },
  });
  private surface?: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  private shadow?: T.DataTexture;

  prepare(stage: Stage, library?: ArrayBuffer) {
    if (this.surface?.name === stage.model) return;
    const m = buildLandscape(stage, library);
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(m.positions, 3));
    geometry.setAttribute('normal', new T.Float32BufferAttribute(m.normals, 3));
    geometry.setIndex(new T.Uint16BufferAttribute(m.indices, 1));
    const shadow = texture(castLandscape(m), SHADOW_SIZE);
    const b = stage.bounds;
    this.bounds.set(b.left, b.north, b.right, b.south);
    this.weather.x = Number(stage.model.slice(-1));
    if (this.surface) {
      this.scene.remove(this.surface);
      this.surface.geometry.dispose();
      this.shadow?.dispose();
    }
    this.material.uniforms.sunMask.value = this.shadow = shadow;
    this.surface = new T.Mesh(geometry, this.material);
    this.surface.name = stage.model;
    this.scene.add(this.surface);
  }

  dispose() {
    this.surface?.geometry.dispose();
    this.shadow?.dispose();
    this.grain.dispose();
    this.material.dispose();
    this.scene.clear();
  }
}
