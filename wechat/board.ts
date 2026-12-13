import { BOARD, merge, pageOf, SCORE_KEY, standings, validScore } from '../game/standings.ts';
import type { PlayerScore, RecordScore, Row } from '../game/standings.ts';

interface Message { type: string; best: RecordScore | null; show: boolean; page: number }
interface Data { KVDataList: { key: string; value: string }[] }
interface Profile extends Data { openid: string; nickname: string; avatarUrl: string }
type Call<T> = { success(value: T): void; fail(): void };
export interface Domain {
  onMessage(callback: (msg: Message) => void): void;
  getSharedCanvas(): HTMLCanvasElement;
  createImage(): HTMLImageElement;
  getUserCloudStorage(args: Call<Data> & { keyList: string[] }): void;
  setUserCloudStorage(args: Call<unknown> & Data): void;
  getUserInfo(args: Call<{ data: { openId: string; avatarUrl: string }[] }> & { openIdList: string[] }): void;
  getFriendCloudStorage(args: Call<{ data: Profile[] }> & { keyList: string[] }): void;
}
function read(data: Data): RecordScore | null {
  const entry = data.KVDataList.find(k => k.key === SCORE_KEY);
  if (!entry) return null;
  const score = JSON.parse(entry.value);
  if (!validScore(score)) throw Error('成绩版本不匹配');
  return score;
}
function request<T>(invoke: (cb: Call<T>) => void) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(reject, 8000);
    try { invoke({ success: data => { clearTimeout(timer); resolve(data); }, fail: () => { clearTimeout(timer); reject(); } }); }
    catch (e) { clearTimeout(timer); reject(e); }
  });
}

// Never return a profile or score to the main context. Serialise read/compare/write even across reconnects.
export function openBoard(wx: Domain) {
  let best: RecordScore | null = null;
  let pending = Promise.resolve();
  let generation = 0, frame = 0;
  const keyList = [SCORE_KEY];
  function draw(me: string, page: number, players: PlayerScore[], status = '', avatar = '') {
    const tag = ++frame;
    const canvas = wx.getSharedCanvas(), pen = canvas.getContext('2d')!;
    const { w, h } = BOARD;
    pen.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    pen.fillStyle = '#f4f0df';
    pen.fillRect(0, 0, w, h);
    pen.textBaseline = 'middle';
    function text(s: string, x: number, y: number, size = 13, align: CanvasTextAlign = 'left', width = 280) {
      pen.fillStyle = '#182e2e'; pen.font = size + 'px sans-serif'; pen.textAlign = align;
      pen.fillText(s, x, y, width);
    }
    function row(a: Row, y: number) {
      text(String(a.rank), 10, y, 13, 'left', 30);
      text(a.name, 77, y, 13, 'left', 66);
      text(String(a.best.total), 237, y, 14, 'right', 90);
      text(String(a.best.cleared), 304, y, 13, 'right', 58);
      pen.fillStyle = '#c7c8b7';
      pen.fillRect(42, y - 13, 26, 26);
      text(a.name.slice(0, 1), 55, y, 12, 'center');
      if (a.avatar) {
        const image = wx.createImage();
        image.onload = () => { if (tag === frame) pen.drawImage(image, 42, y - 13, 26, 26); };
        image.src = a.avatar;
      }
    }
    if (best) players.unshift({ user: me, name: '我', best, avatar });
    const view = pageOf(standings(players), me, page);
    text('名次　　　昵称', 10, 18, 12);
    text('总分', 237, 18, 12, 'right');
    text('已清关', 304, 18, 12, 'right');
    view.friends.forEach((p, i) => row(p, 56 + 36 * i));
    if (!view.friends.length) text(status || '还没有好友成绩', w / 2, 120, 14, 'center');
    pen.fillStyle = '#dce1d1';
    pen.fillRect(5, 229, w - 10, 40);
    if (view.own) row(view.own, 249);
    text(view.tip + (view.pages > 1 ? '　' + (view.index + 1) + '/' + view.pages : ''), w / 2, 294, 13, 'center');
  }

  wx.onMessage(msg => {
    if (msg.type !== 'yanjin') return;
    best = merge(best, msg.best);
    const ticket = ++generation;
    const show = () => msg.show && ticket === generation;
    if (show()) draw('self', 0, [], '正在读取好友成绩…');
    pending = pending.then(async () => {
      if (ticket !== generation) return;
      const cloud = read(await request<Data>(cb => wx.getUserCloudStorage({ keyList, ...cb })));
      best = merge(cloud, best);
      if (best && best !== cloud) {
        const value = JSON.stringify(best);
        await request(cb => wx.setUserCloudStorage({ KVDataList: [{ key: SCORE_KEY, value }], ...cb }));
      }
      if (!show()) return;
      const { data: [me] } = await request<{ data: { openId: string; avatarUrl: string }[] }>(
        cb => wx.getUserInfo({ openIdList: ['selfOpenId'], ...cb }));
      if (!me?.openId) throw Error('无法识别本人');
      const { data } = await request<{ data: Profile[] }>(cb => wx.getFriendCloudStorage({ keyList, ...cb }));
      const players: PlayerScore[] = [];
      for (const friend of data) {
        if (friend.openid === me.openId) continue;
        try {
          const score = read(friend);
          if (score) players.push({ user: friend.openid, name: friend.nickname || '好友', avatar: friend.avatarUrl, best: score });
        } catch { /* Ignore an individual incompatible entry. */ }
      }
      if (show()) draw(me.openId, msg.page, players, '', me.avatarUrl);
    }).catch(() => {
      if (show()) draw('self', 0, [], '好友成绩暂不可用，联网后重试');
    });
    return pending;
  });
}
