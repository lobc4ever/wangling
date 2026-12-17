import type { CourtyardBattle, Enemy } from './battle.ts';
import { isBoss, isTwin } from './waves.ts';

export type Motion = { clip: string; ms: number; blend?: number };
const at = (clip: string, ms: number): Motion => ({clip, ms: Math.max(0, ms)});
const contacts = [180, 420, 720];
export const LONG_START = 2400, LONG_END = 2800;

// Sample from the simulation clock, including the restored roll and the contact
// that actually landed. Pausing or missing a render cannot advance a hit.
export function heroMotion(b: CourtyardBattle): Motion {
  const a = b.action, age = a ? b.ms - a.at : Infinity;
  if (b.rollStart !== undefined) return at('Roll', (b.ms - b.rollStart) * 405 / 240);
  if (a?.kind === 'roll' && age < 515) return at('Roll', 405 + age - 240);
  if (a?.kind === 'hit' && age < 400) return at('Recoil', age + 40);
  const running = b.runMs, long = running >= LONG_START;
  const attack = long ? 'Run_Long_Attack' : b.walking ? 'Run_Attack' : 'Three_Beats';
  if (a?.kind === 'auto' && age < (a.beat === 2 ? 400 : 225)) {
    return at(attack, age + contacts[a.beat ?? 0]);
  }
  if (a && ['crescent','charge','shock','execute'].includes(a.kind) && age < 410) {
    return at('Three_Beats', age + (a.kind === 'crescent' ? 420 : 720));
  }
  if (b.chargeAt !== null) return at('Three_Beats', 525 + Math.min(98, (b.ms-b.chargeAt)*.12));
  const wind = b.windup;
  if (wind) return at(attack, contacts[wind.beat] - (1-wind.amount)*80);
  if (long) return {clip:'Run_Long', ms:running, blend:Math.min(1,(running-LONG_START)/(LONG_END-LONG_START))};
  if (b.walking) return at('Run', running);
  if (b.ms-b.brakeAt < 1800) return at('Run_Brake', b.ms-b.brakeAt);
  return at('Rest', b.ms);
}

export function enemyMotion(b: CourtyardBattle, e: Enemy): Motion {
  const k=e.kind, now=b.ms, age=now-(e.spawnedAt ?? 0);
  const sinceHit=now-(e.lastHitAt ?? -Infinity);
  if (e.hp <= 0) return at('Death', sinceHit);
  if (isTwin(k) && e.partnerLostAt !== undefined && now-e.partnerLostAt < 1000)
    return at('PartnerFallPause', now-e.partnerLostAt);
  if (k==='lord' && e.openingAt !== undefined && now-e.openingAt < 1000)
    return at('PhaseShift_Unfurl', now-e.openingAt);
  const w=e.warning ?? (e.recovering || e.dash ? e.lastWarning : undefined);
  if (w) {
    const t=now-w.start, recovery=now-w.impact;
    switch (k) {
      case 'lord':
        if (e.opened) return at('Combo_P2', now-(e.attackAt ?? (w.start-(w.move==='volley'?1200:0))));
        return at(w.move==='volley'?'TwinLine_P1':'Sweep_P1',t);
      case 'captain':
        if (t<1000) return at('TwinBoltWindup',t);
        if (t<=1450) return at(w.reverse?'TwinBoltFire_RL':'TwinBoltFire_LR',t-1000);
        return at('Recovery',t-1450);
      case 'soldier': return at('Attack',recovery<0 ? t*650/(w.impact-w.start) : 650+recovery);
      case 'spear':
        if (recovery<0) return at('ChargeWindup',t);
        return e.dash ? at('ChargeThrust',recovery) : at('ChargeRecovery', (recovery-180)*1100/920);
      case 'shield':
        if (recovery<0) return at('BashWindup',t);
        return recovery<300 ? at('BashForward',recovery) : at('BashRecovery',(recovery-300)*1000/700);
      case 'bow':
        if (recovery<0) return at('AimHold',t);
        return recovery<200 ? at('ShootRelease',recovery) : at('Recovery',recovery-200);
      case 'general':
      case 'long':
      case 'short':
        // Short's F48..F66 are already in SweepWindup. Never queue SweepAttack after it.
        if (recovery<=0) return k!=='short' && recovery>=-300
          ? at('SweepAttack', recovery+300) : at('SweepWindup',t);
        return at('SweepRecovery',recovery);
    }
  }
  const suffix=k==='lord' ? e.opened?'_P2':'_P1' : '';
  if (sinceHit<325) return at(e.blocked?'ShieldBlockHit':'Hit'+suffix,sinceHit);
  if (isBoss(k) && k!=='lord' && b.marked(e)) {
    const elapsed=1800-(e.markUntil-now);
    return elapsed<650 ? at('Stagger',elapsed) : at('Executable',elapsed-650);
  }
  if (isBoss(k) && age<450 && !e.walking) {
    const duration = k==='general'?2400:k==='captain'?1467:k==='lord'?1700:2000;
    return at('Intro',age*duration/450);
  }
  if (e.retreating) return at('RetreatStep',age%700);
  if (e.walking && isTwin(k) && b.enemies.some(other=>other!==e && isTwin(other.kind) && other.warning))
    return at('CircleStep',age);
  return at((e.walking?'Move':'Idle')+suffix,age);
}
