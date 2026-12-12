import { clamp } from './field.ts';
import type { CourtyardBattle, Enemy } from './battle.ts';
import type { AtlasEnemy } from './waves.ts';

export function heroPose(battle: CourtyardBattle) {
  let latest = battle.effects.length - 1;
  while (latest >= 0 && battle.effects[latest].kind === 'dust') latest--;
  const effect = battle.effects[latest];
  const age = (battle.ms - (effect?.at ?? -1000)) / 1000;
  const action = effect?.kind;
  const gait = battle.walking ? Math.sin(battle.ms * 0.021) : 0;
  const swing = Math.sin(Math.PI * clamp(age / 0.26, 0, 1));
  if (battle.phase === 'lost') return { tilt: -1.32, leg: 0, arm: 0, yaw: 0 };
  if (battle.chargeAt !== null) return { tilt: -0.22, leg: 0, arm: -0.65, yaw: -0.4 };
  if (action === 'roll' && age < 0.24) return { tilt: Math.PI * 2 * age / 0.24, leg: -0.5, arm: -0.65, yaw: 0 };
  const attack = action === 'auto' || action === 'charge' || action === 'crescent' || action === 'execute' || action === 'shock';
  return { tilt: action === 'hit' ? -0.32 * swing : battle.walking ? 0.08 : 0,
    leg: gait * 0.52, arm: attack ? -1.55 * swing : -gait * 0.35, yaw: attack ? swing * 0.75 : 0 };
}

export function enemyPose(enemy: Enemy, ms: number) {
  const gait = enemy.walking ? Math.sin(ms * 0.015 + enemy.id * 0.92) : 0;
  if (enemy.dash) return { tilt: 0.33, leg: 0.56, arm: -1.35, yaw: 0 };
  if (enemy.warning) {
    const progress = clamp((ms - enemy.warning.start) / (enemy.warning.impact - enemy.warning.start), 0, 1);
    return { tilt: enemy.kind === 'spear' ? 0.17 : -0.16 - (enemy.kind === 'general' ? progress * 0.24 : 0),
      leg: 0, arm: -0.65 - progress * 0.95, yaw: -0.22 };
  }
  if (enemy.recovering && enemy.kind === 'general') return { tilt: 0.42, leg: 0.12, arm: -0.38, yaw: 0 };
  return { tilt: enemy.walking ? 0.06 : 0, leg: gait * 0.43, arm: gait * 0.37, yaw: 0 };
}
export type Pose = ReturnType<typeof heroPose>;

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
