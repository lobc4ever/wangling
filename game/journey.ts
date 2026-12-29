import { CourtyardRun } from './controls.ts';
import type { Button, RunEvents, RunResult } from './controls.ts';
import { recordings } from './audio-mode.ts';
import type { BattleResult, Cue, CourtyardBattle, Effect } from './battle.ts';
import { linked, PAIRS, seededRandom } from './cards.ts';
import type { Stage } from './waves.ts';
import { ENEMIES } from './waves.ts';
import { compare, gap, merge, scoreOf, validScore } from './standings.ts';
import type { PlayerScore, RecordScore } from './standings.ts';

export type Reward = 'all' | 'revive';
export type Outcome = 'complete' | 'cancel' | 'failed';
export type Access = 'allowed' | 'denied' | 'offline';
export interface Host {
  read(): string | null;
  write(data: string): void;
  video?: (kind: Reward, done: (result: Outcome) => void) => () => void;
  hasSlot?: (kind: Reward) => boolean;
  authorize?: () => Promise<Access>;
  sync?: (best: RecordScore | null, show: boolean, page: number) => void;
  friends?: PlayerScore[];
  share?: (text: string) => void;
  demo?: boolean;
  feedback?: {
    (settings: Preferences, cue: Cue | 'play' | 'pause', broken?: boolean,
      scene?: CourtyardBattle, cut?: Effect): void;
    unlock?(settings: Preferences): void;
    setVisible?(visible: boolean): void;
    dispose?(): void;
  };
}
export const SAVE_KEY = 'yanjin.journey.v1';
const defaults = { left: false, reduced: false, medium: false, inkOff: false, diagnostics: false, music: recordings, sound: true, vibrate: true };
export type Preferences = typeof defaults;
type Screen = 'hall' | 'play' | 'confirm' | 'rank' | 'settings' | 'guide' | 'collection' | 'share';
type Checkpoint = ReturnType<CourtyardRun['snapshot']>;
interface Save {
  version: 1;
  best: RecordScore | null;
  live: { id: string; seed: number; draws: number; state: Checkpoint } | null;
  settings: Preferences;
  seen: string[];
  allowed: boolean;
}
interface Events extends RunEvents { onResult?: (result: BattleResult) => void }
const newSeed = () => Math.floor(Math.random() * 0x100000000);
const runId = () => Date.now().toString(36) + '-' + newSeed().toString(36) + '-' + newSeed().toString(36);
const encode = (_: string, value: unknown) => value === -Infinity ? '@never' : value;
const decode = (key: string, value: unknown) => {
  if (['__proto__', 'constructor', 'prototype'].includes(key)) throw Error('非法字段');
  return value === '@never' ? -Infinity : value;
};
export class Journey {
  run: CourtyardRun;
  screen: Screen = 'hall';
  best: RecordScore | null = null;
  personal = '';
  previousBest: RecordScore | null = null;
  message = '';
  storageError = '';
  settings = { ...defaults };
  seen = new Set<string>();
  page = 0;
  access: Access | 'loading' | 'local' = 'local';
  shared = false;
  private previous: Screen = 'hall';
  private request?: { cancel?: () => void };
  private hidden = false;
  private allowed = false;
  private accessToken = 0;
  private active = '';
  private seed = 0;
  private draws = 0;
  private lastSave = 0;
  readonly host: Host;
  private readonly events: Events;
  private readonly stages?: readonly Stage[];
  private readonly fixedSeed?: number;

  constructor(host: Host, events: Events = {}, stages?: readonly Stage[], seed?: number) {
    this.host = host;
    this.events = events;
    this.stages = stages;
    this.fixedSeed = seed;
    this.run = this.makeRun();
    try {
      const data = host.read();
      if (!data) return;
      const saved: Save = JSON.parse(data, decode);
      if (saved.version !== 1) throw Error('版本不符');
      if (validScore(saved.best)) this.best = scoreOf(saved.best);
      this.allowed = saved.allowed === true;
      this.seen = new Set(saved.seen);
      for (const key of Object.keys(defaults) as (keyof Preferences)[]) {
        if (typeof saved.settings?.[key] === 'boolean') this.settings[key] = saved.settings[key];
      }
      if (saved.live) {
        const { id, seed, draws, state } = saved.live;
        if (!id || !Number.isSafeInteger(draws) || draws < 0 || draws > 1_000_000) throw Error('进度损坏');
        this.seed = seed;
        this.draws = draws;
        const run = this.makeRun();
        run.restore(state);
        this.run = run;
        this.active = id;
        this.lastSave = run.battle.ms;
      }
    } catch {
      this.storageError = '进度不可用，可重新开局';
    }
    this.applySettings();
    this.sync();
  }

  private makeRun() {
    const random = seededRandom(this.seed);
    for (let i = 0; i < this.draws; i++) random();
    return new CourtyardRun(result => {
      // Commands as well as the update tick can finish the wave.
      this.host.feedback?.(this.settings, 'pause', undefined, this.run.battle);
      this.events.onResult?.(result);
    }, () => { this.draws++; return random(); }, {
      onDraft: this.events.onDraft,
      onSignal: (cue, broken, cut) => {
        if (!this.hidden) this.host.feedback?.(this.settings, cue, broken, this.run.battle, cut);
      },
      onDown: () => this.save(),
      onCheckpoint: () => this.save(),
      onFinish: result => this.finish(result),
    }, this.stages);
  }

  get pending() { return !!this.request; }
  get videoAvailable() {
    return !!this.host.video && (this.host.hasSlot?.(this.run.offer ? 'all' : 'revive') ?? true);
  }
  get hasSave() { return !!this.active; }
  get links() { return PAIRS.filter(pair => linked(this.run.ranks, pair)).map(pair => pair.name); }
  get shareText() {
    const r = this.run.summary;
    return r ? r.total + ' 分 · 已清 ' + r.cleared + ' 关 · 最高 ' + r.bestChain + ' 连 · ' +
      (this.links.join('、') || '暂无联动') : '';
  }
  get playing() {
    return !this.hidden && this.screen === 'play' && this.run.battle.phase === 'battle' && !this.run.summary;
  }

  private save() {
    for (const name of this.links) this.seen.add(name);
    const live = this.active ? { id: this.active, seed: this.seed, draws: this.draws, state: this.run.snapshot() } : null;
    const data: Save = { version: 1, best: this.best, live, settings: this.settings, seen: Array.from(this.seen), allowed: this.allowed };
    try {
      this.host.write(JSON.stringify(data, encode));
      this.storageError = '';
      this.lastSave = this.run.battle.ms;
    } catch {
      this.storageError = '存储不可用，本次进度仅在内存中';
    }
  }

  private finish(result: RunResult) {
    if (!this.active) return;
    this.cancelVideo();
    this.previousBest = this.best;
    const score = { id: this.active, total: result.total, cleared: result.cleared };
    this.personal = !this.best || compare(score, this.best) < 0 ? '刷新个人最佳'
      : compare(score, this.best) === 0 ? '追平个人最佳' : '距个人最佳' + gap(score, this.best);
    this.best = merge(this.best, score);
    this.active = '';
    this.message = '';
    this.screen = 'play';
    this.save();
    this.sync();
    this.events.onFinish?.(result);
  }

  private start() {
    this.cancelVideo();
    this.seed = this.fixedSeed ?? newSeed();
    this.draws = 0;
    this.run = this.makeRun();
    this.applySettings();
    this.active = runId();
    this.screen = 'play';
    this.message = '';
    this.run.activate('primary');
    this.save();
  }

  private applySettings() {
    this.run.leftHanded = this.settings.left;
    this.run.reducedEffects = this.settings.reduced;
    this.run.ink = this.settings.inkOff ? 'off' : this.settings.medium ? 'mid' : 'high';
  }

  private cancelVideo() {
    const request = this.request;
    this.request = undefined;
    request?.cancel?.();
  }

  private watch() {
    const run = this.run;
    const offer = run.offer;
    const battle = run.battle;
    if (!this.active || this.pending || (!offer && (!run.down || run.reviveUsed))) return;
    if (!this.host.video || !this.videoAvailable) { this.message = '视频暂不可用'; return; }
    const token: Journey['request'] = {};
    this.request = token;
    this.message = '';
    this.save();
    if (this.storageError) { this.cancelVideo(); return; }
    const done = (result: Outcome) => {
      if (this.request !== token || this.run !== run || battle !== run.battle) return;
      this.request = undefined;
      if (result !== 'complete') {
        this.message = result === 'cancel' ? '视频未看完，仍可重试' : '视频加载失败，请重试';
        return;
      }
      if (offer ? run.claimOffer(offer, 'all') : run.revive()) {
        if (this.hidden) run.background();
        else if (run.battle.phase === 'paused') run.battle.resume();
        this.save();
      }
    };
    try {
      token.cancel = this.host.video(offer ? 'all' : 'revive', done);
      if (this.request !== token) token.cancel();
    } catch { done('failed'); }
  }

  private sync() {
    if (!this.allowed || !this.host.sync) return;
    try {
      this.host.sync(this.best, this.screen === 'rank' && this.access === 'allowed', this.page);
    } catch {
      this.access = 'offline';
      this.shared = false;
    }
  }

  private async authorize() {
    this.page = 0;
    this.shared = false;
    if (!this.host.authorize) { this.access = 'local'; return; }
    const ticket = ++this.accessToken;
    this.access = 'loading';
    let result: Access;
    try { result = await this.host.authorize(); } catch { result = 'offline'; }
    if (ticket !== this.accessToken || this.screen !== 'rank') return;
    this.access = result;
    if (result !== 'offline') this.allowed = result === 'allowed';
    this.shared = result === 'allowed' && !!this.host.sync;
    this.save();
    this.sync();
  }

  online() {
    if (this.screen === 'rank' && this.access === 'offline') void this.authorize();
    else this.sync();
  }
  background() {
    if (this.hidden) return;
    this.hidden = true;
    this.pause();
    this.host.feedback?.setVisible?.(false);
  }
  foreground() {
    this.hidden = false;
    this.host.feedback?.setVisible?.(true);
    this.sync();
  }
  pause() {
    this.run.background();
    this.host.feedback?.(this.settings, 'pause');
    if (this.active || this.storageError && this.run.summary) this.save();
  }
  dispose() {
    this.background();
    this.host.feedback?.dispose?.();
    this.cancelVideo();
    this.accessToken++;
  }

  update(ms: number) {
    if (this.hidden || this.screen !== 'play' || !this.active || this.pending) return;
    const battle = this.run.battle;
    if (battle.phase !== 'battle' && battle.phase !== 'countdown') return;
    this.run.update(ms);
    if (!this.playing) {
      this.host.feedback?.(this.settings, 'pause', undefined, battle);
      return;
    }
    for (const e of battle.enemies) this.seen.add(ENEMIES[e.kind].name);
    this.host.feedback?.(this.settings, 'play', undefined, battle);
    if (battle.ms - this.lastSave >= 2000) this.save();
  }

  action(key: Button | 'quality' | 'new' | 'confirm' | 'settle' | 'video' | 'hall' | 'rank' | 'back' | 'settings' |
    'guide' | 'collection' | 'share' | 'send' | 'retry' | 'prev' | 'next' | keyof Preferences) {
    if (this.hidden) return;
    this.host.feedback?.unlock?.(this.settings);
    const run = this.run;
    if (key === 'back' && this.screen !== 'play') {
      this.accessToken++;
      this.shared = false;
      this.screen = this.previous;
      this.message = '';
      return;
    }
    if (this.screen === 'rank') {
      if (key === 'retry') void this.authorize();
      if (key === 'prev' || key === 'next') {
        this.page = Math.max(0, this.page + (key === 'next' ? 1 : -1));
        this.sync();
      }
      return;
    }
    if (this.screen === 'settings') {
      if (key === 'quality') {
        const s = this.settings;
        const next = s.inkOff ? 'high' : s.reduced ? 'off' : s.medium ? 'low' : 'medium';
        s.inkOff = next === 'off';
        s.reduced = next === 'low';
        s.medium = next === 'medium';
        this.applySettings();
        this.save();
      } else if (Object.prototype.hasOwnProperty.call(defaults, key)) {
        const option = key as keyof Preferences;
        this.settings[option] = !this.settings[option];
        this.applySettings();
        this.save();
      }
      return;
    }
    if (this.screen === 'share' && key === 'send') {
      try {
        if (!this.host.share) throw Error();
        this.host.share(this.shareText);
      } catch { this.message = '当前环境仅支持预览'; }
      return;
    }
    if (this.screen === 'confirm' && key === 'confirm') {
      this.cancelVideo();
      if (run.settleNow()) this.start();
      return;
    }
    if (this.screen !== 'play' && this.screen !== 'hall') return;
    if (key === 'rank' && (this.screen === 'hall' || run.summary)) {
      this.previous = this.screen;
      this.screen = 'rank';
      void this.authorize();
      return;
    }
    if ((key === 'settings' && (this.screen === 'hall' || run.battle.phase === 'paused')) ||
        (key === 'guide' && run.battle.phase === 'paused') || (key === 'collection' && this.screen === 'hall') ||
        (key === 'share' && run.summary)) {
      this.previous = this.screen;
      this.screen = key;
      return;
    }
    if (this.screen === 'hall') {
      if (key === 'new' && this.active) {
        this.previous = 'hall';
        this.screen = 'confirm';
      } else if (key === 'primary') {
        if (!this.active) this.start();
        else {
          this.screen = 'play';
          if (run.battle.phase === 'paused') run.battle.resume();
        }
      }
      return;
    }
    if (key === 'hall' && !this.playing) {
      this.cancelVideo();
      this.pause();
      this.screen = 'hall';
      this.message = '';
      return;
    }
    if (run.summary) {
      if (key === 'primary') this.start();
      return;
    }
    if (key === 'video') { this.watch(); return; }
    if (key === 'settle' && (run.down || run.battle.phase === 'paused')) {
      this.cancelVideo();
      run.settleNow();
    } else if (key === 'primary' && run.offer && run.selected >= 0) {
      this.cancelVideo();
      this.message = '';
      run.claimOffer(run.offer, run.selected);
    } else if (key === 'primary' && run.down) {
      this.action('settle');
    } else if (key === 'pause') this.pause();
    else if (key === 'primary' || key === 'pick1' || key === 'pick2' || key === 'pick3' ||
      key === 'turn' || key === 'execute' || key === 'shock') {
      run.activate(key);
      if (run.offer) this.save();
    }
  }
}
