import { Stride } from './stride.ts';
import { add, clamp, delta, dot, length, unit } from './field.ts';
import type { Point } from './field.ts';
import { ENEMIES, FIRST_VOLUME, isBoss, isTwin, LIVE_LIMIT, MINIMUM_MS, stageArrivals } from './waves.ts';
import type { Arrival, EnemyKind, Stage } from './waves.ts';
import { cardValue, emptyRanks, linked, PAIRS } from './cards.ts';
import type { Order, Ranks } from './cards.ts';
import { Score } from './score.ts';
import type { ScoreParts } from './score.ts';

export type Phase = 'ready' | 'battle' | 'paused' | 'countdown' | 'won' | 'lost';
export type Move = 'auto' | 'crescent' | 'roll' | 'charge' | 'execute' | 'shock';
export type EffectKind = Move | 'hit' | 'dodge' | 'dust' | 'return' | 'fracture' | 'shadow' | 'echo' | 'blade';
export interface Contact {
  id: number; kind: EnemyKind; pos: Point; facing: Point; away: Point;
  killed: boolean; blocked: boolean; damage: number; fallen?: Enemy;
}
export interface Effect {
  kind: EffectKind; at: number; pos: Point; radius: number; angle: number; amount?: number;
  degrees?: number; contacts?: Contact[]; beat?: number; from?: Point; hold?: number;
}
export type Cue = 'hit' | 'dodge' | 'guard' | 'roll' | 'ready' | 'wind' | 'light' | 'backhand'
  | 'heavy' | 'execute' | 'shock' | 'echo' | 'warning' | 'pickup' | 'upgrade';
export type Signal = (cue: Cue, broken?: boolean, cut?: Effect) => void;
export const CRESCENT_DEGREES = 140;
const AUTO = [
  { damage: 13, radius: 1.7, interval: 240, hold: 16 },
  { damage: 15, radius: 1.7, interval: 300, hold: 24 },
  { damage: 31, radius: 2.1, interval: 360, hold: 48 },
];
export interface Warning {
  pos: Point;
  start: number;
  impact: number;
  radius: number;
  direction?: Point;
  reach?: number;
  move?: 'shot' | 'push' | 'volley' | 'sweep';
  damage?: number;
  reverse?: boolean;
  side?: 'L' | 'R';
}
export interface Enemy {
  id: number;
  kind: EnemyKind;
  pos: Point;
  facing: Point;
  hp: number;
  maxHp: number;
  markUntil: number;
  markedAtHalf: boolean;
  recovery: number;
  recovering?: boolean;
  dash?: { from: Point; to: Point; start: number };
  extraRecovery?: number;
  crackedUntil?: number;
  warning: Warning | null;
  secondWarning?: Warning;
  lastWarning?: Warning;
  openingAt?: number;
  opened?: boolean;
  volleyNext?: boolean;
  chainVolley?: boolean;
  spawnedAt?: number;
  lastHitAt?: number;
  blocked?: boolean;
  retreating?: boolean;
  partnerLostAt?: number;
  attackAt?: number;
  disabledSides?: number;
  lastImpactAt?: number;
  walking: boolean;
}
export interface BattleResult {
  outcome: 'won' | 'lost';
  stage: number;
  cleared: number;
  ms: number;
  kills: number;
  bestChain: number;
  health: number;
  rage: number;
  parts: Readonly<ScoreParts>;
  total: number;
}
interface Cast { kind: Move; kills: number; drummed: boolean }
interface Segment {
  kind: EffectKind;
  pos: Point;
  damage: number;
  beat?: number;
  radius: number;
  direction?: Point;
  degrees?: number;
  reach?: number;
}

const STEP = 10;
const SPEED = 5;
export const MARK_MS = 1800;
const COOLDOWN = { crescent: 2300, roll: 1150, charge: 1600 };
type Cooldown = keyof typeof COOLDOWN;
const PLAYER_RADIUS = 0.35;
const MARK_HEIGHT = { soldier: 1.65, spear: 2.1, general: 2.65, bow: 1.76, shield: 2.2,
  captain: 2.84, long: 3.17, short: 3.17, lord: 3.44 };
export const markHeight = (kind: EnemyKind) => MARK_HEIGHT[kind];
export const warningsFor = (enemy: Enemy): Warning[] =>
  enemy.warning ? enemy.secondWarning ? [enemy.warning, enemy.secondWarning] : [enemy.warning] : [];
const SPEAR_REACH = 6.6;
const ARROW_HALF_WIDTH = 0.32;
const VOLLEY_OFFSET = 1.1 + ARROW_HALF_WIDTH;
const perpendicular = (p: Point): Point => ({ x: -p.z, z: p.x });
const EXIT_AXES = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]]
  .map(([x, z]) => unit({ x, z }));
const inside = (p: Point, b: Stage['bounds']) => p.x >= b.left && p.x <= b.right && p.z >= b.north && p.z <= b.south;

function inTrack(point: Point, origin: Point, direction: Point, reach: number, halfWidth: number, pad = 0) {
  const relative = delta(point, origin);
  const ahead = dot(relative, direction);
  return ahead >= -pad && ahead <= reach + pad && Math.abs(dot(relative, perpendicular(direction))) <= halfWidth + pad;
}

export class CourtyardBattle {
  phase: Phase = 'ready';
  ms = 0;
  countdown = 0;
  health: number;
  rage: number;
  player: Point;
  heading: Point = { x: 0, z: -1 };
  facing: Point = { x: 0, z: -1 };
  walking = false;
  startedMoving = false;
  runMs = 0;
  brakeAt = -Infinity;
  lessonDone = false;
  chargeAt: number | null = null;
  effects: Effect[] = [];
  // Presentation only. A delayed card proc must never restart the attack animation.
  action?: Effect;
  private readonly signal?: Signal;
  private warnedAt = -Infinity;
  get windup() {
    if (!this.walking || !this.canAct() || this.chargeAt !== null || this.nextAuto - this.ms > 80) return;
    const beat = this.ms - this.lastAuto > 1050 ? 0 : this.autoStep;
    const nearest = this.nearest(this.enemies);
    if (!nearest) return;
    const gap = length(delta(nearest.pos, this.player)) - AUTO[beat].radius;
    const lead = Math.max(gap * 125, this.nextAuto - this.ms);
    if (lead >= 80) return;
    return { beat, amount: clamp(1 - lead / 80, 0, 1), toward: unit(delta(nearest.pos, this.player)) };
  }
  enemies: Enemy[] = [];
  score = new Score();
  kills = 0;
  result: BattleResult | null = null;
  readonly arrivals: Arrival[];
  readonly stage: Stage;
  readonly ranks: Readonly<Ranks>;
  readonly orders: readonly Order[];
  private cursor = 0;
  private running = false;
  private stepped = 0;
  private invulnerableUntil = 0;
  private credits: { id: number; points: number; execution: boolean }[] = [];
  private lockedUntil = 0;
  private rolling: { direction: Point; origin: Point; start: number } | null = null;
  // The transient action is cleared on restore. The renderer still needs the
  // original roll clock when resuming halfway through a dodge.
  get rollStart() { return this.rolling?.start; }
  private nextAuto = 0;
  private lastAuto = -Infinity;
  private autoStep = 0;
  private autoHits = 0;
  private readyAt = { crescent: 0, roll: 0, charge: 0 };
  private delayed: { at: number; cast: Cast; segment: Segment; repeat?: number }[] = [];
  fallenTo = '';
  private openingShield: number;
  private ironShield = 0;
  private ironUntil = 0;
  private ambushUntil = 0;
  private lastSpearTell = -Infinity;
  private lastSpearImpact = -Infinity;
  private firstSpearSeen = false;
  private twinTurn: EnemyKind = 'long';
  private twinReadyAt = 0;

  private readonly onResult?: (result: BattleResult) => void;

  constructor(onResult?: (result: BattleResult) => void, options: {
    signal?: Signal; stage?: Stage; health?: number; rage?: number; ranks?: Readonly<Ranks>; orders?: readonly Order[];
  } = {}) {
    this.onResult = onResult;
    this.signal = options.signal;
    this.stage = options.stage ?? FIRST_VOLUME[0];
    this.arrivals = stageArrivals(this.stage);
    this.player = { ...this.stage.start };
    this.health = options.health ?? 100;
    this.rage = options.rage ?? 0;
    this.ranks = Object.freeze({ ...(options.ranks ?? emptyRanks()) });
    this.orders = Object.freeze([...(options.orders ?? [])]);
    this.openingShield = this.orders.includes('shield') ? 12 : 0;
  }

  readonly stride=new Stride();
  get pending() { return this.arrivals.length - this.cursor; }

  // Store simulation data only. Stage rules and event handlers come from the current build.
  snapshot() {
    return {
      number: this.stage.number, runMs: this.runMs, brakeAt: this.brakeAt, arrivals: this.arrivals, cursor: this.cursor, phase: this.phase,
      ms: this.ms, stepped: this.stepped, health: this.health, rage: this.rage, player: this.player,
      heading: this.heading, facing: this.facing, walking: this.walking, startedMoving: this.startedMoving,
      running: this.running, lessonDone: this.lessonDone, effects: [] as Effect[], enemies: this.enemies,
      score: this.score.snapshot(), kills: this.kills, result: this.result, fallenTo: this.fallenTo,
      invulnerableUntil: this.invulnerableUntil, lockedUntil: this.lockedUntil, rolling: this.rolling,
      nextAuto: this.nextAuto, lastAuto: this.lastAuto, autoStep: this.autoStep, autoHits: this.autoHits,
      readyAt: this.readyAt, delayed: this.delayed, openingShield: this.openingShield, ironShield: this.ironShield,
      ironUntil: this.ironUntil, ambushUntil: this.ambushUntil, lastSpearTell: this.lastSpearTell,
      lastSpearImpact: this.lastSpearImpact, firstSpearSeen: this.firstSpearSeen,
      twinTurn: this.twinTurn, twinReadyAt: this.twinReadyAt,
    };
  }

  restore(data: ReturnType<CourtyardBattle['snapshot']>) {
    const { number, arrivals, score, ...state } = data;
    if (this.stage.number !== number || JSON.stringify(arrivals) !== JSON.stringify(this.arrivals) ||
        !Number.isInteger(data.cursor) || data.cursor < 0 || data.cursor > arrivals.length ||
        data.enemies.length + data.kills !== data.cursor || data.enemies.length > LIVE_LIMIT ||
        !['battle', 'countdown', 'paused', 'won', 'lost'].includes(state.phase)) throw Error('战斗存档不匹配');
    this.stride.clear();
    this.score.restore(score);
    Object.assign(this, state);
    // Older saves contained cosmetic effects. Never replay stale contacts or sound.
    this.effects = [];
    this.action = undefined;
    this.pause();
  }

  revive() {
    if (this.phase !== 'lost' || this.health !== 0) return false;
    this.health = 50;
    this.result = null;
    this.fallenTo = '';
    this.stepped = 0;
    this.score.hit();
    this.invulnerableUntil = this.ms + 2000;
    this.running = this.walking = false;
    this.rolling = null;
    this.runMs = 0;
    for (const enemy of this.enemies) {
      // In this engine arrows are pending line impacts. Preserve attacks outside the player's path.
      const incoming = (w: Warning) => (w.move === 'shot' || w.move === 'volley') && this.threatens(w, this.player);
      if (enemy.secondWarning && incoming(enemy.secondWarning)) {
        enemy.disabledSides = (enemy.disabledSides ?? 0) | 2;
        enemy.secondWarning = undefined;
      }
      if (enemy.warning && incoming(enemy.warning)) {
        enemy.disabledSides = (enemy.disabledSides ?? 0) | (enemy.warning.side === 'R' ? 2 : 1);
        enemy.warning = enemy.secondWarning ?? null;
        enemy.secondWarning = undefined;
        if (!enemy.warning) enemy.recovery = this.ms + ENEMIES[enemy.kind].recovery;
      }
      const away = delta(enemy.pos, this.player);
      if (enemy.kind !== 'soldier' || length(away) >= 2.5) continue;
      const direction = length(away) ? unit(away) : { x: 1, z: 0 };
      for (const vector of [direction, perpendicular(direction), perpendicular(perpendicular(direction))]) {
        const dest = add(this.player, vector, 2.5);
        if (this.clearPath(this.player, dest)) { enemy.pos = dest; break; }
      }
      enemy.warning = null;
      enemy.recovery = this.ms + 650;
    }
    this.action = undefined;
    this.effects = [];
    this.phase = 'paused';
    return true;
  }
  get nextArrival() { return this.arrivals[this.cursor]; }
  get nextLocation() { return this.nextArrival && this.spawnPosition(this.nextArrival); }
  get cooldowns() { return COOLDOWN; }
  get targetMs() { return this.stage.targetMs; }
  get armorShield() { return this.ms < this.ironUntil ? this.ironShield : 0; }
  get shield() { return this.openingShield + this.armorShield; }
  remaining(move: Cooldown) { return Math.max(0, this.readyAt[move] - this.ms); }

  start() {
    if (this.phase !== 'ready') return;
    this.phase = 'battle';
    this.spawn();
  }

  pause() {
    if (this.phase !== 'battle' && this.phase !== 'countdown') return;
    this.phase = 'paused';
    this.countdown = 0;
    this.cancelCharge();
  }

  resume() {
    if (this.phase !== 'paused') return;
    this.phase = 'countdown';
    this.countdown = 3000;
  }

  advance(dt: number) {
    if (this.phase === 'countdown') {
      this.countdown = Math.max(0, this.countdown - dt);
      if (this.countdown === 0) this.phase = 'battle';
      return;
    }
    if (this.phase !== 'battle') return;
    this.stepped += dt;
    while (this.stepped + 1e-6 >= STEP && this.phase === 'battle') {
      this.stepped -= STEP;
      this.ms += STEP;
      this.step();
    }
  }

  private walkable(p: Point) {
    return inside(p, this.stage.bounds) && !this.stage.obstacles.some(obstacle => inside(p, obstacle));
  }

  private bounded(p: Point): Point {
    const b = this.stage.bounds;
    return { x: clamp(p.x, b.left, b.right), z: clamp(p.z, b.north, b.south) };
  }

  private slide(origin: Point, target: Point): Point {
    const goal = this.bounded(target);
    if (this.walkable(goal)) return goal;
    const x = { x: goal.x, z: origin.z };
    const z = { x: origin.x, z: goal.z };
    if (this.walkable(x) && x.x !== origin.x) return x;
    return this.walkable(z) ? z : origin;
  }

  private clearPath(a: Point, b: Point) {
    const walk = delta(b, a);
    const steps = Math.max(1, Math.ceil(length(walk) / 0.26));
    for (let i = 1; i <= steps; i++) if (!this.walkable(add(a, walk, i / steps))) return false;
    return true;
  }

  move(target: Point) {
    if (this.phase !== 'battle') return;
    const direction = unit(delta(this.bounded(target), this.player));
    if (length(direction) < 0.001) return;
    this.heading = direction;
    this.running = this.startedMoving = true;
    if (this.stage.lesson === 'auto') this.lessonDone = true;
  }

  roll(target: Point) {
    if (!this.canAct() || this.remaining('roll')) return false;
    const direction = unit(delta(target, this.player));
    this.facing = length(direction) ? direction : this.heading;
    this.runMs = 0;
    this.rolling = { direction: this.facing, origin: { ...this.player }, start: this.ms };
    this.readyAt.roll = this.ms + COOLDOWN.roll;
    this.cancelCharge();
    this.action = this.effect('roll', this.player, 0.65, this.facing);
    this.signal?.('roll');
    const damage = cardValue(this.ranks, 'shadow');
    if (damage) {
      const segment = { kind: 'shadow', pos: { ...this.player }, radius: 2, damage } as const;
      const cast = this.cast('roll');
      this.later(400, cast, segment, this.ambushUntil > this.ms ? 200 : undefined);
      this.ambushUntil = 0;
    }
    return true;
  }

  get crescentRadius() { return this.orders.includes('wide') ? 4.32 : 3.6; }

  crescent(direction: Point) {
    if (!this.canAct() || this.chargeAt !== null || this.remaining('crescent')) return false;
    this.facing = direction;
    this.readyAt.crescent = this.ms + COOLDOWN.crescent;
    const cast = this.cast('crescent');
    const segment = { kind: 'crescent', pos: { ...this.player }, radius: this.crescentRadius,
      direction: { ...direction }, degrees: CRESCENT_DEGREES, damage: 42 } as const;
    this.strike(cast, segment);
    const bonus = cardValue(this.ranks, 'return');
    if (bonus) this.later(250, cast, { ...segment, kind: 'return', damage: 42 * bonus / 100 });
    this.tryWin();
    return true;
  }

  beginCharge(elapsed = 0) {
    if (!this.canAct() || this.chargeAt !== null || this.remaining('charge')) return false;
    this.chargeAt = this.ms - elapsed;
    return true;
  }

  releaseCharge() {
    const held = this.chargeAt === null ? 0 : this.ms - this.chargeAt;
    this.cancelCharge();
    if (!this.canAct() || held < 280) return false;
    this.readyAt.charge = this.ms + COOLDOWN.charge;
    const cast = this.cast('charge');
    this.strike(cast, { kind: 'charge', pos: this.player, damage: 18 + 51 * clamp((held - 280) / 540, 0, 1), radius: 2.8 });
    const fracture = cardValue(this.ranks, 'fracture');
    if (held >= 820 && fracture) {
      const before = cast.kills;
      const targets = this.strike(cast, { kind: 'fracture', pos: this.player, direction: this.facing,
        radius: 0.8, reach: 6.5, damage: 69 * fracture / 100 });
      if (cast.kills - before >= 3 && linked(this.ranks, PAIRS[1])) {
        const priority = targets.find(e => e.kind !== 'soldier');
        if (priority && priority.hp > 0 && !isBoss(priority.kind)) {
          priority.warning = null;
          priority.secondWarning = undefined;
          priority.chainVolley = false;
          priority.recovery = Math.max(priority.recovery, this.ms + 600);
          priority.recovering = true;
        } else if (priority && priority.hp > 0) {
          if (priority.recovering && priority.recovery > this.ms) priority.recovery += 200;
          else priority.extraRecovery = 200;
        }
      }
    }
    this.tryWin();
    return true;
  }

  cancelCharge() { this.chargeAt = null; }
  marked(enemy: Enemy) { return enemy.markUntil > this.ms; }

  executable(enemy: Enemy) {
    return this.marked(enemy) && length(delta(enemy.pos, this.player)) <= 6 && this.clearPath(this.player, enemy.pos);
  }

  // The HUD and the actual commands share the same lock and target priority.
  get actionLock() {
    if (this.canAct() && this.chargeAt === null) return '';
    return this.rolling ? '闪身中' : this.chargeAt !== null ? '蓄力中' : '收招中';
  }

  executionTarget() {
    const available = this.enemies.filter(e => this.executable(e));
    return available.find(e => isBoss(e.kind)) ?? this.nearest(available);
  }

  execute(chosen?: Enemy) {
    if (this.actionLock) return false;
    const enemy = chosen ?? this.executionTarget();
    if (!enemy || !this.enemies.includes(enemy) || !this.executable(enemy)) return false;
    const from = this.player;
    const approach = unit(delta(enemy.pos, this.player));
    this.player = this.slide(this.player, add(enemy.pos, approach, -0.55));
    this.facing = approach;
    this.lockedUntil = this.ms + 350;
    this.invulnerableUntil = Math.max(this.invulnerableUntil, this.lockedUntil);
    const cut = this.effect('execute', enemy.pos, 1.45, approach);
    cut.from = from;
    cut.contacts = [this.damage(enemy, enemy.hp, this.cast('execute'))];
    this.present(cut, 70, 'execute');
    const draw = cardValue(this.ranks, 'lantern');
    if (draw) {
      for (const foe of this.enemies) {
        const toward = delta(this.player, foe.pos);
        const distance = length(toward);
        if (foe.kind === 'soldier' && distance <= 1.7 * draw && this.clearPath(foe.pos, this.player)) {
          foe.pos = add(foe.pos, unit(toward), Math.max(0, distance - 0.7));
        }
      }
      if (linked(this.ranks, PAIRS[2])) this.ambushUntil = this.ms + 2000;
    }
    this.tryWin();
    return true;
  }

  shock() {
    if (this.actionLock || this.rage < 100) return false;
    this.rage = 0;
    this.lockedUntil = this.ms + 600;
    this.invulnerableUntil = Math.max(this.invulnerableUntil, this.lockedUntil);
    const cast = this.cast('shock');
    const pos = { ...this.player };
    const bonus = cardValue(this.ranks, 'echo');
    const radius = this.armorShield > 0 && linked(this.ranks, PAIRS[3]) ? 7 : 5;
    this.strike(cast, { kind: 'shock', pos, damage: 105, radius: 5 });
    if (bonus) this.later(600, cast, { kind: 'echo', pos, radius, damage: 105 * bonus / 100 });
    this.tryWin();
    return true;
  }

  private cast(kind: Move): Cast {
    if (this.stage.lesson === kind) this.lessonDone = true;
    return { kind, kills: 0, drummed: false };
  }

  private later(delay: number, cast: Cast, segment: Segment, repeat?: number) {
    this.delayed.push({ at: this.ms + delay, cast, segment, repeat });
    this.delayed.sort((a, b) => a.at - b.at);
  }

  private resolveDelayed() {
    const { cast, segment, repeat } = this.delayed.shift()!;
    const targets = this.strike(cast, segment);
    if (repeat) this.later(repeat, cast, segment);
    if (segment.kind !== 'return' || !linked(this.ranks, PAIRS[0])) return;
    const cracked = targets.find(e => (e.crackedUntil ?? 0) > this.ms);
    if (cracked) {
      const heading = unit(delta(cracked.pos, segment.pos));
      this.strike(cast, { kind: 'blade', pos: add(cracked.pos, heading, 0.01), direction: heading,
        damage: segment.damage, radius: 0.65, reach: 5 }, cracked);
    }
  }

  private canAct() {
    return this.phase === 'battle' && this.ms >= this.lockedUntil && !this.rolling;
  }

  private step() {
    this.score.expire(this.ms);
    if (this.chargeAt !== null && this.ms - this.chargeAt >= 820 && this.ms - this.chargeAt < 820 + STEP) {
      this.signal?.('ready');
    }
    this.effects = this.effects.filter(e => this.ms - e.at < 650);
    this.spawn();
    const previous=this.player, flash=this.rollStart;
    this.movePlayer();
    const speed = length(delta(this.player, previous)) * 1000 / STEP;
    if (this.walking && speed >= 3.5) this.runMs += STEP;
    else {
      if (this.runMs && flash === undefined) this.brakeAt = this.ms;
      this.runMs = 0;
    }
    this.stride.tick(this,previous,flash);
    while (this.delayed[0]?.at <= this.ms) this.resolveDelayed();
    this.auto();
    this.tryWin();
    if (this.phase === 'battle') this.moveEnemies();
  }

  private movePlayer() {
    this.walking = false;
    if (this.rolling) {
      this.player = this.slide(this.player, add(this.player, this.rolling.direction, 3 * STEP / 240));
      if (this.ms - this.rolling.start >= 240) this.rolling = null;
      return;
    }
    if (!this.running || this.chargeAt !== null || this.ms < this.lockedUntil) return;
    const next = this.slide(this.player, add(this.player, this.heading, SPEED * STEP / 1000));
    this.walking = length(delta(next, this.player)) > 0.001;
    this.player = next;
    if (this.walking && this.ms - this.lastAuto > 150) this.facing = this.heading;
  }

  private spawnPosition(arrival: Arrival): Point {
    const lane = arrival.lane;
    let offset = arrival.route === 0 ? { x: lane * -0.38, z: lane * -1.02 }
      : arrival.route === 1 ? { x: lane * 0.45, z: lane * -0.94 }
      : { x: (lane - 1) * 0.96, z: (lane % 2) * 0.73 };
    let anchors = this.stage.routes[arrival.route];
    if (this.stage.number === 5 && arrival.route === 3) {
      if (lane % 2) anchors = [anchors[1], anchors[0], anchors[2]];
      offset = { x: (Math.floor(lane / 2) - 1) * 0.96, z: (lane % 2) * 0.73 };
    }
    // Stagger the first three contacts without changing the second wave or the wave budget.
    if (this.stage.number === 1 && arrival.id === 1) offset.z += 0.6;
    if (arrival.kind !== 'soldier') offset = { x: 0, z: 0 };
    const preferred = [...anchors.map(anchor => this.bounded(add(anchor, offset))),
      ...EXIT_AXES.map(axis => this.bounded(add(this.player, axis, 6)))]
      .filter(p => this.walkable(p) && length(delta(this.player, p)) >= 3);
    return preferred.find(p => this.enemies.every(e => length(delta(e.pos, p)) > 0.52)) ?? preferred[0];
  }

  private spawn() {
    while (this.nextArrival && this.nextArrival.due <= this.ms && this.enemies.length < LIVE_LIMIT) {
      const first = this.nextArrival;
      const pair = first.kind === 'long' && this.arrivals[this.cursor + 1]?.kind === 'short';
      if (pair && this.enemies.length > LIVE_LIMIT - 2) return;
      const group = pair ? this.arrivals.slice(this.cursor, this.cursor + 2) : [first];
      const units: Enemy[] = [];
      for (const arrival of group) {
        const pos = this.spawnPosition(arrival);
        if (!pos) {
          this.enemies.splice(this.enemies.length - units.length, units.length);
          return;
        }
        const enemy = {
          id: arrival.id, kind: arrival.kind, spawnedAt: this.ms, pos, facing: unit(delta(this.player, pos)), hp: arrival.hp, maxHp: arrival.hp,
          recovery: this.ms + 450, markUntil: 0, markedAtHalf: false, warning: null, walking: true,
        };
        units.push(enemy);
        this.enemies.push(enemy);
      }
      this.cursor += group.length;
      for (const enemy of units) this.effect('dust', enemy.pos, 0.65);
    }
  }

  private nearest(enemies: Enemy[]) {
    return enemies.reduce<Enemy | undefined>((best, enemy) =>
      !best || length(delta(enemy.pos, this.player)) < length(delta(best.pos, this.player)) ? enemy : best, undefined);
  }

  private auto() {
    if (!this.canAct() || !this.walking || this.chargeAt !== null || this.ms < this.nextAuto) return;
    const step = this.ms - this.lastAuto > 1050 ? 0 : this.autoStep;
    const { radius, damage, interval } = AUTO[step];
    const target = this.nearest(this.enemies.filter(e => length(delta(e.pos, this.player)) <= radius && this.clearPath(this.player, e.pos)));
    if (!target) return;
    this.facing = unit(delta(target.pos, this.player));
    this.lastAuto = this.ms;
    this.nextAuto = this.ms + interval;
    this.autoStep = (step + 1) % 3;
    this.strike(this.cast('auto'), { kind: 'auto', pos: this.player, damage, beat: step,
      radius, direction: this.facing, degrees: 155 });
    this.autoHits++;
    if (this.autoHits % 5 === 0) {
      const available = this.nearest(this.enemies.filter(e => !isBoss(e.kind) && !this.marked(e)));
      if (available) available.markUntil = this.ms + MARK_MS;
    }
  }

  private strike(cast: Cast, segment: Segment, exclude?: Enemy) {
    const { kind, direction, degrees = 360, radius, damage, pos, reach } = segment;
    const cut = this.effect(kind, pos, reach ?? radius, direction, reach === undefined ? undefined : radius);
    cut.degrees = degrees;
    cut.beat = segment.beat;
    const contacts: Contact[] = cut.contacts = [];
    const cone = Math.cos(degrees * Math.PI / 360);
    const targets = this.enemies.filter(enemy => {
      if (enemy === exclude || !this.clearPath(pos, enemy.pos)) return false;
      const relative = delta(enemy.pos, pos);
      if (reach !== undefined && direction) return inTrack(enemy.pos, pos, direction, reach, radius);
      const distance = length(relative);
      return distance <= radius && (!direction || distance <= 0.001 || dot(unit(relative), direction) >= cone);
    });
    for (const enemy of targets) {
      const cracked = (enemy.crackedUntil ?? 0) > this.ms;
      const amount = cracked ? damage * (1 + cardValue(this.ranks, 'sigil') / 100) : damage;
      contacts.push(this.damage(enemy, Math.max(1, Math.round(amount)), cast, segment));
      if (enemy.hp === 0) continue;
      if (kind === 'auto' && damage === 31 && this.ranks.sigil) enemy.crackedUntil = this.ms + 2000;
      if (!isBoss(enemy.kind) && (kind === 'shock' || (kind === 'auto' && damage === 31))) {
        enemy.pos = this.slide(enemy.pos, add(enemy.pos, unit(delta(enemy.pos, pos)), 0.85));
      }
    }
    const beat = segment.beat ?? 0;
    if (kind === 'auto') this.present(cut, AUTO[beat].hold, beat === 2 ? 'heavy' : beat ? 'backhand' : 'light');
    else if (kind === 'crescent') this.present(cut, 36, 'backhand');
    else if (kind === 'charge') this.present(cut, damage >= 69 ? 60 : 30, damage >= 69 ? 'heavy' : 'light');
    else if (kind === 'shock') this.present(cut, 55, 'shock');
    else this.present(cut, 18, 'echo', false);
    return targets;
  }

  private present(cut: Effect, hold: number, cue: Cue, primary = true) {
    const hits = cut.contacts!;
    cut.hold = hits.length ? hold : 0;
    if (primary) this.action = cut;
    if (hits.length) this.signal?.(hits.every(c => c.blocked) ? 'guard' : cue, hits.some(c => c.killed), cut);
    else if (primary) this.signal?.('wind', undefined, cut);
  }

  private damage(enemy: Enemy, damage: number, cast: Cast, segment?: Segment) {
    const away = unit(delta(enemy.pos, segment?.pos ?? this.player));
    const blocked = enemy.kind === 'shield' && !!segment && segment.kind !== 'fracture' &&
      dot(away, enemy.facing) <= -0.5 + 1e-8;
    if (blocked) {
      damage = Math.max(1, Math.round(damage * 0.4));
    }
    enemy.lastHitAt = this.ms;
    enemy.blocked = blocked;
    const lost = Math.min(enemy.hp, damage);
    enemy.hp = Math.max(0, enemy.hp - damage);
    const killed = enemy.hp === 0;
    if (cast.kind !== 'shock') this.rage = Math.min(100, this.rage + 2 + (killed ? 7 : 0));
    if (killed) {
      this.kills++;
      cast.kills++;
      if (cast.kills >= 3 && !cast.drummed && cast.kind !== 'shock') {
        cast.drummed = true;
        this.rage = Math.min(100, this.rage + cardValue(this.ranks, 'drum'));
      }
      this.credits.push({ id: enemy.id, points: ENEMIES[enemy.kind].points, execution: cast.kind === 'execute' });
      this.enemies.splice(this.enemies.indexOf(enemy), 1);
      if (isTwin(enemy.kind)) {
        const survivor = this.enemies.find(e => isTwin(e.kind));
        if (survivor) {
          survivor.warning = null;
          survivor.partnerLostAt = this.ms;
          survivor.recovering = true;
          survivor.recovery = this.twinReadyAt = this.ms + 1000;
          this.twinTurn = survivor.kind;
        }
      }
    } else if (!enemy.markedAtHalf && enemy.hp <= enemy.maxHp * (isBoss(enemy.kind) ? 0.28 : 0.5)) {
      enemy.markedAtHalf = true;
      if (!this.marked(enemy)) enemy.markUntil = this.ms + MARK_MS;
    }
    return { id: enemy.id, kind: enemy.kind, pos: { ...enemy.pos }, facing: { ...enemy.facing },
      damage: lost, away: length(away) ? away : this.facing, killed, blocked,
      fallen: killed ? { ...enemy, warning: null, secondWarning: undefined, dash: undefined, walking: false } : undefined };
  }

  private moveEnemies() {
    for (const enemy of this.enemies) {
      if (this.phase !== 'battle') break;
      enemy.walking = false;
      enemy.retreating = false;
      const warning = enemy.warning;
      if (warning) {
        if (warning.move === 'push' && this.ms - warning.start <= 300) {
          const facing = unit(delta(this.player, enemy.pos));
          const track = { ...warning, direction: facing };
          const others = this.enemies.filter(e => e !== enemy && e.kind !== 'soldier');
          if (length(facing) && this.hasExit([track], others)) {
            enemy.facing = facing;
            warning.direction = facing;
          }
        }
        if (warning.impact <= this.ms) this.land(enemy, warning);
        continue;
      }
      if (enemy.dash) {
        const { from, to, start } = enemy.dash;
        const progress = clamp((this.ms - start) / 180, 0, 1);
        enemy.pos = add(from, delta(to, from), progress);
        if (progress === 1) enemy.dash = undefined;
        continue;
      }
      if (enemy.recovery > this.ms) continue;
      if (enemy.kind === 'lord' && !enemy.opened && enemy.hp <= enemy.maxHp / 2) {
        enemy.opened = true;
        enemy.openingAt = this.ms;
        enemy.recovery = this.ms + 1000;
        enemy.volleyNext = false;
        continue;
      }
      enemy.recovering = false;
      const relative = delta(this.player, enemy.pos);
      const distance = length(relative);
      if (distance > 0.001) enemy.facing = unit(relative);
      const retreat = enemy.kind === 'bow' && this.enemies.length > 3 && distance < 3.1;
      const canRetreat = retreat && length(delta(this.slide(enemy.pos, add(enemy.pos, enemy.facing, -0.2)), enemy.pos)) > 0.12;
      if (!canRetreat && this.telegraph(enemy, distance)) {
        if (this.ms - this.warnedAt >= 400 && enemy.kind !== 'soldier') {
          this.signal?.('warning');
          this.warnedAt = this.ms;
        }
        continue;
      }
      let repulsion: Point = { x: 0, z: 0 };
      for (const neighbor of this.enemies) {
        if (neighbor === enemy) continue;
        const apart = delta(enemy.pos, neighbor.pos);
        const spacing = length(apart);
        if (spacing < 0.72) repulsion = add(repulsion, spacing > 0.001 ? unit(apart) : {x: 1, z: 0}, 0.72 - spacing);
      }
      const stand = enemy.kind === 'bow' && this.enemies.length > 3 && distance <= 7.1;
      const pursuit = canRetreat ? add({ x: 0, z: 0 }, enemy.facing, -1)
        : distance > 0.81 && !stand ? enemy.facing : { x: 0, z: 0 };
      const velocity = add(pursuit, repulsion, 1.28);
      const speed = isBoss(enemy.kind) ? 2.65 : enemy.kind === 'spear' ? 3.2 : this.enemies.length <= 3 ? 3.7 : 2.8;
      const next = this.slide(enemy.pos, add(enemy.pos, velocity, speed * STEP / 1000));
      enemy.retreating = canRetreat;
      enemy.walking = length(delta(next, enemy.pos)) > 0.002;
      enemy.pos = next;
    }
  }

  private telegraph(enemy: Enemy, distance: number) {
    const rules = ENEMIES[enemy.kind];
    const isSpear = enemy.kind === 'spear';
    const isSoldier = enemy.kind === 'soldier';
    const volley = enemy.kind === 'captain' || (enemy.kind === 'lord' && enemy.volleyNext === true);
    const combo = enemy.kind === 'lord' && enemy.opened && !volley;
    const range = isSpear ? 5.7 : volley ? 7.8 : enemy.kind === 'bow' ? (this.enemies.length <= 3 ? 2.4 : 7.1)
      : enemy.kind === 'shield' ? 2.15
      : rules.radius - (isSoldier ? 0.18 : 0.4);
    if (distance > range || !this.clearPath(enemy.pos, this.player)) return false;
    if (isTwin(enemy.kind) && (enemy.kind !== this.twinTurn || this.ms < this.twinReadyAt)) return false;
    const live = this.enemies.filter(e => e !== enemy && e.warning && (e.kind === 'soldier') === isSoldier);
    const locked = live.some(e => e.chainVolley || e.warning?.move === 'volley');
    if (locked || live.length + (volley || combo ? 2 : 1) > 2) return false;
    if (isSoldier && this.enemies.some(e => e.kind === 'lord' && e.opened && e.openingAt! + 1000 > this.ms &&
      length(delta(e.pos, this.player)) <= 4)) return false;
    if (volley) return this.startVolley(enemy, live);
    const firstTell = this.stage.number === 1 && isSoldier && enemy.id <= 3 && !enemy.lastWarning;
    const warning: Warning = { pos: { ...enemy.pos }, start: this.ms, impact: this.ms + (firstTell ? 800 : rules.tell), radius: rules.radius };
    if (isBoss(enemy.kind)) warning.move = 'sweep';
    if (isSpear) {
      if (this.ms - Math.max(this.lastSpearTell, this.lastSpearImpact - 200) < 700) return false;
      if (this.stage.number === 4 && !this.firstSpearSeen &&
        this.enemies.some(e => e.kind === 'spear' && e.id < enemy.id)) return false;
      const direction = length(enemy.facing) ? enemy.facing : { x: 0, z: 1 };
      let reach = SPEAR_REACH;
      while (reach > 0 && !this.clearPath(enemy.pos, add(enemy.pos, direction, reach))) reach -= 0.2;
      if (reach + PLAYER_RADIUS < distance) return false;
      warning.direction = direction;
      warning.reach = reach;
      const side = perpendicular(direction);
      // Find a lateral exit with room for a four-metre band shared with existing charge tracks.
      const exits = [-1, 1].some(sign => {
        const exit = add(this.player, side, sign * 2.95);
        const strip = [-2, 0, 2].map(n => add(exit, direction, n));
        return this.clearPath(this.player, exit) && strip.every(p => this.walkable(p) &&
          live.every(e => warningsFor(e).every(tell => !this.threatens(tell, p))));
      });
      if (!exits) return false;
      this.lastSpearTell = this.ms;
      this.firstSpearSeen = true;
    } else if (enemy.kind === 'bow' || enemy.kind === 'shield') {
      warning.move = enemy.kind === 'bow' ? 'shot' : 'push';
      warning.direction = enemy.facing;
      warning.reach = warning.move === 'shot' ? distance + 1.8 : 2.5;
      if (!this.hasExit([warning], live)) return false;
    } else if (warning.move === 'sweep' && enemy.kind !== 'general') {
      if (!this.hasExit([warning], live)) return false;
    }
    enemy.attackAt = this.ms;
    enemy.disabledSides = 0;
    enemy.chainVolley = combo;
    enemy.warning = warning;
    return true;
  }

  private startVolley(enemy: Enemy, live: Enemy[], chained = false) {
    const direction = length(enemy.facing) ? enemy.facing : { x: 0, z: 1 };
    const side = perpendicular(direction);
    const reversed = enemy.kind === 'captain' && enemy.hp < enemy.maxHp / 2;
    const make = (sign: number, delay: number): Warning => ({
      pos: add(enemy.pos, side, sign * VOLLEY_OFFSET), direction, reach: 10.4, move: 'volley', side: sign > 0 ? 'L' : 'R',
      radius: ARROW_HALF_WIDTH, start: this.ms, impact: this.ms + delay, damage: 18, reverse: reversed,
    });
    const first = make(reversed ? -1 : 1, 1000);
    const second = make(reversed ? 1 : -1, 1450);
    if (!chained && !this.hasExit([first, second], live)) return false;
    if (!chained) { enemy.attackAt = this.ms; enemy.disabledSides = 0; }
    enemy.warning = first;
    enemy.secondWarning = second;
    enemy.volleyNext = false;
    return true;
  }

  private hasExit(planned: readonly Warning[], active: readonly Enemy[]) {
    const tracks = [...planned, ...active.flatMap(warningsFor)];
    return EXIT_AXES.some(axis => {
      const exit = add(this.player, axis, 3.4);
      const side = perpendicular(axis);
      const a = add(exit, side, -2), b = add(exit, side, 2);
      return this.clearPath(this.player, exit) && this.clearPath(a, b) &&
        [a, add(exit, side, -1), exit, add(exit, side), b]
          .every(p => tracks.every(tell => !this.threatens(tell, p)));
    });
  }

  private threatens(warning: Warning, point: Point) {
    if (warning.direction && warning.reach !== undefined) {
      return inTrack(point, warning.pos, warning.direction, warning.reach, warning.radius, PLAYER_RADIUS);
    }
    return length(delta(point, warning.pos)) <= warning.radius + (warning.move === 'sweep' ? PLAYER_RADIUS : 0);
  }

  private land(enemy: Enemy, warning: Warning) {
    // Simulation is the only damage authority. Reject stale, early and duplicate
    // animation callbacks, including the alternate short-banner F18 hand-off.
    if (enemy.warning !== warning || this.ms < warning.impact || enemy.lastImpactAt === warning.impact) return;
    enemy.lastImpactAt = warning.impact;
    if (this.ms >= this.invulnerableUntil) {
      if (this.rolling) {
        const window = this.orders.includes('perfect') ? 220 : 150;
        if (this.ms - this.rolling.start <= window && this.threatens(warning, this.rolling.origin)) {
          this.score.dodge(this.ms);
          this.ironShield = cardValue(this.ranks, 'armor');
          this.ironUntil = this.ms + 3000;
          this.effect('dodge', this.player, 1);
          this.signal?.('dodge');
        }
      } else if (this.threatens(warning, this.player) && this.clearPath(warning.pos, this.player)) {
        const damage = enemyDamage(enemy.kind, this.stage.endless, warning.damage);
        const fromOpening = Math.min(this.openingShield, damage);
        const fromIron = Math.min(this.armorShield, damage - fromOpening);
        this.openingShield -= fromOpening;
        this.ironShield -= fromIron;
        const wound = damage - fromOpening - fromIron;
        this.health = Math.max(0, this.health - wound);
        this.invulnerableUntil = this.ms + 450;
        this.cancelCharge();
        this.score.hit();
        this.action = this.effect('hit', this.player, 0.8, unit(delta(this.player, warning.pos)), wound);
        this.signal?.(wound ? 'hit' : 'guard');
        if (this.health === 0) {
          this.fallenTo = ENEMIES[enemy.kind].name;
          this.settle('lost');
        }
      }
    }
    if ((enemy.kind === 'spear' || warning.move === 'push') && warning.direction && warning.reach !== undefined) {
      if (enemy.kind === 'spear') this.lastSpearImpact = this.ms;
      const target = add(warning.pos, warning.direction, warning.move === 'push' ? 1.06 : warning.reach);
      enemy.dash = { from: warning.pos, to: this.slide(warning.pos, target), start: this.ms };
    }
    enemy.lastWarning = warning;
    if (enemy.secondWarning) {
      enemy.warning = enemy.secondWarning;
      enemy.secondWarning = undefined;
      return;
    }
    if (warning.move === 'sweep' && enemy.chainVolley && this.phase === 'battle') {
      this.startVolley(enemy, [], true);
      return;
    }
    enemy.warning = null;
    enemy.recovering = true;
    enemy.recovery = this.ms + (enemy.kind === 'lord' && enemy.opened ? 1800 : ENEMIES[enemy.kind].recovery) +
      (enemy.extraRecovery ?? 0);
    enemy.chainVolley = false;
    enemy.extraRecovery = 0;
    if (enemy.kind === 'lord') enemy.volleyNext = !enemy.opened && warning.move === 'sweep';
    if (isTwin(enemy.kind)) {
      const other = this.enemies.find(e => e !== enemy && isTwin(e.kind));
      this.twinTurn = other?.kind ?? enemy.kind;
      this.twinReadyAt = this.ms + 300;
    }
    if (isBoss(enemy.kind) && enemy.markedAtHalf && !this.marked(enemy)) {
      enemy.markUntil = this.ms + MARK_MS;
    }
  }

  private tryWin() {
    for (const { id, points, execution } of this.credits.sort((a, b) => a.id - b.id)) {
      this.score.kill(id, points, this.ms, execution);
    }
    this.credits.length = 0;
    if (this.phase === 'battle' && this.ms >= MINIMUM_MS && this.pending === 0 && this.enemies.length === 0) {
      this.readyAt = { crescent: 0, roll: 0, charge: 0 };
      if (this.arrivals.some(e => isBoss(e.kind))) this.health = Math.min(100, this.health + 20);
      this.score.finish(this.stage.number);
      this.settle('won');
    }
  }

  readResult(outcome: 'won' | 'lost'): BattleResult {
    return Object.freeze({
      outcome, stage: this.stage.number, cleared: this.stage.number - (outcome === 'won' ? 0 : 1), ms: this.ms, kills: this.kills,
      bestChain: this.score.bestChain, health: this.health, rage: this.rage,
      parts: Object.freeze({ ...this.score.parts }), total: this.score.total,
    });
  }

  private settle(outcome: 'won' | 'lost') {
    this.phase = outcome;
    this.cancelCharge();
    if (outcome === 'won') this.delayed = [];
    this.result = this.readResult(outcome);
    this.onResult?.(this.result);
  }

  private effect(kind: EffectKind, pos: Point, radius: number, direction = this.facing, amount?: number) {
    const effect: Effect = { kind, at: this.ms, pos: { ...pos }, radius, angle: Math.atan2(direction.z, direction.x), amount };
    this.effects.push(effect);
    return effect;
  }
}

export function enemyDamage(kind: EnemyKind, layer = 0, base: number = ENEMIES[kind].damage) {
  return kind === 'soldier' ? base : Math.round(base * (1000 + 35 * layer) / 1000);
}
