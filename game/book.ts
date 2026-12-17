import { draft, paintBattle } from './overlay.ts';
import type { Painting } from './overlay.ts';
import type { Part } from '../enemy-atlas/assets/Atlas/Ink.ts';
import { draftBoxes } from './controls.ts';
import type { Box, Button } from './controls.ts';
import type { ScreenPoint } from './field.ts';
import { WIDTH, HEIGHT } from './field.ts';
import type { Journey, Preferences } from './journey.ts';
import { pageOf, standings } from './standings.ts';
import type { Row } from './standings.ts';

const ink = '#182e2e', moss = '#435d56', paper = '#f4f0df', line = '#c7c8b7', light = '#e3e5d6';
const middle = 180;
const options: [keyof Preferences, string][] = [
  ['left', '左手操作'], ['music', '音乐'], ['sound', '音效'], ['vibrate', '震动'], ['diagnostics', '性能面板'],
];
type Action = Parameters<Journey['action']>[0];
interface Item extends Box { key: Action; text: string; strong: boolean; disabled: boolean }
const rect = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
const item = (key: Action, text: string, y: number, strong = false, x = 34, w = 292, disabled = false): Item =>
  ({ key, text, strong, disabled, x, y, w, h: 46 });
const pair = (y: number, a: Action, left: string, b: Action, right: string) =>
  [item(a, left, y, false, 34, 141), item(b, right, y, false, 185, 141)];
const back = item('back', '返回', 536, true);

function controls(j: Journey): Item[] {
  const r = j.run;
  const video = (name: string, y: number) =>
    item('video', j.pending ? '等待视频确认…' : name, y, false, 34, 292, j.pending || !j.videoAvailable);
  switch (j.screen) {
    case 'hall':
      return [item('primary', !j.hasSave ? '开始突围' : r.offer ? '继续择艺' : r.down ? '继续倒地选择' :
        '继续第 ' + r.battle.stage.number + ' 关', 365, true),
        ...pair(421, j.hasSave ? 'new' : 'collection', j.hasSave ? '新局' : '见闻', 'rank', '总榜'),
        ...(j.hasSave ? pair(477, 'collection', '见闻', 'settings', '设置') : [item('settings', '设置', 477)])];
    case 'settings': return [item('quality', '水墨画质　' + (j.settings.inkOff ? '关墨' : j.settings.reduced
      ? '低 · 减弱特效' : j.settings.medium ? '中' : '高') + '　›', 151, true), ...options.map(([key, text], i) =>
      item(key, text + '　　　　' + (j.settings[key] ? '开' : '关'), 203 + i * 52, j.settings[key])), back];
    case 'confirm': return [item('confirm', '结算并开始新局', 402, true), item('back', '保留进度', 460)];
    case 'collection': case 'guide': return [back];
    case 'share': return [item('send', '分享给好友', 471, true, 34, 292, !j.host.share), back];
    case 'rank': return [
      ...(j.access === 'denied' || j.access === 'offline' ? [item('retry', '重试', 477)] :
        j.access === 'allowed' ? pair(477, 'prev', '上一页', 'next', '下一页') : []), back];
    case 'play':
      if (r.summary) return [item('primary', '再战', 410, true), ...pair(466, 'rank', '总榜', 'share', '分享战绩'),
        item('hall', '返回大厅', 522)];
      if (r.offer) return [
        ...draftBoxes.map((box, i) => ({ ...item((['pick1','pick2','pick3'] as const)[i], '', box.y), ...box })),
        item('primary', r.selected >= 0 ? '免费选这项' : '轻点选牌', 511, true, 25, 150, r.selected < 0),
        item('video', j.pending ? '等待确认…' : '看视频全拿', 511, false, 185, 150, j.pending || !j.videoAvailable),
        item('hall', '保存离开', 571, false, 25, 112)];
      if (r.down) return [item('settle', '直接结算', 344, true), video('看视频原地复活', 400), item('hall', '保存离开', 483)];
      if (r.battle.phase === 'paused') return [item('primary', '继续', 324, true),
        ...pair(380, 'settings', '设置', 'guide', '寒潭走位'), item('hall', '保存离开', 436), item('settle', '提前结算', 492)];
      return [];
  }
}

// Touch, keyboard and both drawing backends use the same hit targets.
export class Book {
  private contact?: { id: number; key: Action; screen: string };
  readonly journey: Journey;
  constructor(journey: Journey) { this.journey = journey; }
  private locate(p: ScreenPoint) {
    return controls(this.journey).find(b => !b.disabled && p.x >= b.x && p.x <= b.x + b.w &&
      p.y >= b.y && p.y <= b.y + b.h);
  }
  press(id: number, p: ScreenPoint) {
    if (this.contact) return;
    const j = this.journey;
    if (j.playing) j.run.press(id, p);
    else {
      const target = this.locate(p);
      if (target) this.contact = { id, key: target.key, screen: j.screen };
    }
  }
  drag(id: number, p: ScreenPoint) { if (this.journey.playing) this.journey.run.drag(id, p); }
  release(id: number, p: ScreenPoint) {
    const j = this.journey;
    if (this.contact?.id === id) {
      const { key, screen } = this.contact;
      this.contact = undefined;
      if (j.screen === screen && key === this.locate(p)?.key) j.action(key);
    } else if (j.playing) {
      j.run.release(id, p);
      if (j.run.battle.phase === 'paused') j.pause();
    } else j.run.cancel(id);
  }
  cancel(id?: number) {
    if (id === undefined || this.contact?.id === id) this.contact = undefined;
    this.journey.run.cancel(id);
  }
  key(key: Button | 'back' | 'video' | 'rank' | 'hall' | 'share' | 'settle' | 'settings' | 'new') {
    const j = this.journey;
    if (key === 'back') {
      if (j.screen !== 'play') j.action('back');
      else if (j.run.battle.phase === 'paused' && !j.run.summary) j.action('primary');
      else if (j.playing || j.run.battle.phase === 'countdown') j.pause();
      else j.action('hall');
    } else if (key === 'primary' && j.screen === 'confirm') j.action('confirm');
    else if (key === 'primary' && j.run.down && j.screen === 'play') j.action('settle');
    else if (j.playing || controls(j).some(b => b.key === key && !b.disabled)) j.action(key);
  }
  background() { this.cancel(); this.journey.background(); }

  paint(p: Painting, hero?:Part[]) {
    const j = this.journey, run = j.run, b = run.battle;
    const pick = j.screen === 'play' && run.offer && !run.summary;
    if (j.screen === 'play' && !run.summary && (b.phase === 'battle' || b.phase === 'countdown')) {
      paintBattle(p, run, hero);
      return;
    }
    if (pick) draft(p, run, false);
    else {
      p.rect(rect(0, 0, WIDTH, HEIGHT), '#10202091');
      p.rect(rect(14, 42, 332, 562), paper, 10);
      p.rect(rect(24, 51, 312, 2), moss);
      p.rect(rect(24, 594, 312, 1), line);
      this.page(p);
    }
    for (const box of controls(j)) {
      if (!box.text) continue;
      const dark = box.strong && !box.disabled;
      p.rect(box, box.disabled ? (pick ? '#364443' : light) : dark ? ink : pick ? '#52645c' : '#dce1d1', 6);
      p.text(box.text, box.x + box.w / 2, box.y + box.h / 2, 16,
        box.disabled ? (pick ? '#c0cac3' : moss) : dark || pick ? paper : ink, 'center');
    }
    const hint = j.storageError || j.message || ((pick || (run.down && j.screen === 'play')) && !j.videoAvailable
      ? '视频暂不可用' : j.host.demo ? '本地模拟' : '');
    if (hint) p.text(hint, pick ? 245 : middle, pick ? 592 : 618, 11, paper, 'center');
  }

  private page(p: Painting) {
    const j = this.journey, r = j.run, b = r.battle;
    const center = (text: string, y: number, size = 14, color = ink) => p.text(text, middle, y, size, color, 'center');
    const heading = (title: string, caption = '雁 津 关　/　山 河 卷') => {
      center(caption, 80, 11, moss);
      center(title, 114, 25);
      p.rect(rect(34, 139, 292, 1), line);
    };
    const stat = (label: string, value: string, y: number) => {
      p.text(label, 46, y, 14, moss);
      p.text(value, 314, y, 15, ink, 'right');
    };
    if (j.screen === 'hall') {
      center('山　河　卷', 86, 13, moss);
      center('雁 津 关', 132, 39);
      // Layered ridgelines, rising sun and the ferry heading for the pass.
      p.rect(rect(218, 168, 46, 46), '#cec9aa', 23);
      for (let i = 0; i < 3; i++) {
        const ridge = Array.from({ length: 143 }, (_, n) => {
          const x = n / 142;
          return { x: 38 + n * 2, y: 226 + 12 * i - 58 * Math.abs(x - 0.5)
            + Math.sin(x * 17 + i * 4) * 10 + Math.cos(x * 43 + i) * 4 + Math.sin(n) * 2 };
        });
        for (const point of ridge) p.rect(rect(point.x, point.y, 2.1, 262 - point.y), ['#c8d0bd','#99ad9e','#566f65'][i]);
      }
      for (let i = 0; i < 6; i++) p.rect(rect(60 + (i * 61 % 188), 268 + i * 4, 52 - i * 4, 1), '#9cab96');
      p.path([{x:147,y:278},{x:155,y:282},{x:191,y:282},{x:198,y:277}], ink, 3);
      p.path([{x:167,y:277},{x:172,y:264},{x:188,y:286}], ink, 2);
      center(j.hasSave ? b.stage.name + '　·　' + r.total + ' 分' : '点地连斩　·　划动弦月　·　双点闪身', 309, 13);
      center(j.best ? '个人最佳　' + j.best.total + ' 分　/　' + j.best.cleared + ' 关' : '按住蓄力，松手出刀', 337, 13, moss);
      center(j.hasSave ? '第 ' + b.stage.number + ' 关　 /　 ' + b.stage.name : '初 渡　 /　 松江古渡', 562, 11, moss);
    } else if (j.screen === 'confirm') {
      heading('开始新局');
      center(b.stage.name + '　·　' + r.total + ' 分', 231, 20);
      center('要先结算本局，再从古渡出发吗？', 296);
      center('结算后无法返回本局。', 326, 13, moss);
    } else if (j.screen === 'settings') {
      heading('设置');
      center('点按画质切换四档 · 旧设备自动减弱', 488, 13, moss);
    } else if (j.screen === 'collection') {
      heading('见闻');
      const tips: Record<string, string> = { 骨卒: '圆圈收拢时闪身', 枪卫: '双线箭齿，横向躲开', 骨将: '齿圈落下前撤出',
        弓手: '断线锁定后侧移', 盾卫: '绕开前压，从背后进攻', 关弩校尉: '站入双线之间',
        长旗骨将: '主攻时撤出齿圈', 短旗骨将: '留意交替横扫', 雁津守将: '横扫后提防双线' };
      if (!j.seen.size) center('遇见敌人或解锁联动后记入此册', 264);
      Array.from(j.seen).forEach((name, i) => stat(name, tips[name] ?? '已解锁联动', 163 + i * 28));
    } else if (j.screen === 'guide') {
      heading('寒潭走位');
      center('两名枪卫错开突进，留在左侧空地', 186);
      p.rect(rect(61, 218, 238, 217), light, 9);
      for (const y of [242, 406]) for (const d of [-5, 5])
        p.path([{x:271,y:y+d},{x:142,y:326+d}], moss, 2);
      p.path([{x:172,y:327},{x:103,y:327},{x:103,y:257},{x:94,y:270}], ink, 4);
      center('见双线向左闪身，再绕到枪卫身侧', 469, 13, moss);
    } else if (j.screen === 'share') {
      const s = r.summary!;
      heading('我的战绩');
      center(s.total + ' 分', 248, 32);
      center('已清 ' + s.cleared + ' 关　·　最高 ' + s.bestChain + ' 连', 305, 16);
      center(j.links.join(' · ') || '暂无联动', 353, 14, moss);
      if (!j.host.share) center('当前环境仅支持预览', 444, 12, moss);
    } else if (j.screen === 'rank') {
      heading('总榜', '微 信 好 友');
      if (j.shared) { center('正在读取个人最佳…', 285); return; }
      const rows = standings([...(j.access === 'allowed' ? j.host.friends ?? [] : []),
        ...(j.best ? [{ user: 'self', name: '我', best: j.best }] : [])]);
      const page = pageOf(rows, 'self', j.page);
      const row = (a: Row, y: number, own = false) => {
        if (own) p.rect(rect(28, y - 19, 304, 38), light, 6);
        p.text(String(a.rank), 38, y, 13, ink);
        p.rect(rect(65, y - 12, 24, 24), moss, 12);
        p.text(a.name.slice(0, 1), 77, y, 12, paper, 'center');
        p.text(a.name.slice(0, 5), 96, y, 13, ink);
        p.text(String(a.best.total), 250, y, a.best.total > 99999999 ? 10 : 14, ink, 'right');
        p.text(String(a.best.cleared), 316, y, 13, ink, 'right');
      };
      p.text('名次　　　昵称', 34, 164, 12, moss);
      p.text('总分　　 已清关', 316, 164, 12, moss, 'right');
      page.friends.forEach((a, i) => row(a, 201 + 34 * i));
      if (!page.friends.length) center(({ local: '当前仅显示个人最佳', denied: '未授权，仍可查看个人最佳',
        offline: '网络不可用，恢复后将重试', loading: '正在读取…', allowed: '还没有好友成绩' })[j.access], 263, 14, moss);
      if (page.own) row(page.own, 392, true);
      center(page.tip + (page.pages > 1 ? '　' + (page.index + 1) + '/' + page.pages : ''), 437, 13, moss);
    } else if (r.summary) {
      const s = r.summary;
      heading(s.outcome === 'won' && !r.offer ? '初渡已通' : '本局结算',
        b.fallenTo ? '倒地于' + b.fallenTo + ' · 第 ' + b.stage.number + ' 关' : b.stage.name);
      center(s.total.toLocaleString('zh-CN') + ' 分', 171, 25);
      center(j.personal, 201, 12, moss);
      ['击破', '连击', '技巧', '清关'].forEach((name, i) =>
        stat(name, String([s.parts.kills, s.parts.combo, s.parts.skill, s.parts.clear][i]), 233 + 26 * i));
      center('已清 ' + s.cleared + ' 关　·　最高 ' + s.bestChain + ' 连　·　' + Math.floor(s.ms / 1000) + ' 秒', 349, 14);
      center(j.links.join(' · ') || '暂无联动', 379, 13, moss);
    } else {
      heading(r.down ? '行者倒地' : '暂歇', '第 ' + b.stage.number + ' 关　·　' + b.stage.name);
      center(r.total + ' 分', 180, 25);
      stat('战斗时间', (b.ms / 1000).toFixed(1) + ' 秒', 227);
      stat('击破', b.kills + ' / ' + b.arrivals.length, 256);
      if (r.down) center('倒地于' + b.fallenTo + '　·　复活后恢复 50 气血', 301, 13, moss);
      else stat('当前连击', String(b.score.chain), 285);
    }
  }
}
