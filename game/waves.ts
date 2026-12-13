import { BOUNDS, START } from './field.ts';
import type { Point } from './field.ts';

export const MINIMUM_MS = 60_000;
export const TARGET_MS = 65_000;
export const LIVE_LIMIT = 24;
export const TROOP_COUNT = 66;

export type AtlasEnemy = 'bow' | 'shield' | 'captain' | 'long' | 'short' | 'lord';
export type EnemyKind = 'soldier' | 'spear' | 'general' | AtlasEnemy;
export type ClassicEnemy = Exclude<EnemyKind, AtlasEnemy>;
export const ENEMIES = {
  soldier: { name: '骨卒', hp: 13, damage: 4, points: 10, tell: 650, recovery: 700, radius: 1.15 },
  spear: { name: '枪卫', hp: 110, damage: 14, points: 80, tell: 900, recovery: 1100, radius: 0.6 },
  general: { name: '骨将', hp: 480, damage: 20, points: 500, tell: 1150, recovery: 1450, radius: 3.6 },
  bow: { name: '弓手', hp: 68, damage: 10, points: 80, tell: 1100, recovery: 1200, radius: 0.32 },
  shield: { name: '盾卫', hp: 140, damage: 12, points: 80, tell: 900, recovery: 1000, radius: 0.65 },
  captain: { name: '关弩校尉', hp: 620, damage: 18, points: 500, tell: 1450, recovery: 1600, radius: 0.32 },
  long: { name: '长旗骨将', hp: 440, damage: 18, points: 500, tell: 1100, recovery: 1500, radius: 3.6 },
  short: { name: '短旗骨将', hp: 440, damage: 18, points: 500, tell: 1100, recovery: 1500, radius: 3.6 },
  lord: { name: '雁津守将', hp: 960, damage: 24, points: 500, tell: 1200, recovery: 1400, radius: 4 },
} as const;

export const isBoss = (kind: EnemyKind) => ENEMIES[kind].points === 500;
export const isTwin = (kind: EnemyKind) => kind === 'long' || kind === 'short';
export function isAtlasEnemy(kind: EnemyKind): kind is AtlasEnemy {
  return kind !== 'soldier' && kind !== 'spear' && kind !== 'general';
}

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
  chapter?: string;
  endless?: number;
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

type Elite = 'spear' | 'bow' | 'shield';
type Boss = 'general' | 'captain' | 'long' | 'short' | 'lord';
type Batches = readonly [readonly Elite[], readonly Elite[], readonly Elite[]];

function formation(base: Stage, batches: Batches, bosses: readonly Boss[], mirror = false, endless = false) {
  const { left, right, north, south } = base.bounds;
  const routes = [...base.routes.map(route => route.map(p => mirror ? { x: -p.x, z: p.z } : p))];
  function entry(x: number, z: number, alternate: number) {
    const route = routes.length;
    const side = mirror ? -1 : 1;
    routes.push([point(x * side, z), point(-x * side, alternate), point(x * side, south - 2)]);
    return route;
  }
  const edges = [entry(left + 2, north + 7, south - 6), entry(right - 2, north + 9, south - 7),
    entry(left + 2, south - 5, north + 7), entry(right - 2, south - 5, north + 9)];
  const offset = Math.floor((base.number - 1) / 5);
  const elites: NonNullable<Stage['elites']>[number][] = [];
  for (const [batch, kinds] of batches.entries()) {
    const ordered = endless && base.number === 16 ? [...kinds].reverse() : kinds;
    for (const [i, kind] of ordered.entries()) {
      const side = (offset + batch + i) % 2;
      const far = kind === 'bow' && (batch > 0 || i > 0);
      elites.push({ kind, due: 20_000 * batch + 2000 + i * 5000, route: edges[side + (far ? 2 : 0)] });
    }
  }
  for (const kind of bosses) {
    const x = kind === 'long' ? -3.6 : kind === 'short' ? 3.6 : 0;
    elites.push({ kind, due: MINIMUM_MS, route: entry(x, -8.6, 7) });
  }
  return { routes, elites };
}

function stage(number: number, chapter: string, troops: Stage['troops'], target: number,
  batches: Batches, hint: string, bosses: readonly Boss[] = []): Stage {
  const base = FIRST_VOLUME[(number - 1) % 5];
  const layout = { ...base, number };
  return { ...layout, ...formation(layout, batches, bosses), chapter, troops, targetMs: target * 1000, hint };
}

export const CAMPAIGN: readonly Stage[] = [
  ...FIRST_VOLUME,
  stage(6, '回声', [28, 28, 32], 66, [['bow'], ['bow'], []], '引箭向水边，再从沙地切近'),
  stage(7, '回声', [30, 30, 30], 67, [['shield'], ['bow'], ['bow']], '斜退引盾转身，回切弓手'),
  stage(8, '回声', [32, 28, 32], 68, [['spear'], ['spear', 'bow'], ['bow']], '顺竹篱走，踏出林口再追弓'),
  stage(9, '回声', [34, 30, 34], 69, [['shield'], ['shield', 'spear'], ['spear']], '沿浅水绕半环，等侧枪入水'),
  stage(10, '回声', [32, 32, 32], 80, [['shield'], ['bow'], ['bow']], '两道箭线之间留有退路', ['captain']),
  stage(11, '同袍', [34, 34, 42], 67, [['shield', 'shield'], ['bow', 'bow'], []], '把双盾引到桥脚，沿岸追弓'),
  stage(12, '同袍', [36, 36, 40], 68, [['spear', 'bow'], ['spear', 'spear'], ['bow']], '同侧引轨，等第二枪落空再切回'),
  stage(13, '同袍', [38, 38, 42], 69, [['shield', 'bow'], ['shield', 'bow'], ['shield']], '在竹篱侧口蓄力，等后排露出'),
  stage(14, '同袍', [40, 40, 40], 70, [['spear', 'bow'], ['spear', 'bow'], ['spear', 'bow']], '走出第一线，把闪身留给第二线'),
  stage(15, '同袍', [39, 39, 40], 85, [['spear'], ['spear'], []], '看清举刃的旗，趁另一位收招回切', ['long', 'short']),
  stage(16, '归雁', [40, 40, 44], 68, [['shield', 'bow', 'spear'], ['shield', 'bow', 'spear'], ['shield', 'bow']], '先冲出兵少的一侧，把追兵引到岸边'),
  stage(17, '归雁', [42, 42, 46], 69, [['spear', 'spear', 'bow'], ['spear', 'bow', 'bow'], ['spear', 'bow']], '贴亭反切，留闪身追后排'),
  stage(18, '归雁', [44, 44, 44], 70, [['shield', 'spear', 'bow'], ['shield', 'shield', 'spear'], ['shield', 'spear', 'bow']], '等盾转身，再换到另一处林口'),
  stage(19, '归雁', [46, 42, 46], 71, [['shield', 'shield', 'bow'], ['shield', 'bow', 'bow', 'spear'], ['shield', 'spear', 'bow']], '让开中线，走浅水左侧的大弧'),
  stage(20, '归雁', [48, 48, 48], 90, [['shield', 'bow', 'spear'], ['shield', 'bow', 'spear'], []], '先解两翼，留闪身避守将第二招', ['lord']),
];

const ENDLESS_BOSSES: readonly (readonly Boss[])[] = [['general'], ['captain'], ['long', 'short'], ['lord']];

export function endlessStage(layer: number): Stage {
  if (!Number.isSafeInteger(layer) || layer < 1) throw new RangeError('无尽层数必须为正整数');
  const slot = (layer - 1) % 5;
  const lap = Math.floor((layer - 1) / 5);
  const source = CAMPAIGN[15 + slot];
  const bosses = slot === 4 ? ENDLESS_BOSSES[lap % ENDLESS_BOSSES.length] : [];
  const batches: [Elite[], Elite[], Elite[]] = [[], [], []];
  for (const { due, kind } of source.elites ?? []) {
    if (kind === 'spear' || kind === 'bow' || kind === 'shield') batches[Math.floor(due / 20_000)].push(kind);
  }
  const budget = Math.min(180 + 6 * layer, 240);
  const troops = budget - batches.flat().length * 4 - bosses.length * 12;
  const perBatch = Math.floor(troops / 3);
  const batchSize = (i: number) => perBatch + Number(i < troops % 3);
  const base = { ...source, routes: FIRST_VOLUME[slot].routes };
  return { ...base, ...formation(base, batches, bosses, lap % 2 === 1, true), number: 20 + layer, endless: layer,
    chapter: '余阵', troops: [batchSize(0), batchSize(1), batchSize(2)], targetMs: bosses.length ? 90_000 : 72_000 };
}

export function stageArrivals(stage: Stage): Arrival[] {
  const arrivals: Omit<Arrival, 'id'>[] = [];
  function squad(due: number, size: number, route: number, firstInBatch: number) {
    for (let lane = 0; lane < size; lane++) {
      const firstThree = firstInBatch + lane < 3 && route === 0;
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
