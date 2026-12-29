import type { BattleResult, Effect, Signal } from './battle.ts';
import { CourtyardBattle, markHeight } from './battle.ts';
import { Draft, linked, PAIRS } from './cards.ts';
import type { Pick, Random } from './cards.ts';
import type { ScoreParts } from './score.ts';
import { CAMPAIGN, endlessStage } from './waves.ts';
import type { Stage } from './waves.ts';
import { add, clamp, FollowCamera, HEIGHT, WIDTH, METRE } from './field.ts';
import type { ScreenPoint } from './field.ts';

export interface Box { x: number; y: number; w: number; h: number }
export const turnBox = { x: 1, y: 0, w: 51, h: 51 };
export const executeBox = { x: 24, y: 553, w: 96, h: 84 };
export const shockBox = { x: 132, y: 553, w: 96, h: 84 };
export const pauseBox = { x: 240, y: 553, w: 96, h: 84 };
export const modalButton = { x: 65, y: 458, w: 230, h: 51 };
export const draftBoxes = [162, 284, 392].map((y,i) => ({ x: 6, y, w: 348, h: i === 0 ? 115 : 101 }));
export const draftConfirm = { x: 4, y: 534, w: 180, h: 51 };
const draftButtons = ['pick1', 'pick2', 'pick3'] as const;
export type Button = 'turn' | 'execute' | 'shock' | 'pause' | 'primary' | typeof draftButtons[number];
export interface RunResult extends BattleResult { stages: readonly BattleResult[] }
export interface RunEvents {
  onSignal?: Signal;
  onDraft?: (offer: readonly Pick[]) => void;
  onFinish?: (result: RunResult) => void;
  onDown?: () => void;
  onCheckpoint?: () => void;
}
const buttons: [Button, Box][] = [
  ['turn', turnBox], ['execute', executeBox], ['shock', shockBox], ['pause', pauseBox],
];
function inside(p: ScreenPoint, b: Box) {
  return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
}
interface Contact {
  id: number;
  first: ScreenPoint;
  swipeEnd: ScreenPoint;
  at: number;
  choice: Button | null;
  type: 'undecided' | 'swipe' | 'held';
}

export class CourtyardRun {
  readonly camera = new FollowCamera();
  battle: CourtyardBattle;
  notice = '';
  private noticeUntil = 0;
  private contact: Contact | null = null;
  private lastTap: { point: ScreenPoint; at: number } | null = null;
  private records: BattleResult[] = [];
  private draft: Draft;
  selected = -1;
  summary: RunResult | null = null;
  pendingLink = '';
  reviveUsed = false;
  private completedScore = 0;
  leftHanded = false;
  reducedEffects = false;
  ink:'off'|'mid'|'high'='high';
  private stageIndex = 0;
  private impact?: { cast: Effect; start: number; hold: number; shake: number };

  // Invoked after drawing the first frame of the expanding wave. A dropped
  // frame must never cause a second hit or rewind a warning / cooldown.
  readonly onShockImpact = (at: number, hold: number, shake: number) => {
    const { action, ms } = this.battle;
    if (action?.kind !== 'shock' || this.impact?.cast === action || ms < at || ms - at > 80) return;
    this.impact = { cast: action, start: ms, hold, shake };
  };

  get shockPoseAge() {
    const p = this.impact;
    if (!p || p.cast !== this.battle.action) return;
    const elapsed = this.battle.ms - p.start;
    if (elapsed < 0 || elapsed >= p.hold + 160) return;
    // Hold the sampled pose, then catch up smoothly before recovery ends.
    return this.battle.ms - p.cast.at - Math.min(elapsed, p.hold) *
      clamp(1 - (elapsed - p.hold) / 160, 0, 1);
  }

  private readonly onResult?: (result: BattleResult) => void;
  private readonly random: Random;
  private readonly events: RunEvents;
  private readonly stages: readonly Stage[];

  constructor(onResult?: (result: BattleResult) => void, random: Random = Math.random,
    events: RunEvents = {}, stages: readonly Stage[] = CAMPAIGN) {
    this.onResult = onResult;
    this.random = random;
    this.events = events;
    this.stages = stages;
    this.draft = new Draft(random);
    this.battle = this.makeBattle();
    this.camera.follow(this.battle.player);
  }

  get swipe() {
    const c = this.contact;
    if (c?.type === 'swipe' && !this.battle.remaining('crescent')) {
      return this.camera.groundDirection(c.swipeEnd.x - c.first.x, c.swipeEnd.y - c.first.y);
    }
  }
  get offer() { return this.draft.options; }
  get down() { return this.battle.phase === 'lost' && !this.summary; }
  get pressed() { return this.contact?.choice; }
  get actionBoxes() {
    return this.leftHanded ? { execute: pauseBox, pause: executeBox } : { execute: executeBox, pause: pauseBox };
  }
  snapshot() {
    return { stageIndex: this.stageIndex, records: this.records, draft: this.draft.snapshot(),
      selected: this.selected, reviveUsed: this.reviveUsed, yaw: this.camera.yaw, battle: this.battle.snapshot(),
      notice: this.notice, noticeUntil: this.noticeUntil, pendingLink: this.pendingLink };
  }

  restore(saved: ReturnType<CourtyardRun['snapshot']>) {
    if (!Number.isSafeInteger(saved.stageIndex) || saved.stageIndex < 0 ||
        (!this.stages[saved.stageIndex] && this.stages !== CAMPAIGN) || typeof saved.reviveUsed !== 'boolean' ||
        (saved.reviveUsed && saved.battle.phase === 'lost') ||
        (saved.battle.phase === 'won') !== !!saved.draft.locked ||
        saved.records.length !== saved.stageIndex + Number(!!saved.draft.locked)) throw Error('进度不匹配');
    this.cancel();
    this.summary = null;
    this.stageIndex = saved.stageIndex;
    this.records = saved.records;
    this.draft.restore(saved.draft);
    this.selected = saved.selected;
    this.reviveUsed = saved.reviveUsed;
    this.completedScore = saved.records.slice(0, saved.stageIndex).reduce((sum, stage) => sum + stage.total, 0);
    this.notice = saved.notice;
    this.noticeUntil = saved.noticeUntil;
    this.pendingLink = saved.pendingLink;
    this.battle = this.makeBattle();
    this.battle.restore(saved.battle);
    this.camera.yaw = saved.yaw;
    this.camera.follow(this.battle.player);
  }

  revive() {
    if (this.reviveUsed || !this.down || !this.battle.revive()) return false;
    this.reviveUsed = true;
    this.cancel();
    this.events.onCheckpoint?.();
    return true;
  }

  settleNow() {
    if (this.summary || this.battle.phase === 'ready') return false;
    this.background();
    const last = this.battle.result ?? this.battle.readResult('lost');
    if (!this.offer) {
      this.records.push(last);
      this.onResult?.(last);
    }
    this.finish(last);
    return true;
  }
  get ranks() { return this.draft.ranks; }
  get total() { return this.completedScore + this.battle.score.total; }

  private makeBattle() {
    return new CourtyardBattle(result => {
      if (result.outcome === 'lost' && !this.reviveUsed && this.events.onDown) {
        this.cancel();
        this.events.onDown();
        return;
      }
      this.records.push(result);
      if (result.outcome === 'won') this.draft.open();
      if (this.offer) this.events.onCheckpoint?.();
      this.onResult?.(result);
      if (result.outcome === 'lost') this.finish(result);
      else if (this.offer) this.events.onDraft?.(this.offer);
    }, {
      signal: this.events.onSignal,
      stage: this.stages[this.stageIndex] ?? endlessStage(this.stageIndex + 1 - CAMPAIGN.length),
      health: this.records[this.records.length - 1]?.health, rage: this.records[this.records.length - 1]?.rage,
      ranks: this.draft.ranks, orders: this.draft.nextOrders,
    });
  }

  private finish(last: BattleResult) {
    const parts: ScoreParts = { kills: 0, combo: 0, skill: 0, clear: 0 };
    for (const result of this.records) {
      parts.kills += result.parts.kills;
      parts.combo += result.parts.combo;
      parts.skill += result.parts.skill;
      parts.clear += result.parts.clear;
    }
    const stages = Object.freeze([...this.records]);
    this.summary = Object.freeze({ ...last, total: this.total,
      ms: stages.reduce((sum, result) => sum + result.ms, 0), kills: stages.reduce((sum, result) => sum + result.kills, 0),
      bestChain: stages.reduce((best, result) => Math.max(best, result.bestChain), 0), parts: Object.freeze(parts), stages });
    this.events.onFinish?.(this.summary);
  }

  previewLink(index: number) {
    const choice = this.offer?.[index];
    if (choice?.kind !== 'card') return undefined;
    const projected = { ...this.ranks, [choice.id]: choice.rank };
    return PAIRS.find(pair => !linked(this.ranks, pair) && linked(projected, pair));
  }

  // Keep the offer object as the claim token for async rewards and retries.
  claimOffer(offer: readonly Pick[], index: number | 'all') {
    const before = this.ranks;
    if (this.summary || this.battle.phase !== 'won' || !this.draft.claim(offer, index)) return false;
    // Only a committed selection plays. A multi-pick has one sound, with rank-ups taking priority.
    const awarded = index === 'all' ? offer : [offer[index]];
    const upgraded = awarded.some(p => p.kind === 'card' && before[p.id] > 0);
    this.events.onSignal?.(upgraded ? 'upgrade' : 'pickup');
    this.pendingLink = PAIRS.filter(pair => !linked(before, pair) && linked(this.ranks, pair))
      .map(pair => pair.name + ' · ' + pair.hint).join(' / ');
    this.cancel();
    this.selected = -1;
    this.stageIndex++;
    if (this.stageIndex >= this.stages.length && this.stages !== CAMPAIGN) {
      this.finish(this.battle.result!);
    } else {
      this.completedScore += this.battle.result!.total;
      this.enterBattle();
      if (this.pendingLink) {
        this.notice = this.pendingLink;
        this.noticeUntil = 4500;
      }
      this.events.onCheckpoint?.();
    }
    return true;
  }

  restart() {
    this.stageIndex = 0;
    this.records = [];
    this.completedScore = 0;
    this.reviveUsed = false;
    this.draft = new Draft(this.random);
    this.selected = -1;
    this.summary = null;
    this.pendingLink = '';
    this.enterBattle();
  }

  private enterBattle() {
    this.cancel();
    this.notice = '';
    this.noticeUntil = 0;
    this.impact = undefined;
    this.battle = this.makeBattle();
    this.camera.yaw = 0;
    this.camera.follow(this.battle.player);
    this.battle.start();
  }

  update(ms: number) {
    this.battle.advance(clamp(ms, 0, 100));
    this.camera.follow(this.battle.player);
    const a = this.battle.action;
    if (a?.kind === 'shock' && this.camera.usesBattleLens) {
      const p = this.impact;
      if (p && p.cast === a && !this.reducedEffects && this.ink !== 'off' &&
          !this.battle.enemies.some(e => e.warning || e.secondWarning)) {
        const t = (this.battle.ms - p.start) / 105;
        if (t >= 0 && t < 1) this.camera.focus = add(this.camera.focus, this.camera.right,
          p.shake * (1 - t) ** 2 * Math.cos(t * 9));
      }
    } else if (!this.reducedEffects && a && (a.hold ?? 0) >= 45 && this.battle.ms - a.at < 90 &&
        !this.battle.enemies.some(e => e.warning)) {
      const amplitude = (a.kind === 'execute' || a.kind === 'shock' ? 3 : 2) / METRE;
      const t = (this.battle.ms - a.at) / 90;
      this.camera.focus = add(this.camera.focus,{x: Math.cos(a.angle),z: Math.sin(a.angle)},
        amplitude * (1 - t) ** 2 * Math.cos(t * 5));
    }
    if (this.battle.ms >= this.noticeUntil) this.notice = '';
    if (this.battle.phase !== 'battle') {
      if (this.contact && !this.contact.choice) this.cancel();
      return;
    }
    const contact = this.contact;
    if (contact && !contact.choice && contact.type === 'undecided' && this.battle.ms - contact.at >= 280) {
      this.hold(contact);
    }
  }

  private hold(contact: Contact) {
    contact.type = 'held';
    this.lastTap = null;
    if (!this.battle.beginCharge(this.battle.ms - contact.at) && this.battle.remaining('charge')) {
      this.tell('蓄斩回气中');
    }
  }

  private tell(message: string) {
    this.notice = message;
    this.noticeUntil = this.battle.ms + 1150;
  }

  private button(p: ScreenPoint) {
    if (this.battle.phase === 'battle') {
      const key = buttons.find(([, box]) => inside(p, box))?.[0];
      if (this.leftHanded && (key === 'pause' || key === 'execute')) return key === 'pause' ? 'execute' : 'pause';
      return key ?? null;
    }
    if (this.offer) {
      const row = draftBoxes.findIndex(box => inside(p, box));
      if (row >= 0) return draftButtons[row];
      return inside(p, draftConfirm) ? 'primary' : null;
    }
    if (this.battle.phase !== 'countdown' && inside(p, modalButton)) return 'primary';
    return null;
  }

  press(id: number, p: ScreenPoint) {
    if (this.contact || p.x < 0 || p.y < 0 || p.x > WIDTH || p.y > HEIGHT) return;
    const choice = this.button(p);
    if (this.battle.phase !== 'battle' && !choice) return;
    if (!choice && (p.y < 120 || p.y >= 527)) return;
    this.contact = { id, first: p, swipeEnd: p, at: this.battle.ms, type: 'undecided', choice };
  }

  drag(id: number, p: ScreenPoint) {
    const contact = this.contact;
    if (!contact || contact.id !== id || contact.choice || contact.type === 'held') return;
    if (Math.hypot(p.x - contact.first.x, p.y - contact.first.y) >= 24) {
      contact.type = 'swipe';
      contact.swipeEnd = p;
    }
  }

  release(id: number, p: ScreenPoint) {
    const contact = this.contact;
    if (!contact || contact.id !== id) return;
    this.drag(id, p);
    this.contact = null;
    if (contact.choice) {
      if (this.button(p) === contact.choice) this.activate(contact.choice);
      return;
    }
    if (this.battle.phase !== 'battle') return;
    if (contact.type === 'undecided' && this.battle.ms - contact.at >= 280) this.hold(contact);
    if (contact.type === 'held') {
      this.battle.releaseCharge();
    } else if (contact.type === 'swipe') {
      this.lastTap = null;
      const direction = this.camera.groundDirection(
        contact.swipeEnd.x - contact.first.x, contact.swipeEnd.y - contact.first.y,
      );
      if (!this.battle.crescent(direction) && this.battle.remaining('crescent')) this.tell('弦月回气中');
    } else {
      this.tap(p);
    }
  }

  private tap(p: ScreenPoint) {
    const last = this.lastTap;
    const ground = this.camera.ground(p);
    if (last && this.battle.ms - last.at <= 220 && Math.hypot(last.point.x - p.x, last.point.y - p.y) <= 28) {
      this.lastTap = null;
      if (!this.battle.roll(ground)) this.battle.move(ground);
      return;
    }
    const marked = this.battle.enemies
      .filter(e => this.battle.executable(e))
      .map(e => {
        const marker = this.camera.project(e.pos, markHeight(e.kind));
        return { e, distance: Math.hypot(p.x - marker.x, p.y - marker.y) };
      })
      .filter(({ distance }) => distance <= 24)
      .sort((a, b) => a.distance - b.distance || a.e.id - b.e.id)[0];
    if (marked && this.battle.execute(marked.e)) {
      this.lastTap = null;
      return;
    }
    this.battle.move(ground);
    this.lastTap = { point: p, at: this.battle.ms };
  }

  cancel(id?: number) {
    if (id !== undefined && this.contact?.id !== id) return;
    this.contact = null;
    this.lastTap = null;
    this.battle.cancelCharge();
  }

  background() {
    this.cancel();
    this.battle.pause();
  }

  activate(button: Button) {
    const phase = this.battle.phase;
    if (this.offer) {
      if (button === 'primary') this.claimOffer(this.offer, this.selected);
      else if (button === 'pick1' || button === 'pick2' || button === 'pick3') this.selected = draftButtons.indexOf(button);
      return;
    }
    if (button === 'primary') {
      if (phase === 'ready') this.battle.start();
      if (phase === 'paused') this.battle.resume();
      if (this.summary) this.restart();
      return;
    }
    if (phase !== 'battle') return;
    this.lastTap = null;
    if (button === 'turn') this.camera.turn(this.battle.player);
    if (button === 'execute' && !this.battle.execute()) {
      this.tell(this.battle.actionLock || (this.battle.enemies.some(e => this.battle.marked(e)) ? '靠近已亮印的敌人' : '等待斩印'));
    }
    if (button === 'shock' && !this.battle.shock()) this.tell(this.battle.actionLock || '怒满可放震域');
    if (button === 'pause') this.background();
  }
}
