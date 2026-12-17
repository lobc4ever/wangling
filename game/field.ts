export interface Point { x: number; z: number }
export interface ScreenPoint { x: number; y: number }
export interface HeadMarker { nominal: number; top: number; gap: number }
export const WIDTH = 360;
export const HEIGHT = 640;
// Legacy orthographic Three.js preview and its 2D brush/pose helpers.
export const METRE = 24;
export const ELEVATION = Math.PI * 0.30;
const PREVIEW_AHEAD = 2.4;

// Vertical FOV and depression in degrees. Distance is measured along the
// optical axis to the focus on Y=0. Keep the hero below the centre reticle.
export const BATTLE_LENS = {
  elevation: 38, fov: 44, distance: 17, near: 0.3, far: 160,
} as const;
export const AHEAD = 1.55;
const pitch = BATTLE_LENS.elevation * Math.PI / 180;
const sinPitch = Math.sin(pitch), cosPitch = Math.cos(pitch);
const focal = HEIGHT / (2 * Math.tan(BATTLE_LENS.fov * Math.PI / 360));
// InkVfx reads orthoHeight as a stroke-width reference even in perspective.
export const HERO_HALF_HEIGHT = (BATTLE_LENS.distance - AHEAD * cosPitch) * HEIGHT / (2 * focal);
export const START: Point = { x: 0.81, z: -4.21 };
export const BOUNDS = { left: -8.7, right: 8.7, north: -22, south: 10.7 };
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
export const delta = (a: Point, b: Point): Point => ({ x: a.x - b.x, z: a.z - b.z });
export const dot = (a: Point, b: Point) => a.x * b.x + a.z * b.z;
export const length = (p: Point) => Math.hypot(p.x, p.z);
export const unit = (p: Point): Point => {
  const size = length(p);
  return size > 1e-6 ? { x: p.x / size, z: p.z / size } : { x: 0, z: 0 };
};
export const add = (a: Point, b: Point, factor = 1): Point => ({
  x: a.x + b.x * factor, z: a.z + b.z * factor,
});
export const inBounds = (p: Point): Point => ({
  x: clamp(p.x, BOUNDS.left, BOUNDS.right),
  z: clamp(p.z, BOUNDS.north, BOUNDS.south),
});

export class FollowCamera {
  yaw = 0;
  focus: Point = { ...START };
  private tracked: Point = { ...START };
  private perspective = false;
  // Overlay and touch controls both ask for the same nominal markHeight at
  // the enemy's position. Only that pair identifies a label. Never adjust
  // ground, impact or warning coordinates, or retain old enemy positions.
  readonly headMarkers = new WeakMap<Point, HeadMarker>();

  get right(): Point { return { x: Math.cos(this.yaw), z: -Math.sin(this.yaw) }; }
  get back(): Point { return { x: Math.sin(this.yaw), z: Math.cos(this.yaw) }; }

  // The Creator host opts in per run, including a restored save. The separate
  // preview renderer still owns an OrthographicCamera and screen-space rig.
  useBattleLens() {
    if (this.perspective) return;
    this.perspective = true;
    this.follow(this.tracked);
  }

  get usesBattleLens() { return this.perspective; }

  get eye() {
    const offset = BATTLE_LENS.distance * cosPitch;
    const back = this.back;
    return { x: this.focus.x + back.x * offset, y: BATTLE_LENS.distance * sinPitch,
      z: this.focus.z + back.z * offset };
  }

  follow(p: Point) {
    this.tracked.x = p.x;
    this.tracked.z = p.z;
    this.focus = add(p, this.back, this.perspective ? -AHEAD : -PREVIEW_AHEAD);
  }

  turn(p: Point) {
    this.yaw = (this.yaw + Math.PI / 4) % (2 * Math.PI);
    this.follow(p);
  }

  project(p: Point, height = 0): ScreenPoint {
    const rel = delta(p, this.focus);
    const along = dot(rel, this.back);
    if (this.perspective) {
      const marker = height > 0 ? this.headMarkers.get(p) : undefined;
      const label = marker?.nominal === height ? marker : undefined;
      const y = label?.top ?? height;
      // Camera-space Z is negative in front. Points behind the eye must
      // stay off screen on their original side for enemy/arrival arrows.
      const depth = BATTLE_LENS.distance - along * cosPitch - y * sinPitch;
      const scale = focal / Math.max(BATTLE_LENS.near, depth);
      return {
        x: WIDTH / 2 + dot(rel, this.right) * scale,
        y: HEIGHT / 2 + (along * sinPitch - y * cosPitch) * scale - (label?.gap ?? 0),
      };
    }
    return {
      x: WIDTH / 2 + dot(rel, this.right) * METRE,
      y: HEIGHT / 2 + (along * Math.sin(ELEVATION) - height * Math.cos(ELEVATION)) * METRE,
    };
  }

  ground(p: ScreenPoint): Point {
    if (this.perspective) {
      // Intersect the ray with Y=0. The horizon is above the viewport.
      const v = (p.y - HEIGHT / 2) / focal;
      const along = BATTLE_LENS.distance * v / Math.max(1e-6, sinPitch + v * cosPitch);
      const side = (p.x - WIDTH / 2) * (BATTLE_LENS.distance - along * cosPitch) / focal;
      return add(add(this.focus, this.right, side), this.back, along);
    }
    return add(add(this.focus, this.right, (p.x - WIDTH / 2) / METRE),
      this.back, (p.y - HEIGHT / 2) / (METRE * Math.sin(ELEVATION)));
  }

  groundDirection(dx: number, dy: number): Point {
    if (this.perspective) {
      // The swipe originates at the hero's feet, even when dragged elsewhere.
      // Invert the projected line there, including lateral camera shake.
      const origin = this.project(this.tracked);
      const along = dy / (sinPitch + cosPitch * (origin.y - HEIGHT / 2) / focal);
      const side = dx - along * cosPitch * (origin.x - WIDTH / 2) / focal;
      return unit(add(add({x: 0, z: 0}, this.right, side), this.back, along));
    }
    return unit(add(add({x: 0, z: 0}, this.right, dx), this.back, dy / Math.sin(ELEVATION)));
  }
}

export function portrait(width: number, height: number) {
  const scale = Math.min(width / WIDTH, height / HEIGHT);
  return { scale, left: (width - WIDTH * scale) / 2, top: (height - HEIGHT * scale) / 2 };
}

// WeChat reports top-left coordinates in logical pixels. Both cameras and touch
// events use the physical render surface, which can have a different DPR.
export function safePortrait(width: number, height: number, area: {
  windowWidth: number; windowHeight: number;
  safeArea?: { left: number; top: number; right: number; bottom: number };
}, menuBottom = 0) {
  const { windowWidth: w, windowHeight: h } = area;
  const safe = area.safeArea ?? { left: 0, top: 0, right: w, bottom: h };
  const top = Math.max(safe.top, menuBottom > 0 && menuBottom < h / 3 ? menuBottom + 4 : 0);
  const left = Math.max(0, safe.left);
  const right = Math.min(w, safe.right), bottom = Math.min(h, safe.bottom);
  if (!(w > 0 && h > 0 && right > left && bottom > top)) return portrait(width, height);
  const viewport = portrait((right - left) * width / w, (bottom - top) * height / h);
  viewport.left += left * width / w;
  viewport.top += top * height / h;
  return viewport;
}
