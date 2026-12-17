import { add, clamp, delta, length } from './field.ts';
import type { Point } from './field.ts';
import type { Contact, CourtyardBattle, Enemy } from './battle.ts';
import { isBoss } from './waves.ts';
import type { AtlasEnemy } from './waves.ts';
import { sampleKeys } from './footwork.ts';
import { dart } from './choreography.ts';
import { FLASH as rollMs } from './stride.ts';

const rest = { tilt: 0, leg: 0, arm: 0, yaw: 0, twist: 0, lean: 0, lift: 0, left: 0, cloth: 0, scale: 1 };
export type Pose = typeof rest;
const smooth = (n: number) => { const t = clamp(n, 0, 1); return t * t * (3 - 2 * t); };
const vector = (angle: number) => ({ x: Math.cos(angle), z: Math.sin(angle) });

// Local holds only affect the pose. Camera, collision, gait and warnings continue on battle time.
export function heroPose(b: CourtyardBattle, swipe?: Point) {
  const gait = b.walking ? Math.sin(b.ms * 0.025) : 0;
  const m = { ...rest, tilt: b.walking ? 0.16 : 0.025 * Math.sin(b.ms / 370), leg: gait * 0.64,
    arm: -gait * 0.44, left: gait * 0.47, lift: Math.abs(gait) * 0.065,
    cloth: 0.14 * Math.sin(b.ms / 76) + (b.walking ? 0.28 : 0) };
  const a = b.action, age = a ? b.ms - a.at : Infinity;
  let facing = b.facing;
  if (b.phase === 'lost') return { ...rest, tilt: -1.32, facing };
  if (b.rollStart !== undefined && b.ms-b.rollStart < rollMs) {
    const roll = sampleKeys(dart,b.ms-b.rollStart);
    return { ...rest, tilt: roll.spine*Math.PI/180, lift: Math.max(roll.front[1],roll.rear[1]), roll, facing };
  }
  if (b.chargeAt !== null || swipe) {
    const pull = b.chargeAt === null ? 0.75 : clamp((b.ms - b.chargeAt) / 820, 0.28, 1);
    return { ...rest, tilt: -0.19 * pull, leg: -0.38, lift: -0.06, arm: -1.64 * pull,
      left: -0.62, yaw: 1.81 * pull, twist: 0.88 * pull, cloth: -0.42, facing: swipe ?? facing };
  }
  if (a && age < 540) {
    const t = Math.max(0, age - (a.hold ?? 0));
    const life = a.kind === 'shock' ? 470 : a.kind === 'execute' ? 320 : a.kind === 'charge' ? 310
      : a.kind === 'crescent' ? 275 : a.beat === 2 ? 255 : 164;
    const weight = 1 - smooth(t / life);
    const follow = smooth(t / (life*0.38)) * (1-smooth((t/life-0.42)/0.58));
    if (weight && a.kind === 'hit') {
      return { ...m, facing, tilt: -0.43 * weight, lean: 0.25 * weight, arm: -0.5, left: -0.75 };
    }
    if (weight && a.kind !== 'roll') {
      const reverse = a.beat === 1 ? -1 : 1;
      const overhead = a.kind === 'charge' || a.kind === 'execute';
      const wide = a.kind === 'crescent' || a.beat === 2;
      facing = vector(a.angle);
      m.arm = m.arm * (1 - weight) - weight * (overhead ? 1.68 : 1.1) + 0.36 * follow;
      m.left = -0.46 * weight + follow * 0.66;
      // Counter-rotate the wrist and the torso to present the edge along +Z at contact.
      m.yaw = (1.44 + reverse * 0.26) * weight - reverse * (overhead ? 0.21 : 0.61) * follow;
      m.twist = -reverse * (weight * 0.25 + follow * (wide ? 1.1 : 0.65));
      m.tilt = weight * (overhead ? 0.52 : wide ? 0.33 : 0.24);
      m.lean = reverse * (wide ? 0.28 : 0.15) * weight;
      m.cloth += reverse * (weight * 0.35 + follow * 0.63);
      m.leg = m.leg * (1-weight*0.55) + reverse * 0.41 * weight;
      if (a.kind === 'shock') {
        m.leg = -0.57 * weight; m.left = m.arm = -1.76 * weight;
        m.lift = -0.11 * weight; m.twist = (1 - weight) * Math.PI * 2; m.lean = 0;
      }
    }
  }
  const prep = b.windup;
  if (prep && age > 135) {
    const pull = prep.amount * (prep.beat === 1 ? -1 : 1);
    m.twist += (0.89 * Math.sign(pull) - m.twist) * prep.amount;
    m.yaw += (1.16 + Math.sign(pull) * 0.72 - m.yaw) * prep.amount;
    m.arm += (-1.25 - m.arm) * prep.amount;
    m.lean = -0.28 * pull; m.cloth -= 0.5 * pull; facing = prep.toward;
  }
  return { ...m, facing };
}

export function enemyPose(enemy: Enemy, ms: number) {
  const gait = enemy.walking ? Math.sin(ms * 0.015 + enemy.id * 0.92) : 0;
  if (enemy.dash) return { ...rest, tilt: 0.33, leg: 0.56, arm: -1.35 };
  if (enemy.warning) {
    const p = smooth((ms - enemy.warning.start) / (enemy.warning.impact - enemy.warning.start));
    return { ...rest, tilt: enemy.kind === 'spear' ? 0.17 + p * 0.14 : -0.16 - (enemy.kind === 'general' ? p * 0.27 : 0),
      leg: -p * 0.22, arm: -0.65 - p * 1.2, yaw: -0.22, twist: -0.45 * p, left: -0.35 };
  }
  if (enemy.recovering && enemy.kind === 'general') return { ...rest, tilt: 0.49, leg: 0.12, arm: -0.38 };
  const follow = 1 - smooth((ms - (enemy.lastWarning?.impact ?? -1000)) / 210);
  return { ...rest, tilt: enemy.walking ? 0.09 : follow * 0.33, leg: gait * 0.52,
    arm: gait * 0.37 - follow * 1.18, left: -gait * 0.37, twist: follow * 0.38 };
}

// Dead models are kept outside the simulation. Reuse their current render slots for <=180 ms.
export function castOnScreen(b: CourtyardBattle, reduced: boolean) {
  const actors = [...b.enemies];
  const hits = new Map<number, { hit: Contact; age: number; hold: number }>();
  let slots = reduced ? 0 : 8;
  for (let i = b.effects.length - 1; i >= 0; i--) {
    const e = b.effects[i], age = b.ms - e.at;
    if (age >= 180) break;
    for (const hit of e.contacts ?? []) {
      if (hits.has(hit.id)) continue;
      hits.set(hit.id, { hit, age, hold: e.hold ?? 0 });
      if (slots && hit.fallen) { actors.push(hit.fallen); slots--; }
    }
  }
  return actors.map(enemy => {
    const pose = enemyPose(enemy, b.ms), react = hits.get(enemy.id);
    let pos = enemy.pos;
    if (react) {
      const { hit, age, hold } = react;
      const t = smooth((age - hold) / (180 - hold));
      const power = hit.blocked || isBoss(enemy.kind) || enemy.warning ? 0.28 : 1;
      pose.lean += (enemy.id % 2 ? 1 : -1) * (1 - t) * 0.36 * power;
      if (hit.killed) {
        pose.scale = 1 - smooth((age - 85) / 95);
        pose.tilt = -0.35 - t * 1.18;
        pose.twist = t * 0.7;
        pose.arm = -0.7; pose.leg = 0.42;
        pos = add(hit.pos, hit.away, t * 0.78);
      } else {
        pose.tilt -= (1 - t) * 0.34 * power;
        // Ease the visual displacement only when the simulation actually pushed this target.
        if (length(delta(enemy.pos, hit.pos)) > 0.55 && !enemy.dash && !isBoss(enemy.kind))
          pos = add(hit.pos, delta(enemy.pos, hit.pos), 1 - (1 - t) ** 3);
      }
    }
    return { enemy, pose, pos };
  });
}

export function atlasMotion(enemy: Enemy, role: AtlasEnemy, ms: number) {
  const t = ms / 1000;
  const tell = enemy.warning ?? (enemy.recovering && ms < enemy.recovery ? enemy.lastWarning : undefined);
  const open = enemy.openingAt === undefined ? 0 : clamp((ms - enemy.openingAt) / 1000, 0, 1);
  const cue = tell?.move ? {
    role, move: tell.move, start: tell.start / 1000,
    hit: (tell.move === 'volley' ? tell.start + 1450 : tell.impact) / 1000,
    end: Math.max(tell.impact + 120, enemy.recovery) / 1000, reverse: tell.reverse ?? false,
  } : undefined;
  return { t, cue, open, translate: false };
}
