import * as T from 'three';
import { Batch, View } from '../../creator/VFX/Geometry.ts';
import { InkFlow } from '../../creator/VFX/Flow.ts';
import effect from '../../creator/VFX/Ink.effect?raw';
import { BATTLE_LENS } from '../../game/field.ts';
import type { CourtyardRun } from '../../game/controls.ts';
import type { TrailSample } from '../../game/wayfarer.ts';
import { heroMotion } from '../../game/motion.ts';

// Share the packaged game's shader and stream geometry. Only the pose source
// and the vertex bindings differ in this preview.
const fragment = effect.split('CCProgram ink-fragment %{')[1].split('}%')[0];
export class PreviewFlow {
  private readonly view = new View();
  private readonly g = new Batch(1536);
  private readonly flow = new InkFlow(this.g, this.view);
  private readonly geometry = new T.BufferGeometry();
  private readonly material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader: `
      in vec4 pigment;
      out mediump vec3 v_code;
      out mediump vec2 v_uv;
      out mediump vec4 v_rgba;
      void main() {
        v_code=normal; v_uv=uv; v_rgba=pigment;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
    fragmentShader: fragment + '\nvoid main() { gl_FragColor = frag(); }',
  });
  readonly mesh = new T.Mesh(this.geometry, this.material);

  constructor() {
    const { positions, normals, uvs, colors, indices16 } = this.g;
    const attr = (data: Float32Array | Uint16Array, n: number) =>
      new T.BufferAttribute(data, n).setUsage(T.DynamicDrawUsage);
    this.geometry.setAttribute('position', attr(positions, 3));
    this.geometry.setAttribute('normal', attr(normals, 3));
    this.geometry.setAttribute('uv', attr(uvs, 2));
    this.geometry.setAttribute('pigment', attr(colors, 4));
    this.geometry.setIndex(attr(indices16, 1));
    this.material.forceSinglePass = true;
    this.mesh.frustumCulled = false;
  }

  draw(run: CourtyardRun, h: TrailSample, reset: boolean) {
    if (reset) this.flow.reset();
    const p = this.flow.pose,
      b = run.battle;
    p.yaw = h.yaw;
    p.waist.set(...h.waist);
    p.chest.set(...h.knot);
    p.palm.set(...h.limbs[1].arm[2]);
    p.rightFoot.set(...h.limbs[0].leg[2]);
    p.leftFoot.set(...h.limbs[1].leg[2]);
    p.grip.set(...h.grip);
    p.tip.set(...h.tip);
    p.bladeSide.set(Math.cos(h.yaw), 0, -Math.sin(h.yaw));
    this.view.angle(run.camera.yaw, (BATTLE_LENS.elevation * Math.PI) / 180);
    const action = heroMotion(b, run.shockPoseAge);
    const quality =
      run.ink === 'off' ? 'off' : run.reducedEffects ? 'low' : run.ink === 'mid' ? 'medium' : 'high';
    this.g.reset();
    this.flow.draw(
      b.ms,
      action.clip,
      action.ms,
      b.rollStart !== undefined ? 12.5 : b.walking ? 5 : 0,
      quality,
      0,
      b.chargeAt,
    );
    this.mesh.visible = !!this.g.elements;
    if (!this.mesh.visible) return;
    this.geometry.setDrawRange(0, this.g.elements);
    for (const key in this.geometry.attributes) this.geometry.attributes[key].needsUpdate = true;
    this.geometry.index!.needsUpdate = true;
  }
}
