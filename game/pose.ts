import { clamp } from './field.ts';
import type { CourtyardBattle, Enemy } from './battle.ts';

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
  if (enemy.warning) return { tilt: -0.16, leg: 0, arm: -1.15, yaw: -0.22 };
  return { tilt: enemy.walking ? 0.06 : 0, leg: gait * 0.43, arm: gait * 0.37, yaw: 0 };
}
export type Pose = ReturnType<typeof heroPose>;
