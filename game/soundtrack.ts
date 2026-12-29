import type { CourtyardBattle, Cue, Effect, Enemy } from './battle.ts';
import type { Preferences } from './journey.ts';
import { ENEMIES, isBoss } from './waves.ts';
import type { EnemyKind } from './waves.ts';

type FileResult = { data: ArrayBuffer; statusCode?: number };
type ReadOptions = { success(value: FileResult): void; fail(error: unknown): void };
export interface AudioFiles {
  loadSubpackage?(options: { name: string; success(): void; fail(error: unknown): void }): unknown;
  getFileSystemManager?(): { readFile(options: ReadOptions & { filePath: string }): void };
  request?(options: ReadOptions & { url: string; responseType: 'arraybuffer' }): unknown;
}
export type ReadAudio = (path: string) => Promise<ArrayBuffer>;
declare const __YANJIN_CLIPS__: Record<string, string> | undefined;

// A standalone review build may carry the clips inline. Production paths are relative
// to the game root. A configured music directory is only used for the five loops.
export function audioReader(api?: AudioFiles, musicRoot = 'audio/bgm/'): ReadAudio {
  const bundles = new Map<string, Promise<void>>();
  return async path => {
    if (typeof __YANJIN_CLIPS__ !== 'undefined' && __YANJIN_CLIPS__[path]) {
      const bin = atob(__YANJIN_CLIPS__[path]);
      return Uint8Array.from(bin, c => c.charCodeAt(0)).buffer;
    }
    let url = path.replace(/^audio\/bgm\//, () => musicRoot.replace(/\/?$/, '/'));
    if (!api) {
      const response = await fetch(url);
      if (!response.ok) throw Error('Missing audio');
      return response.arrayBuffer();
    }
    // No CDN or login required. Load effects once and fetch only the current scene.
    if (api.loadSubpackage && api.getFileSystemManager && !url.startsWith('https://')) {
      const stage = /^audio\/bgm\/(stage0[1-5])\.mp3$/.exec(url)?.[1];
      const folder = stage ?? 'sfx';
      if (stage) url = 'audio/' + stage + '/' + stage + '.mp3';
      if (!bundles.has(folder)) {
        const job = new Promise<void>((success, fail) =>
          api.loadSubpackage!({ name: 'snd_' + folder, success, fail }));
        bundles.set(folder, job);
        job.catch(() => bundles.delete(folder));
      }
      await bundles.get(folder);
    }
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const callbacks: ReadOptions = {
        success: r => r.data instanceof ArrayBuffer && (r.statusCode ?? 200) === 200
          ? resolve(r.data) : reject(Error('Missing clip')),
        fail: reject,
      };
      if (/^https:\/\//.test(url) && api.request) {
        api.request({ ...callbacks, url, responseType: 'arraybuffer' });
      } else if (api.getFileSystemManager) api.getFileSystemManager().readFile({ ...callbacks, filePath: url });
      else reject(Error('No audio reader'));
    });
  };
}

export const CLIPS = [
  'pickup', 'upgrade',
  'light', 'backhand', 'heavy', 'wind', 'guard', 'hit', 'roll', 'crescent', 'ready', 'charge',
  'execute', 'shock', 'warning', 'dodge', 'echo', 'fracture', 'return', 'shadow', 'blade',
  'clash1', 'clash2', 'clash3',
  ...(Object.keys(ENEMIES) as EnemyKind[]).flatMap(kind =>
    (isBoss(kind) ? ['voice', 'attack', 'death'] : ['voice', 'attack', 'death', 'death2'])
      .map(action => kind + '_' + action)),
];
export function strikeSound(cue: Cue, cut?: Effect) {
  if (cue === 'guard' || !cut || cut.kind === 'auto') return cue;
  return cut.kind;
}

export class Soundtrack {
  private readonly samples = new Map<string, AudioBuffer>();
  private readonly playing = new Set<AudioBufferSourceNode>();
  private readonly last = new Map<string, number>();
  private readonly variations = new Map<string, number>();
  private readonly observed = new WeakMap<Enemy, { at?: number; impact?: number }>();
  private readonly music: GainNode;
  private scene?: CourtyardBattle;
  private score?: AudioBuffer;
  private source?: AudioBufferSourceNode;
  private started = 0;
  private offset = 0;
  private warmed = false;
  private active = false;
  private disposed = false;
  private mutedUntil = 0;
  private rewardUntil = 0;
  private failed = false;
  private fetching = false;
  private readonly ctx: AudioContext;
  private readonly read: ReadAudio;

  constructor(ctx: AudioContext, read: ReadAudio) {
    this.ctx = ctx;
    this.read = read;
    this.music = ctx.createGain();
    this.music.gain.value = 0.45;
    this.music.connect(ctx.destination);
  }

  private async load(path: string) {
    const raw = await this.read(path);
    return new Promise<AudioBuffer>((resolve, reject) => {
      // Both callback-only and Promise-based decodeAudioData are seen in the hosts.
      this.ctx.decodeAudioData(raw, resolve, reject)?.then(resolve, reject);
    });
  }

  async warm() {
    if (this.warmed || this.disposed) return;
    this.warmed = true;
    const queue = CLIPS.filter(key => !this.samples.has(key));
    const worker = async () => {
      while (queue.length && !this.disposed) {
        const key = queue.shift()!;
        try {
          const clip = await this.load('audio/sfx/' + key + '.mp3');
          if (!this.disposed) this.samples.set(key, clip);
        } catch { /* Keep the original synthesis available for missing effects. */ }
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
  }

  private stopLoop() {
    if (!this.source) return;
    this.offset = (this.ctx.currentTime - this.started) % this.score!.duration;
    this.source.stop();
    this.source.disconnect();
    this.source = undefined;
  }

  private startLoop() {
    if (!this.active || this.disposed || !this.score || this.source) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.score;
    src.loop = true;
    src.connect(this.music);
    src.start(0, this.offset);
    this.started = this.ctx.currentTime - this.offset;
    this.source = src;
  }

  private select(scene: CourtyardBattle, enabled: boolean) {
    if (scene !== this.scene) {
      this.stopLoop();
      this.scene = scene;
      this.score = undefined;
      this.failed = this.fetching = false;
      this.offset = this.mutedUntil = 0;
      this.last.clear();
    }
    this.active = enabled;
    if (!enabled) { this.stopLoop(); return; }
    const now = this.ctx.currentTime;
    const normal = now < this.mutedUntil ? .24 : .45;
    // A new battle begins immediately after the reward. Let the natural resonance finish.
    this.music.gain.value = this.rewardUntil > 0
      ? Math.min(normal, .18 + Math.max(0, now - this.rewardUntil) * .72) : normal;
    if (this.score) { this.startLoop(); return; }
    if (this.failed || this.fetching) return;
    this.fetching = true;
    const n = (scene.stage.number - 1) % 5 + 1;
    this.load('audio/bgm/stage0' + n + '.mp3').then(clip => {
      if (this.scene !== scene || this.disposed) return;
      this.score = clip;
      this.startLoop();
    }).catch(() => { if (this.scene === scene) this.failed = true; });
  }

  private vary(key: string) {
    const n = (this.variations.get(key) ?? -1) + 1;
    this.variations.set(key, n);
    return n;
  }

  private play(key: string, gain: number, cooldown = .055, group = key) {
    const clip = this.samples.get(key);
    if (!clip) return false;
    const now = this.ctx.currentTime;
    if (now - (this.last.get(group) ?? -Infinity) < cooldown || this.playing.size >= 10) return true;
    const src = this.ctx.createBufferSource(), level = this.ctx.createGain();
    src.buffer = clip;
    level.gain.value = gain;
    if (src.playbackRate && key !== 'pickup' && key !== 'upgrade')
      src.playbackRate.value = [1, 1.043, .958][this.vary(key) % 3];
    src.connect(level);
    level.connect(this.ctx.destination);
    src.onended = () => { this.playing.delete(src); src.disconnect(); level.disconnect(); };
    src.start();
    this.last.set(group, now);
    this.playing.add(src);
    return true;
  }

  // Read timestamps already set by the simulation, including blocked or missed attacks.
  // Ignore old attack timestamps after restores. Audio never mutates a save or the RNG.
  private enemies(scene: CourtyardBattle, enabled: boolean) {
    for (const e of scene.enemies) {
      let seen = this.observed.get(e);
      if (!seen) { seen = {}; this.observed.set(e, seen); }
      if (seen.at !== e.attackAt) {
        seen.at = e.attackAt;
        if (enabled && seen.at !== undefined && scene.ms - seen.at < 120)
          this.play(e.kind + '_voice', .34, e.kind === 'soldier' ? .54 : .18, 'tell-' + e.kind);
      }
      if (seen.impact !== e.lastImpactAt) {
        seen.impact = e.lastImpactAt;
        if (enabled && seen.impact !== undefined && scene.ms - seen.impact < 120)
          this.play(e.kind + '_attack', .41, .15, 'swing-' + e.kind);
      }
    }
  }

  tick(settings: Preferences, cue: Cue | 'play', scene: CourtyardBattle, cut?: Effect) {
    if (this.disposed) return false;
    if (settings.sound && !this.warmed) void this.warm();
    if (cue === 'warning') this.mutedUntil = this.ctx.currentTime + 1.2;
    if (cue === 'play') {
      this.select(scene, settings.music);
      this.enemies(scene, settings.sound);
      return true;
    }
    if (!settings.sound) return true;
    if (cue === 'pickup' || cue === 'upgrade') {
      if (this.play(cue, .78)) this.rewardUntil = this.ctx.currentTime + (cue === 'pickup' ? .32 : 1.03);
      return true;
    }
    const ok = this.play(strikeSound(cue, cut), cue === 'warning' ? .62 : .57);
    const contacts = cut?.contacts;
    if (contacts?.length) {
      if (cue !== 'guard' && contacts.some(c => c.kind !== 'soldier' && c.kind !== 'bow'))
        this.play('clash' + (1 + this.vary('parry') % 3), .27, .14, 'metal');
      // One collapse per blow, with priority for bosses and elites.
      const dead = contacts.filter(c => c.killed);
      const victim = dead.find(c => isBoss(c.kind)) ?? dead.find(c => c.kind !== 'soldier') ?? dead[0];
      if (victim) {
        const alt = !isBoss(victim.kind) && this.vary('fall-' + victim.kind) % 2;
        this.play(victim.kind + (alt ? '_death2' : '_death'), .43, .12, 'fall');
      }
    }
    return ok;
  }

  get musicUnavailable() { return this.failed; }
  pause(tails = false) {
    this.active = false;
    this.stopLoop();
    if (tails) return;
    this.rewardUntil = 0;
    for (const src of this.playing) { src.stop(); src.disconnect(); }
    this.playing.clear();
    this.last.clear();
  }
  dispose() {
    this.disposed = true;
    this.pause();
    this.samples.clear();
    this.music.disconnect();
    this.scene = this.score = undefined;
  }
}
