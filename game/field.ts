export interface Point { x: number; z: number }
export interface ScreenPoint { x: number; y: number }
export const WIDTH = 360;
export const HEIGHT = 640;
export const METRE = 24;
export const ELEVATION = Math.PI * 0.30;
export const AHEAD = 2.4;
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

  get right(): Point { return { x: Math.cos(this.yaw), z: -Math.sin(this.yaw) }; }
  get back(): Point { return { x: Math.sin(this.yaw), z: Math.cos(this.yaw) }; }

  follow(p: Point) { this.focus = add(p, this.back, -AHEAD); }

  turn(p: Point) {
    this.yaw = (this.yaw + Math.PI / 4) % (2 * Math.PI);
    this.follow(p);
  }

  project(p: Point, height = 0): ScreenPoint {
    const rel = delta(p, this.focus);
    return {
      x: WIDTH / 2 + dot(rel, this.right) * METRE,
      y: HEIGHT / 2 + (dot(rel, this.back) * Math.sin(ELEVATION) - height * Math.cos(ELEVATION)) * METRE,
    };
  }

  ground(p: ScreenPoint): Point {
    return add(add(this.focus, this.right, (p.x - WIDTH / 2) / METRE),
      this.back, (p.y - HEIGHT / 2) / (METRE * Math.sin(ELEVATION)));
  }

  groundDirection(dx: number, dy: number): Point {
    return unit(add(add({x: 0, z: 0}, this.right, dx), this.back, dy / Math.sin(ELEVATION)));
  }
}

export function portrait(width: number, height: number) {
  const scale = Math.min(width / WIDTH, height / HEIGHT);
  return { scale, left: (width - WIDTH * scale) / 2, top: (height - HEIGHT * scale) / 2 };
}
