import * as T from 'three';
import { Batch, View } from '../../creator/VFX/Geometry.ts';
import { InkFlow } from '../../creator/VFX/Flow.ts';
import effect from '../../creator/VFX/Ink.effect?raw';
import { BATTLE_LENS } from '../../game/field.ts';
import type { CourtyardRun } from '../../game/controls.ts';
import type { TrailSample } from '../../game/wayfarer.ts';
import { heroMotion } from '../../game/motion.ts';

// The public preview has its own cloth and blade particles, without the
// private emitter rig. Use the game's single-pass dye on the same paths.
const fragment = effect.split('CCProgram dye-fragment %{')[1].split('}%')[0];
export class PreviewFlow {
  private readonly view = new View();
  private readonly g = new Batch(512);
  private readonly flow = new InkFlow(this.view);
  private readonly geometry = new T.BufferGeometry();
  private readonly material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader: `
      in vec4 pigment;
      out mediump vec3 v_field;
      out mediump vec2 v_uv;
      out mediump vec4 v_ink;
      void main() {
        v_field=vec3(0.,0.,position.y); v_uv=uv; v_ink=pigment;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
    fragmentShader: fragment + '\nvoid main() { gl_FragColor = frag(); }',
  });
  readonly mesh = new T.Mesh(this.geometry, this.material);

  constructor() {
    const { positions, uvs, colors, indices16 } = this.g;
    const attr = (data: Float32Array | Uint16Array, n: number) =>
      new T.BufferAttribute(data, n).setUsage(T.DynamicDrawUsage);
    this.geometry.setAttribute('position', attr(positions, 3));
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
    p.grip.set(...h.grip);
    p.tip.set(...h.tip);
    this.view.angle(run.camera.yaw, (BATTLE_LENS.elevation * Math.PI) / 180);
    const action = heroMotion(b, run.shockPoseAge);
    const quality =
      run.ink === 'off' ? 'off' : run.reducedEffects ? 'low' : run.ink === 'mid' ? 'medium' : 'high';
    this.g.reset();
    this.flow.update(
      b.ms,
      action.clip,
      action.ms,
      b.rollStart !== undefined ? 12.5 : b.walking ? 5 : 0,
      quality,
      0,
      b.chargeAt,
    );
    this.mesh.visible = quality !== 'off';
    if (!this.mesh.visible) return;
    const n = this.flow.resolution;
    for (let j = 0; j < 4; j++) {
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const { point, normal, radius, phase } = this.flow.sample(j, 0, u);
        const width = radius * (j & 1 ? 0.32 : 0.81);
        const mass = Math.sin(Math.PI * u) * (0.43 + 0.12 * Math.sin(phase));
        for (let sign = -1; sign <= 1; sign += 2) {
          const d = sign * width;
          this.g.raw(point.x + normal.x * d, point.y + normal.y * d, point.z + normal.z * d,
            0, 0, 0, 0, sign, mass, 0.78 + 0.12 * Math.cos(phase), 0.08, u);
        }
        if (i) this.g.span();
      }
    }
    this.geometry.setDrawRange(0, this.g.elements);
    for (const key in this.geometry.attributes) this.geometry.attributes[key].needsUpdate = true;
    this.geometry.index!.needsUpdate = true;
  }
}
