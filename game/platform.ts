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
export interface Wechat {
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
  shareAppMessage?(options: { title: string; imageUrl: string }): void;
  createCanvas?(): HTMLCanvasElement & { toTempFilePathSync(options: object): string };
  createWebAudioContext?(): AudioContext;
  vibrateShort?(options: object): void;
}
declare const wx: Wechat;
declare const GameGlobal: { yanjin?: { all?: string; revive?: string; board?: boolean } };
export function environment() {
  return typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function' ? wx : undefined;
}
export function feedback(api?: Wechat): Host['feedback'] {
  let ctx: AudioContext | undefined;
  let next = 0, index = 0;
  return (settings: Preferences, cue) => {
    try {
      if (cue === 'hit' && settings.vibrate) {
        if (api) api.vibrateShort?.({ type: 'light' });
        else if (typeof navigator !== 'undefined') navigator.vibrate?.(18);
      }
      if (cue === 'pause') { next = 0; return; }
      if ((!settings.music && (!settings.sound || cue === 'play')) || (!api && typeof AudioContext === 'undefined')) return;
      ctx ??= api ? api.createWebAudioContext?.() : new AudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const tone = (hz: number, duration: number, volume: number) => {
        const osc = ctx!.createOscillator(), gain = ctx!.createGain();
        osc.frequency.value = hz;
        gain.gain.setValueAtTime(volume, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
        osc.connect(gain); gain.connect(ctx!.destination); osc.start(now); osc.stop(now + duration);
      };
      if (settings.sound && cue !== 'play') tone(cue === 'hit' ? 92 : 587, 0.12, 0.06);
      if (settings.music && now >= next) {
        tone([294, 440, 392, 330, 294, 220, 262, 330][index++ % 8], 0.6, 0.026);
        next = now + 0.8;
      }
    } catch { /* Hardware feedback is optional. */ }
  };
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
    const imageUrl = card.toTempFilePathSync({ x: 0, y: 0, width: 600, height: 480 });
    if (!imageUrl) throw Error('分享图不可用');
    api.shareAppMessage!({ title: text, imageUrl });
  };
  return host;
}

export function localHost(storage: () => Pick<Storage, 'getItem' | 'setItem'>): Host {
  return { read: () => storage().getItem(SAVE_KEY), write: data => storage().setItem(SAVE_KEY, data),
    feedback: feedback() };
}
