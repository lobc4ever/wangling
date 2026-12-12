import { BOUNDS, START } from './field.ts';
import type { Point } from './field.ts';

export const MINIMUM_MS = 60_000;
export const TARGET_MS = 65_000;
export const LIVE_LIMIT = 24;
export const TROOP_COUNT = 66;

export type EnemyKind = 'soldier' | 'spear' | 'general';
export const ENEMIES = {
  soldier: { name: '骨卒', hp: 13, damage: 4, points: 10, tell: 650, recovery: 700, radius: 1.15 },
  spear: { name: '枪卫', hp: 110, damage: 14, points: 80, tell: 900, recovery: 1100, radius: 0.6 },
  general: { name: '骨将', hp: 480, damage: 20, points: 500, tell: 1150, recovery: 1450, radius: 3.6 },
} as const;

export interface Arrival {
  id: number;
  due: number;
  route: number;
  lane: number;
  kind: EnemyKind;
  hp: number;
}

type Bounds = typeof BOUNDS;
export interface Stage {
  number: number;
  name: string;
  hint: string;
  lesson: 'auto' | 'crescent' | 'roll' | 'execute' | 'charge';
  model: string;
  start: Point;
  bounds: Bounds;
  obstacles: readonly Bounds[];
  routes: readonly (readonly Point[])[];
  troops: readonly [number, number, number];
  targetMs: number;
  elites?: readonly { kind: Exclude<EnemyKind, 'soldier'>; due: number; route: number }[];
}

const point = (x: number, z: number): Point => ({ x, z });
const routes = (...anchors: [number, number][][]) => anchors.map(route => route.map(([x, z]) => point(x, z)));
const open = { left: -11.9, right: 11.9, north: -22, south: 17.5 };

export const FIRST_VOLUME: readonly Stage[] = [
  {
    number: 1, name: '松江古渡', hint: '点在队伍后面', lesson: 'auto', model: 'Stage01',
    start: START, bounds: BOUNDS, obstacles: [], troops: [22, 22, 22], targetMs: TARGET_MS,
    routes: routes([[2, -7.7], [4.3, -12], [6.4, -17], [7.5, -20]],
      [[-7.7, -8], [-7.7, -13.6], [-7.1, -20], [-7.7, 2]],
      [[-4.8, 8.8], [1.2, 8.8], [6.4, 8.8], [-7.4, 4]],
      [[0.4, 8.2], [-5.2, 8.8], [6.4, 8.8], [-7.4, 4]]),
  },
  {
    number: 2, name: '水镇双营', hint: '等两队碰头，再划', lesson: 'crescent', model: 'Stage02',
    start: point(0, -3), bounds: open, obstacles: [
      { left: -8.95, right: -7.4, north: -20.65, south: -18.85 },
      { left: 7.4, right: 8.95, north: -20.65, south: -18.85 },
    ], troops: [24, 24, 24], targetMs: 66_000,
    routes: routes([[-4.5, -7], [-8, -9], [-4, -19]], [[8, -8], [10, 0], [5, -19]],
      [[-5, 11], [6, 12], [-9, 3]], [[5, 11], [-6, 12], [9, 3]]),
  },
  {
    number: 3, name: '竹海幽径', hint: '双点空地，滚出直线', lesson: 'roll', model: 'Stage03',
    start: point(-1.32, -4.63), bounds: { ...open, left: -9.75, right: 9.75 }, obstacles: [],
    troops: [26, 22, 26], targetMs: 67_000, elites: [{ kind: 'spear', due: 22_000, route: 1 }],
    routes: routes([[0, -8.7], [1, -14], [-1, -19]], [[1, -15], [-3, -20], [7, -17]],
      [[-6, 10], [4, 13], [-8, 5]], [[5, 12], [-5, 12], [0, 3]]),
  },
  {
    number: 4, name: '飞瀑寒潭', hint: '四瓣合拢，点斩', lesson: 'execute', model: 'Stage04',
    start: point(-2, -4), bounds: { ...open, north: -19 }, obstacles: [], troops: [25, 24, 27], targetMs: 68_000,
    elites: [{ kind: 'spear', due: 18_000, route: 4 }, { kind: 'spear', due: 20_000, route: 5 }],
    routes: routes([[2, -8], [6, -13], [9, -17]], [[8, 7], [10, 12], [6, 2]],
      [[-7, 7], [-9, 1], [-7, -11]], [[-2, 12], [4, 15], [-8, 12]],
      [[8.9, -14], [10.5, -17], [10.5, -6]], [[8.9, 11], [10.5, 15], [10.5, 6]]),
  },
  {
    number: 5, name: '双雁雄关', hint: '躲开墨圈，等他俯身', lesson: 'charge', model: 'Stage05',
    start: point(0.5, -2), bounds: { ...open, north: -19.2, south: 16 }, obstacles:
      [-10.76, 10.76].flatMap(x => [7, 14].map(z => ({ left: x - 0.7, right: x + 0.7, north: z - 0.65, south: z + 0.65 }))),
    troops: [26, 26, 26], targetMs: 75_000, elites: [{ kind: 'general', due: MINIMUM_MS, route: 4 }],
    routes: routes([[-3, -7], [-8, -13], [-9, -17]], [[8, -9], [9, 3], [6, -16]],
      [[-8, 10], [7, 11], [-9, -3]], [[-7, 1], [7, 1], [0, 7]], [[0, -8.6], [0, -13], [0, 5]]),
  },
];

export function stageArrivals(stage: Stage): Arrival[] {
  const arrivals: Omit<Arrival, 'id'>[] = [];
  function squad(due: number, size: number, route: number, firstInBatch: number) {
    for (let lane = 0; lane < size; lane++) {
      const firstThree = due === 0 && lane < 3;
      const armored = !firstThree && (firstInBatch + lane + 1) % 3 === 0;
      arrivals.push({ kind: 'soldier', due, route, lane, hp: armored ? 24 : 13 });
    }
  }

  for (const [route, total] of stage.troops.entries()) {
    const size = total - (route === 2 ? 6 : 0);
    let count = 0;
    for (let index = 0; index < 10; index++) {
      const n = Math.floor(size / 10) + (index < size % 10 ? 1 : 0);
      squad(route * 20_000 + index * 2_000, n, route, count);
      count += n;
    }
  }
  for (const elite of stage.elites ?? []) arrivals.push({ ...elite, lane: 0, hp: ENEMIES[elite.kind].hp });
  squad(MINIMUM_MS, 6, 3, stage.troops[2] - 6);
  return arrivals.sort((a, b) => a.due - b.due).map((arrival, index) => ({ ...arrival, id: index + 1 }));
}

export const courtyardArrivals = () => stageArrivals(FIRST_VOLUME[0]);
