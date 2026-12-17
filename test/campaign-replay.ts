import type { CourtyardBattle } from '../game/battle.ts';
import { warningsFor } from '../game/battle.ts';
import { add, delta, dot, length, unit } from '../game/field.ts';
import { isBoss } from '../game/waves.ts';

// Play through the normal actions with fixed inputs, without granting health, rage or kills.
export function playStep(battle: CourtyardBattle) {
  if (battle.chargeAt !== null) {
    if (battle.ms - battle.chargeAt >= 820) battle.releaseCharge();
    return;
  }
  const danger = battle.enemies.flatMap(warningsFor).find(w => {
    if (w.impact - battle.ms > 145) return false;
    const rel = delta(battle.player, w.pos);
    if (!w.direction) return length(rel) <= w.radius + 0.35;
    return dot(rel, w.direction) >= -0.35 && dot(rel, w.direction) <= (w.reach ?? 0) + 0.35 &&
      Math.abs(dot(rel, { x: -w.direction.z, z: w.direction.x })) <= w.radius + 0.35;
  });
  if (danger) {
    const side = danger.direction ? { x: -danger.direction.z, z: danger.direction.x } : unit(delta(battle.player, danger.pos));
    const offset = dot(delta(battle.player, danger.pos), side);
    const first = add(battle.player, side, offset < 0 ? -4 : 4);
    const { left, right, north, south } = battle.stage.bounds;
    const target = first.x > left + 0.5 && first.x < right - 0.5 && first.z > north + 0.5 && first.z < south - 0.5
      ? first : add(battle.player, side, offset < 0 ? 4 : -4);
    if (!battle.roll(target)) battle.move(target);
    return;
  }
  const near = [...battle.enemies].sort((a, b) => length(delta(a.pos, battle.player)) - length(delta(b.pos, battle.player)));
  const foe = near[0];
  if (!foe) {
    if (battle.nextArrival && battle.nextLocation && battle.nextArrival.due - battle.ms <= 400) battle.move(battle.nextLocation);
    return;
  }
  const distance = length(delta(foe.pos, battle.player));
  const heading = unit(delta(foe.pos, battle.player));
  if (battle.execute()) return;
  if (battle.rage === 100 && (near.length > 3 || isBoss(foe.kind) || foe.kind === 'shield') &&
    distance < 4.7 && battle.shock()) return;
  if (isBoss(foe.kind) && foe.recovering && distance < 2.7 && foe.recovery - battle.ms > 850 && battle.beginCharge()) return;
  if (distance < 3.52) battle.crescent(heading);
  if (isBoss(foe.kind) && foe.warning?.move === 'sweep' && distance < 4.6) {
    battle.move(add(battle.player, heading, -5));
  } else if (foe.kind === 'shield' && distance < 1.95 && !battle.remaining('charge') && battle.ranks.fracture) {
    battle.beginCharge();
  } else {
    battle.move(add(foe.pos, heading, 0.7));
  }
}

// Pass through the second-phase windup without attacking so the capture can show both arrows.
export function watchLord(battle: CourtyardBattle) {
  const lord = battle.enemies.find(e => e.kind === 'lord' && e.hp <= 480);
  if (!lord || battle.enemies.length > 1) {
    playStep(battle);
    return;
  }
  const toward = unit(delta(lord.pos, battle.player));
  const distance = length(delta(lord.pos, battle.player));
  if (lord.warning?.move === 'sweep' && lord.warning.impact - battle.ms <= 280) {
    const exit = add(battle.player, toward, -3);
    if (!battle.roll(exit)) battle.move(exit);
  } else {
    battle.move(add(battle.player, toward, distance > 3.3 ? 1 : -1));
  }
}
