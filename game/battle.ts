import { add, BOUNDS, clamp, delta, dot, inBounds, length, START, unit } from './field.ts';
import type { Point } from './field.ts';
import { courtyardArrivals, LIVE_LIMIT, MINIMUM_MS, TARGET_MS } from './waves.ts';
import type { Arrival } from './waves.ts';
import { Score } from './score.ts';
import type { ScoreParts } from './score.ts';

export type Phase = 'ready' | 'battle' | 'paused' | 'countdown' | 'won' | 'lost';
export type Move = 'auto' | 'crescent' | 'roll' | 'charge' | 'execute' | 'shock';
export type EffectKind = Move | 'hit' | 'dodge' | 'dust';
export interface Effect { kind: EffectKind; at: number; pos: Point; radius: number; angle: number }
export interface Enemy {
  id: number;
  pos: Point;
  facing: Point;
  hp: number;
  maxHp: number;
  markUntil: number;
  markedAtHalf: boolean;
  recovery: number;
  warning: { pos: Point; impact: number } | null;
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

const STEP = 10;
const SPEED = 5;
const ATTACK_RADIUS = 1.15;
const TELL_MS = 650;
const MARK_MS = 1800;
const COOLDOWN = { crescent: 2300, roll: 1150, charge: 1600 };
type Cooldown = keyof typeof COOLDOWN;
const ROUTES: Point[][] = [
  [{x: 2, z: -7.7}, {x: 4.3, z: -12}, {x: 6.4, z: -17}, {x: 7.5, z: -20}],
  [{x: -7.7, z: -8}, {x: -7.7, z: -13.6}, {x: -7.1, z: -20}, {x: -7.7, z: 2}],
  [{x: -4.8, z: 8.8}, {x: 1.2, z: 8.8}, {x: 6.4, z: 8.8}, {x: -7.4, z: 4}],
  [{x: 0.4, z: 8.2}, {x: -5.2, z: 8.8}, {x: 6.4, z: 8.8}, {x: -7.4, z: 4}],
];

export class CourtyardBattle {
  phase: Phase = 'ready';
  ms = 0;
  countdown = 0;
  health = 100;
  rage = 0;
  player: Point = { ...START };
  heading: Point = { x: 0, z: -1 };
  facing: Point = { x: 0, z: -1 };
  walking = false;
  startedMoving = false;
  chargeAt: number | null = null;
  effects: Effect[] = [];
  enemies: Enemy[] = [];
  score = new Score();
  kills = 0;
  result: BattleResult | null = null;
  readonly arrivals = courtyardArrivals();
  private cursor = 0;
  private running = false;
  private stepped = 0;
  private invulnerableUntil = 0;
  private lockedUntil = 0;
  private rolling: { direction: Point; origin: Point; start: number } | null = null;
  private nextAuto = 0;
  private lastAuto = -Infinity;
  private autoStep = 0;
  private autoHits = 0;
  private readyAt = { crescent: 0, roll: 0, charge: 0 };
  private readonly onResult?: (result: BattleResult) => void;

  constructor(onResult?: (result: BattleResult) => void) {
    this.onResult = onResult;
  }

  get pending() { return this.arrivals.length - this.cursor; }
  get nextArrival() { return this.arrivals[this.cursor]; }
  get nextLocation() { return this.nextArrival && this.spawnPosition(this.nextArrival); }
  get cooldowns() { return COOLDOWN; }
  get targetMs() { return TARGET_MS; }
  get attackRadius() { return ATTACK_RADIUS; }
  get tellMs() { return TELL_MS; }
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

  move(target: Point) {
    if (this.phase !== 'battle') return;
    const direction = unit(delta(inBounds(target), this.player));
    if (length(direction) < 0.001) return;
    this.heading = direction;
    this.running = this.startedMoving = true;
  }

  roll(target: Point) {
    if (!this.canAct() || this.remaining('roll')) return false;
    const direction = unit(delta(target, this.player));
    this.facing = length(direction) ? direction : this.heading;
    this.rolling = { direction: this.facing, origin: { ...this.player }, start: this.ms };
    this.readyAt.roll = this.ms + COOLDOWN.roll;
    this.cancelCharge();
    this.effect('roll', this.player, 0.65, this.facing);
    return true;
  }

  crescent(direction: Point) {
    if (!this.canAct() || this.chargeAt !== null || this.remaining('crescent')) return false;
    this.facing = direction;
    this.readyAt.crescent = this.ms + COOLDOWN.crescent;
    this.strike('crescent', 42, 3.6, direction, 140);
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
    this.strike('charge', Math.round(18 + 51 * clamp((held - 280) / 540, 0, 1)), 2.8);
    return true;
  }

  cancelCharge() { this.chargeAt = null; }

  marked(enemy: Enemy) { return enemy.markUntil > this.ms; }

  executable(enemy: Enemy) {
    return this.marked(enemy) && length(delta(enemy.pos, this.player)) <= 6;
  }

  execute(chosen?: Enemy) {
    if (!this.canAct() || this.chargeAt !== null) return false;
    const enemy = chosen ?? this.nearest(this.enemies.filter(e => this.executable(e)));
    if (!enemy || !this.enemies.includes(enemy) || !this.executable(enemy)) return false;
    const approach = unit(delta(enemy.pos, this.player));
    this.player = inBounds(add(enemy.pos, approach, -0.55));
    this.facing = approach;
    this.lockedUntil = this.invulnerableUntil = this.ms + 350;
    this.effect('execute', enemy.pos, 1.45, approach);
    this.damage(enemy, enemy.hp, 'execute');
    this.tryWin();
    return true;
  }

  shock() {
    if (!this.canAct() || this.chargeAt !== null || this.rage < 100) return false;
    this.rage = 0;
    this.lockedUntil = this.invulnerableUntil = this.ms + 600;
    this.strike('shock', 105, 5);
    return true;
  }

  private canAct() {
    return this.phase === 'battle' && this.ms >= this.lockedUntil && !this.rolling;
  }

  private step() {
    this.score.expire(this.ms);
    this.effects = this.effects.filter(e => this.ms - e.at < 650);
    this.spawn();
    this.movePlayer();
    this.auto();
    this.moveEnemies();
    this.tryWin();
  }

  private movePlayer() {
    this.walking = false;
    if (this.rolling) {
      this.player = inBounds(add(this.player, this.rolling.direction, 3 * STEP / 240));
      if (this.ms - this.rolling.start >= 240) this.rolling = null;
      return;
    }
    if (!this.running || this.chargeAt !== null || this.ms < this.lockedUntil) return;
    const next = inBounds(add(this.player, this.heading, SPEED * STEP / 1000));
    this.walking = length(delta(next, this.player)) > 0.001;
    this.player = next;
    if (this.walking && this.ms - this.lastAuto > 150) this.facing = this.heading;
  }

  private spawnPosition(arrival: Arrival): Point {
    const lane = arrival.lane;
    const offset = arrival.route === 0 ? { x: lane * -0.38, z: lane * -1.02 }
      : arrival.route === 1 ? { x: lane * 0.45, z: lane * -0.94 }
      : { x: (lane - 1) * 0.96, z: (lane % 2) * 0.73 };
    const locations = ROUTES[arrival.route].map(anchor => inBounds(add(anchor, offset)));
    const preferred = locations.filter(p => length(delta(this.player, p)) >= 3);
    return preferred.find(p => this.enemies.every(e => length(delta(e.pos, p)) > 0.52))
      ?? preferred[0] ?? { x: BOUNDS.left, z: BOUNDS.north };
  }

  private spawn() {
    while (this.nextArrival && this.nextArrival.due <= this.ms && this.enemies.length < LIVE_LIMIT) {
      const arrival = this.nextArrival;
      const pos = this.spawnPosition(arrival);
      this.enemies.push({
        id: arrival.id, pos, facing: unit(delta(this.player, pos)), hp: arrival.hp, maxHp: arrival.hp,
        recovery: this.ms + 450, markUntil: 0, markedAtHalf: false, warning: null, walking: true,
      });
      this.cursor++;
      this.effect('dust', pos, 0.65);
    }
  }

  private nearest(enemies: Enemy[]) {
    return enemies.reduce<Enemy | undefined>((best, enemy) =>
      !best || length(delta(enemy.pos, this.player)) < length(delta(best.pos, this.player)) ? enemy : best, undefined);
  }

  private auto() {
    if (!this.canAct() || !this.walking || this.chargeAt !== null || this.ms < this.nextAuto) return;
    const step = this.ms - this.lastAuto > 1050 ? 0 : this.autoStep;
    const radius = step === 2 ? 2.1 : 1.7;
    const target = this.nearest(this.enemies.filter(e => length(delta(e.pos, this.player)) <= radius));
    if (!target) return;
    this.facing = unit(delta(target.pos, this.player));
    this.lastAuto = this.ms;
    this.nextAuto = this.ms + [240, 300, 360][step];
    this.autoStep = (step + 1) % 3;
    this.strike('auto', [13, 15, 31][step], radius, this.facing, 155);
    this.autoHits++;
    if (this.autoHits % 5 === 0) {
      const available = this.nearest(this.enemies.filter(e => !this.marked(e)));
      if (available) available.markUntil = this.ms + MARK_MS;
    }
  }

  private strike(kind: Move, damage: number, radius: number, direction?: Point, degrees = 360) {
    this.effect(kind, this.player, radius, direction);
    const cone = Math.cos(degrees * Math.PI / 360);
    for (const enemy of [...this.enemies]) {
      const relative = delta(enemy.pos, this.player);
      if (length(relative) > radius) continue;
      if (direction && length(relative) > 0.001 && dot(unit(relative), direction) < cone) continue;
      this.damage(enemy, damage, kind);
      if (enemy.hp > 0 && (kind === 'shock' || (kind === 'auto' && damage === 31))) {
        enemy.pos = inBounds(add(enemy.pos, unit(relative), 0.85));
      }
    }
    this.tryWin();
  }

  private damage(enemy: Enemy, damage: number, kind: Move) {
    enemy.hp = Math.max(0, enemy.hp - damage);
    if (kind !== 'shock') this.rage = Math.min(100, this.rage + 2 + (enemy.hp === 0 ? 7 : 0));
    if (enemy.hp === 0) {
      this.kills++;
      this.score.kill(enemy.id, 10, this.ms, kind === 'execute');
      this.enemies.splice(this.enemies.indexOf(enemy), 1);
    } else if (!enemy.markedAtHalf && enemy.hp <= enemy.maxHp / 2) {
      enemy.markedAtHalf = true;
      if (!this.marked(enemy)) enemy.markUntil = this.ms + MARK_MS;
    }
  }

  private moveEnemies() {
    let warnings = this.enemies.filter(e => e.warning).length;
    for (const enemy of this.enemies) {
      if (this.phase !== 'battle') break;
      enemy.walking = false;
      if (enemy.warning) {
        if (enemy.warning.impact <= this.ms) {
          this.impact(enemy.warning.pos);
          enemy.warning = null;
          enemy.recovery = this.ms + 700;
          warnings--;
        }
        continue;
      }
      if (enemy.recovery > this.ms) continue;
      const relative = delta(this.player, enemy.pos);
      const distance = length(relative);
      if (distance > 0.001) enemy.facing = unit(relative);
      if (distance <= ATTACK_RADIUS - 0.18 && warnings < 2) {
        enemy.warning = { pos: { ...enemy.pos }, impact: this.ms + TELL_MS };
        warnings++;
        continue;
      }
      let repulsion: Point = { x: 0, z: 0 };
      for (const neighbor of this.enemies) {
        if (neighbor === enemy) continue;
        const apart = delta(enemy.pos, neighbor.pos);
        const spacing = length(apart);
        if (spacing < 0.72) repulsion = add(repulsion, spacing > 0.001 ? unit(apart) : {x: 1, z: 0}, 0.72 - spacing);
      }
      const pursuit = distance > 0.81 ? enemy.facing : { x: 0, z: 0 };
      const velocity = add(pursuit, repulsion, 1.28);
      const speed = this.enemies.length <= 3 ? 3.7 : 2.8;
      enemy.pos = inBounds(add(enemy.pos, velocity, speed * STEP / 1000));
      enemy.walking = length(velocity) > 0.18;
    }
  }

  private impact(center: Point) {
    if (this.ms < this.invulnerableUntil) return;
    if (this.rolling) {
      if (this.ms - this.rolling.start <= 150 && length(delta(this.rolling.origin, center)) <= ATTACK_RADIUS) {
        this.score.dodge(this.ms);
        this.effect('dodge', this.player, 1);
      }
      return;
    }
    if (length(delta(this.player, center)) > ATTACK_RADIUS) return;
    this.health = Math.max(0, this.health - 4);
    this.invulnerableUntil = this.ms + 450;
    this.cancelCharge();
    this.score.hit();
    this.effect('hit', this.player, 0.8);
    if (this.health === 0) this.settle('lost');
  }

  private tryWin() {
    if (this.phase === 'battle' && this.ms >= MINIMUM_MS && this.pending === 0 && this.enemies.length === 0) {
      this.readyAt = { crescent: 0, roll: 0, charge: 0 };
      this.score.finish(1);
      this.settle('won');
    }
  }

  private settle(outcome: 'won' | 'lost') {
    this.phase = outcome;
    this.cancelCharge();
    this.result = Object.freeze({
      outcome, stage: 1, cleared: outcome === 'won' ? 1 : 0, ms: this.ms, kills: this.kills,
      bestChain: this.score.bestChain, health: this.health, rage: this.rage,
      parts: Object.freeze({ ...this.score.parts }), total: this.score.total,
    });
    this.onResult?.(this.result);
  }

  private effect(kind: EffectKind, pos: Point, radius: number, direction = this.facing) {
    this.effects.push({ kind, at: this.ms, pos: { ...pos }, radius, angle: Math.atan2(direction.z, direction.x) });
  }
}
