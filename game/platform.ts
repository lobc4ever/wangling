import { recordings } from './audio-mode.ts';
import { audioReader, Soundtrack } from './soundtrack.ts';
import type { AudioFiles } from './soundtrack.ts';
import { SAVE_KEY } from './journey.ts';
import type { Access, Host, Preferences } from './journey.ts';
import { BOARD } from './standings.ts';

type Close = (event?: { isEnded?: boolean }) => void;
interface Ad {
  onClose(handler: Close): void;
  offClose(handler: Close): void;
  onError(handler: () => void): void;
  offError(handler: () => void): void;
  load(): Promise<unknown>;
  show(): Promise<unknown>;
  destroy(): void;
}
type Callback = { success(): void; fail(): void };
interface OpenContext { canvas: HTMLCanvasElement; postMessage(data: object): void }
interface Network { isConnected: boolean }
export interface Wechat extends AudioFiles {
  onHide?(callback: () => void): void;
  offHide?(callback: () => void): void;
  onShow?(callback: () => void): void;
  offShow?(callback: () => void): void;
  getNetworkType?(options: { success(info: { networkType: string }): void }): void;
  onMemoryWarning?(callback: () => void): void;
  offMemoryWarning?(callback: () => void): void;
  triggerGC?(): void;
  getDeviceBenchmarkInfo?(options: { success(info: { benchmarkLevel: number }): void }): void;
  getDeviceInfo?(): { benchmarkLevel?: number; platform?: string };
  setPreferredFramesPerSecond?(fps: number): void;
  getWindowInfo?(): { windowWidth: number; windowHeight: number;
    safeArea?: { left: number; right: number; top: number; bottom: number } };
  getMenuButtonBoundingClientRect?(): { bottom: number };
  getStorageSync(key: string): string;
  setStorageSync(key: string, data: string): void;
  getOpenDataContext?(): OpenContext;
  requirePrivacyAuthorize?(options: Callback): void;
  authorize?(options: Callback & { scope: string }): void;
  createRewardedVideoAd?(options: { adUnitId: string; multiton: true }): Ad;
  onNetworkStatusChange?(callback: (event: Network) => void): void;
  offNetworkStatusChange?(callback: (event: Network) => void): void;
  shareAppMessage?(options: { title: string; imageUrl?: string }): void;
  createCanvas?(): HTMLCanvasElement & { toTempFilePathSync(options: object): string };
  createWebAudioContext?(): AudioContext;
  vibrateShort?(options: object): void;
}
declare const wx: Wechat;
declare const GameGlobal: { yanjin?: { all?: string; revive?: string; board?: boolean } };
export function environment() {
  return typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function' ? wx : undefined;
}
export function feedback(api?: Wechat) {
  let ctx: AudioContext | undefined;
  let bank: Soundtrack | undefined;
  const open = () => {
    ctx ??= api ? api.createWebAudioContext?.() : new AudioContext();
    if (recordings && typeof ctx?.decodeAudioData === 'function' && typeof ctx.createBufferSource === 'function')
      bank ??= new Soundtrack(ctx, audioReader(api));
    return ctx;
  };
  let output: GainNode | undefined;
  let visible = true, disposed = false;
  let next = 0, index = 0, duckUntil = 0;
  let air: AudioBuffer | undefined;
  const takes = new Map<string, number>();
  const play: NonNullable<Host['feedback']> = (settings: Preferences, cue, broken, scene, cut) => {
    if (disposed || !visible) return;
    try {
      const heavy = cue === 'heavy' || cue === 'execute' || cue === 'shock';
      if ((cue === 'hit' || heavy) && settings.vibrate) {
        if (api) api.vibrateShort?.({ type: heavy ? 'medium' : 'light' });
        else if (typeof navigator !== 'undefined') navigator.vibrate?.(heavy ? 24 : 15);
      }
      if (cue === 'pause' || (!settings.music && !settings.sound)) {
        next = duckUntil = 0;
        bank?.pause(cue === 'pause' && (scene?.phase === 'won' || scene?.phase === 'lost'));
        return;
      }
      if (!api && typeof AudioContext === 'undefined') return;
      const audio = open();
      if (!audio) return;
      const now = audio.currentTime;
      if (audio.state === 'suspended' && cue !== 'play' && audio.resume) void audio.resume()?.catch(() => {});
      const sampled = bank && scene && bank.tick(settings, cue, scene, cut);
      if (cue === 'pickup' || cue === 'upgrade') return;
      const synthMusic = settings.music && (!bank || bank.musicUnavailable);
      if (sampled && !synthMusic) return;
      if (!output) {
        output = audio.createGain();
        output.connect(audio.destination);
      }
      const sound = (hz: number, duration: number, volume: number, end = hz, delay = 0, noise = false) => {
        const at = now + delay, gain = audio.createGain();
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(volume, at + (noise ? 0.009 : 0.003));
        gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
        gain.connect(output!);
        const src = noise ? audio.createBufferSource() : audio.createOscillator();
        const band = noise ? audio.createBiquadFilter() : undefined;
        if (band && 'buffer' in src) {
          if (!air) {
            air = audio.createBuffer(1, Math.ceil(audio.sampleRate * 0.3), audio.sampleRate);
            const wave = air.getChannelData(0);
            for (let i = 0; i < wave.length; i++) wave[i] = Math.random() * 2 - 1;
          }
          src.buffer = air;
          band.type = 'bandpass'; band.Q.value = 0.7;
          src.connect(band); band.connect(gain);
        } else src.connect(gain);
        const frequency = band?.frequency ?? (src as OscillatorNode).frequency;
        frequency.setValueAtTime(hz, at);
        frequency.exponentialRampToValueAtTime(end, at + duration);
        src.start(at); src.stop(at + duration);
      };
      const brush = (hz: number, duration: number, volume: number, delay = 0) =>
        sound(hz, duration, volume, hz * 0.22, delay, true);
      if (cue === 'warning') duckUntil = now + 1.2;
      if (settings.sound && !sampled && cue !== 'play') {
        const take = ((takes.get(cue) ?? -1) + 1) % 3;
        takes.set(cue, take);
        const k = [1, 1.085, 0.94][take];
        if (cue === 'wind' || cue === 'roll') brush((cue === 'roll' ? 750 : 2600) * k, 0.19, 0.14);
        else if (cue === 'dodge' || cue === 'ready') {
          sound(880, 0.16, 0.04); sound(cue === 'ready' ? 1320 : 1760, 0.21, 0.025, undefined, 0.045);
        } else if (cue === 'warning') sound(414, 0.16, 0.035, 588);
        else if (cue === 'hit') { sound(148 * k, 0.26, 0.23, 44); brush(680, 0.14, 0.25); }
        else if (cue === 'guard') { sound(238 * k, 0.15, 0.16, 90); sound(830, 0.074, 0.04); }
        else {
          const base = heavy ? 146 : cue === 'light' ? 482 : cue === 'echo' ? 620 : 344;
          brush(k * (heavy ? 1850 : 3800), heavy ? 0.2 : 0.107, heavy ? 0.38 : 0.22);
          sound(k * base, heavy ? 0.26 : 0.115, heavy ? 0.24 : 0.12, base * 0.32);
          if (cue === 'execute') sound(1174, 0.37, 0.06);
          if (cue === 'shock') sound(84, 0.44, 0.18, 37);
        }
        if (broken) { brush(4700 * k, 0.09, 0.19, 0.025); sound(1230 * k, 0.088, 0.046, 680, 0.041); }
      }
      if (synthMusic && now >= next) {
        sound([294, 440, 392, 330, 294, 220, 262, 330][index++ % 8], 0.6, now < duckUntil ? 0.016 : 0.026);
        next = now + 0.8;
      }
    } catch { /* Hardware feedback is optional. */ }
  };
  play.unlock = settings => {
    if (!recordings || disposed || !visible || (!settings.music && !settings.sound)) return;
    try {
      const audio = open();
      if (audio?.state === 'suspended') void audio.resume?.()?.catch(() => {});
      if (settings.sound) void bank?.warm();
    } catch { /* A failed audio device cannot prevent a game action. */ }
  };
  // Never replay a buffered hit or haptic after a foreground transition.
  play.setVisible = show => {
    if (disposed || visible === show) return;
    visible = show;
    next = duckUntil = 0;
    if (!show) {
      bank?.pause();
      const old = output;
      output = undefined;
      try { old?.disconnect(); } catch { /* Optional on older WeChat. */ }
    }
    try {
      const pending = show ? ctx?.resume?.() : ctx?.suspend?.();
      void pending?.catch(() => {});
    } catch { /* The next user gesture may unlock audio. */ }
  };
  play.dispose = () => {
    if (disposed) return;
    play.setVisible?.(false);
    disposed = true;
    bank?.dispose();
    bank = undefined;
    try { void ctx?.close?.()?.catch(() => {}); } catch { /* Context already closed. */ }
    ctx = air = undefined;
  };
  return play;
}

export function wechatHost(api: Wechat, config = typeof GameGlobal === 'undefined' ? {} : GameGlobal.yanjin ?? {}) {
  let domain: OpenContext | undefined;
  const host: Host & { canvas?: HTMLCanvasElement } = {
    hasSlot: kind => !!config[kind],
    read: () => api.getStorageSync(SAVE_KEY),
    write: data => api.setStorageSync(SAVE_KEY, data),
    feedback: feedback(api),
  };
  if (api.createRewardedVideoAd && (config.all || config.revive)) host.video = (kind, done) => {
    const adUnitId = config[kind];
    if (!adUnitId) throw Error('未配置广告位');
    const ad = api.createRewardedVideoAd!({ adUnitId, multiton: true });
    let active = true;
    const cancel = () => {
      if (!active) return;
      active = false;
      clearTimeout(timer);
      try { ad.offClose(close); ad.offError(fail); ad.destroy(); } catch { /* already disposed */ }
    };
    const close: Close = event => {
      if (!active) return;
      cancel();
      done(event?.isEnded === true ? 'complete' : 'cancel');
    };
    const fail = () => { if (active) { cancel(); done('failed'); } };
    const timer = setTimeout(fail, 120_000);
    try {
      ad.onClose(close);
      ad.onError(fail);
      ad.load().then(() => active ? ad.show() : undefined).catch(fail);
    } catch { fail(); }
    return cancel;
  };
  if (config.board && api.getOpenDataContext && api.authorize) {
    host.authorize = () => new Promise<Access>(resolve => {
      const timer = setTimeout(() => end('offline'), 15_000);
      const end = (result: Access) => { clearTimeout(timer); resolve(result); };
      const fail = () => end('denied');
      const request = () => {
        try { api.authorize!({ scope: 'scope.WxFriendInteraction', success: () => end('allowed'), fail }); }
        catch { end('offline'); }
      };
      if (api.requirePrivacyAuthorize) api.requirePrivacyAuthorize({ success: request, fail });
      else request();
    });
    host.sync = (best, show, page) => {
      if (!domain) {
        domain = api.getOpenDataContext!();
        domain.canvas.width = BOARD.w * 2;
        domain.canvas.height = BOARD.h * 2;
        host.canvas = domain.canvas;
      }
      domain.postMessage({ type: 'yanjin', best, show, page });
    };
  }
  if (api.shareAppMessage && api.createCanvas) host.share = text => {
    let imageUrl = '';
    try {
      const card = api.createCanvas!();
      card.width = 600;
      card.height = 480;
      const pen = card.getContext('2d')!;
      pen.fillStyle = '#f4f0df';
      pen.fillRect(0, 0, 600, 480);
      pen.textAlign = 'center';
      pen.fillStyle = '#182e2e';
      text.split(' · ').forEach((line, index) => {
        pen.font = (index ? 28 : 54) + 'px sans-serif';
        pen.fillText(line, 300, 145 + index * 69, 556);
      });
      imageUrl = card.toTempFilePathSync({ x: 0, y: 0, width: 600, height: 480 });
      if (!imageUrl) throw Error('分享图不可用');
    } catch {
      api.shareAppMessage!({ title: text });
      return;
    }
    api.shareAppMessage!({ title: text, imageUrl });
  };
  return host;
}

export function localHost(storage: () => Pick<Storage, 'getItem' | 'setItem'>): Host {
  return { read: () => storage().getItem(SAVE_KEY), write: data => storage().setItem(SAVE_KEY, data),
    feedback: feedback() };
}
