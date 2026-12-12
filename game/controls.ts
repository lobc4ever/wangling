import type { BattleResult } from './battle.ts';
import { CourtyardBattle } from './battle.ts';
import { clamp, FollowCamera, HEIGHT, WIDTH } from './field.ts';
import type { ScreenPoint } from './field.ts';

export interface Box { x: number; y: number; w: number; h: number }
export const turnBox = { x: 14, y: 17, w: 47, h: 48 };
export const executeBox = { x: 14, y: 569, w: 105, h: 53 };
export const shockBox = { x: 127, y: 569, w: 115, h: 53 };
export const pauseBox = { x: 250, y: 569, w: 96, h: 53 };
export const modalButton = { x: 65, y: 458, w: 230, h: 51 };
export type Button = 'turn' | 'execute' | 'shock' | 'pause' | 'primary';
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
  private readonly onResult?: (result: BattleResult) => void;

  constructor(onResult?: (result: BattleResult) => void) {
    this.onResult = onResult;
    this.battle = new CourtyardBattle(onResult);
    this.camera.follow(this.battle.player);
  }

  update(ms: number) {
    this.battle.advance(clamp(ms, 0, 100));
    this.camera.follow(this.battle.player);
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
    if (this.battle.phase === 'battle') return buttons.find(([, box]) => inside(p, box))?.[0] ?? null;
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
        const marker = this.camera.project(e.pos, 1.65);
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
    if (button === 'primary') {
      if (phase === 'ready') this.battle.start();
      if (phase === 'paused') this.battle.resume();
      if (phase === 'won' || phase === 'lost') {
        this.cancel();
        this.notice = '';
        this.noticeUntil = 0;
        this.battle = new CourtyardBattle(this.onResult);
        this.camera.yaw = 0;
        this.camera.follow(this.battle.player);
        this.battle.start();
      }
      return;
    }
    if (phase !== 'battle') return;
    this.lastTap = null;
    if (button === 'turn') this.camera.turn(this.battle.player);
    if (button === 'execute' && !this.battle.execute()) this.tell('靠近已亮印的骨卒');
    if (button === 'shock' && !this.battle.shock()) this.tell('怒满可放震域');
    if (button === 'pause') this.background();
  }
}
