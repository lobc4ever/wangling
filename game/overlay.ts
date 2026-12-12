import type { Effect } from './battle.ts';
import { executeBox, modalButton, pauseBox, shockBox, turnBox } from './controls.ts';
import type { Box, CourtyardRun } from './controls.ts';
import { BOUNDS, clamp, HEIGHT, WIDTH } from './field.ts';
import type { Point, ScreenPoint } from './field.ts';
import { CHAIN_MS, multiplier } from './score.ts';
import { TROOP_COUNT } from './waves.ts';

export interface Painting {
  rect(box: Box, color: string, radius?: number): void;
  path(points: ScreenPoint[], color: string, width: number, close?: boolean): void;
  text(value: string, x: number, y: number, size: number, color: string, align?: 'left' | 'center' | 'right'): void;
}

const INK = '#1e2424';
const WHITE = '#f2efe7';
const PALE = '#d1d1cb';
const DIM = '#a5aba8';
const PANEL = '#222929f2';
const TRACK = '#a5aba84d';
const BARREN = '#111817cc';
const seconds = (ms: number) => (Math.max(0, ms) / 1000).toFixed(1);
const time = (ms: number) => {
  const full = Math.floor(ms / 1000);
  return String(Math.floor(full / 60)).padStart(2, '0') + ':' + String(full % 60).padStart(2, '0');
};

function button(p: Painting, box: Box, name: string, sub = '', strong = false) {
  const cx = box.x + box.w / 2;
  p.rect(box, strong ? WHITE : BARREN, 8);
  p.text(name, cx, box.y + box.h / 2 - (sub ? 7 : 0), 16, strong ? INK : WHITE, 'center');
  if (sub) p.text(sub, cx, box.y + box.h / 2 + 12, 10, strong ? INK : PALE, 'center');
}

function arc(run: CourtyardRun, origin: Point, radius: number, start = 0, sweep = Math.PI * 2) {
  return Array.from({ length: 25 }, (_, i) => {
    const theta = start + i * sweep / 24;
    return run.camera.project({ x: origin.x + radius * Math.cos(theta), z: origin.z + radius * Math.sin(theta) }, 0.045);
  });
}

function edgeCue(p: Painting, where: ScreenPoint, text: string) {
  const x = clamp(where.x, 61, WIDTH - 61);
  const y = clamp(where.y, 135, 502);
  const dx = where.x - x;
  const dy = where.y - y;
  const a = Math.atan2(dy, dx);
  p.rect({ x: x - 49, y: y - 11, w: 98, h: 22 }, BARREN, 11);
  const points = [a - 2.45, a, a + 2.45].map((angle, i) => ({
    x: x - 31 + Math.cos(angle) * (i === 1 ? 5 : 6),
    y: y + Math.sin(angle) * (i === 1 ? 5 : 6),
  }));
  p.path(points, WHITE, 1.65);
  p.text(text, x - 20, y, 10, WHITE);
}

function effect(p: Painting, run: CourtyardRun, e: Effect) {
  const age = run.battle.ms - e.at;
  if (age > 370 && e.kind !== 'dust') return;
  if (e.kind === 'auto' || e.kind === 'crescent') {
    const sweep = e.kind === 'crescent' ? Math.PI * 140 / 180 : 2.35;
    const points = arc(run, e.pos, e.radius * (0.65 + 0.35 * Math.min(age / 140, 1)), e.angle - sweep / 2, sweep);
    p.path(points, '#192020ad', e.kind === 'crescent' ? 8 : 5);
    p.path(points, '#fffdf0eb', e.kind === 'crescent' ? 4 : 2);
    return;
  }
  const spread = Math.min(1, age / 280);
  const radius = e.radius * (0.55 + 0.45 * spread);
  if (e.kind === 'dust' && age > 520) return;
  p.path(arc(run, e.pos, radius), e.kind === 'dust' ? '#fffcec9c' : '#1c2625de', e.kind === 'dust' ? 2 : 5, true);
  if (e.kind !== 'dust') p.path(arc(run, e.pos, radius), '#f8f6e8ed', 2, true);
  if (e.kind === 'dodge' || e.kind === 'hit') {
    const pt = run.camera.project(e.pos, 2.1 + age / 900);
    p.rect({x: pt.x - 26, y: pt.y - 9, w: 52, h: 18}, BARREN, 8);
    p.text(e.kind === 'hit' ? '−4 气血' : '完美闪避', pt.x, pt.y, 10, WHITE, 'center');
  }
}

function field(p: Painting, run: CourtyardRun) {
  const battle = run.battle;
  const bound = [
    { x: BOUNDS.left, z: BOUNDS.north }, { x: BOUNDS.right, z: BOUNDS.north },
    { x: BOUNDS.right, z: BOUNDS.south }, { x: BOUNDS.left, z: BOUNDS.south },
  ].map(c => run.camera.project(c));
  p.path(bound, '#fcfcf389', 1.2, true);

  for (const e of battle.effects) effect(p, run, e);
  for (const enemy of battle.enemies) {
    if (enemy.warning) {
      const pt = run.camera.project(enemy.warning.pos);
      if (pt.x < 34 || pt.x > WIDTH - 34 || pt.y < 120 || pt.y > 518) {
        edgeCue(p, pt, '骨卒将袭');
      } else {
        const progress = 1 - (enemy.warning.impact - battle.ms) / battle.tellMs;
        p.path(arc(run, enemy.warning.pos, battle.attackRadius), INK, 4, true);
        p.path(arc(run, enemy.warning.pos, battle.attackRadius), WHITE, 1.7, true);
        p.path(arc(run, enemy.warning.pos, battle.attackRadius * (1 - 0.55 * progress)), '#f2efe7db', 2, true);
      }
    }
    const pt = run.camera.project(enemy.pos, 1.65);
    if (battle.marked(enemy)) {
      const size = battle.executable(enemy) ? 11 : 8;
      p.rect({ x: pt.x - size, y: pt.y - size, w: size * 2, h: size * 2 }, INK, size);
      p.text('斩', pt.x, pt.y, size + 1, WHITE, 'center');
      for (let k = 0; k < 4; k++) {
        const a = Math.PI * k / 2 + Math.PI / 4;
        p.path([size + 3, size + 7].map(r => ({
          x: pt.x + Math.cos(a) * r, y: pt.y + Math.sin(a) * r,
        })), WHITE, 2);
      }
    } else if (enemy.hp !== enemy.maxHp) {
      p.rect({ x: pt.x - 10, y: pt.y - 1, w: 20, h: 3 }, INK, 1);
      p.rect({ x: pt.x - 9, y: pt.y, w: 18 * enemy.hp / enemy.maxHp, h: 1 }, WHITE);
    }
  }
  if (battle.chargeAt !== null) {
    p.path(arc(run, battle.player, 2.8), '#202826b5', 3, true);
    p.path(arc(run, battle.player, 2.8, -Math.PI / 2, Math.PI * 2 * clamp((battle.ms - battle.chargeAt) / 820, 0.1, 1)), WHITE, 2);
  }

  if (!battle.startedMoving && battle.phase === 'battle') {
    const lead = battle.enemies[2]?.pos ?? battle.nextLocation;
    if (lead) {
      const pt = run.camera.project({ x: lead.x, z: lead.z - 1.3 });
      const center = { x: clamp(pt.x, 91, 269), y: clamp(pt.y, 140, 391) };
      p.path(arc(run, { x: lead.x, z: lead.z - 1.3 }, 0.61), INK, 4, true);
      p.path(arc(run, { x: lead.x, z: lead.z - 1.3 }, 0.61), WHITE, 2, true);
      p.rect({ x: center.x - 68, y: center.y - 38, w: 136, h: 23 }, PANEL, 11);
      p.text('点在队伍后面', center.x, center.y - 26, 13, WHITE, 'center');
    }
  } else if ((battle.enemies.length === 0 || (battle.nextArrival && battle.nextArrival.due - battle.ms <= 450)) && battle.nextLocation) {
    const due = battle.nextArrival.due - battle.ms;
    const location = battle.nextLocation;
    const pt = run.camera.project(location);
    const label = due > 0 ? '援兵 ' + seconds(due) + ' 秒' : '援兵来向';
    if (pt.x < 54 || pt.x > WIDTH - 54 || pt.y < 143 || pt.y > 502) {
      edgeCue(p, pt, label);
    } else {
      p.path(arc(run, location, 0.62), INK, 4, true);
      p.path(arc(run, location, 0.62), WHITE, 1.75, true);
      p.rect({ x: pt.x - 45, y: pt.y - 34, w: 90, h: 21 }, BARREN, 10);
      p.text(label, pt.x, pt.y - 23.5, 11, WHITE, 'center');
    }
  } else if (battle.enemies.length > 0) {
    const visible = battle.enemies.map(enemy => run.camera.project(enemy.pos, 0.75));
    const onField = visible.some(pt => pt.x > 18 && pt.x < WIDTH - 18 && pt.y > 127 && pt.y < 503);
    if (!onField) edgeCue(p, visible[0], '骨卒来向');
  }
}

function hud(p: Painting, run: CourtyardRun) {
  const b = run.battle;
  p.rect({ x: 14, y: 17, w: 332, h: 103 }, PANEL, 11);
  p.rect({ x: 25, y: 24, w: 29, h: 29 }, '#eef1e52a', 5);
  p.text('↻', 39.5, 37, 22, WHITE, 'center');
  p.text('转镜', 39.5, 60, 9, DIM, 'center');
  p.text('第一关  松江古渡', 67, 37, 18, WHITE);
  p.text(time(b.ms), 330, 37, 18, WHITE, 'right');
  p.text('气血', 26, 80, 11, PALE);
  p.rect({ x: 59, y: 78, w: 132, h: 5 }, TRACK, 2);
  p.rect({ x: 59, y: 78, w: 132 * b.health / 100, h: 5 }, '#ebede2', 2);
  p.text(String(b.health), 218, 80, 12, WHITE, 'right');
  p.text('击破 ' + b.kills + ' / ' + TROOP_COUNT, 330, 80, 12, PALE, 'right');
  p.text('得分  ' + b.score.total.toLocaleString('zh-CN'), 26, 103, 13, WHITE);
  const chainText = b.score.chain ? b.score.chain + ' 连  ×' + multiplier(b.score.chain) + '  ·  ' +
    seconds(CHAIN_MS - (b.ms - b.score.lastKill)) + '秒' : '目标 ' + time(b.targetMs);
  p.text(chainText, 330, 103, 12, PALE, 'right');

  const skills = [['翻滚', 'roll'], ['弦月', 'crescent'], ['蓄斩', 'charge']] as const;
  p.rect({ x: 14, y: 527, w: 332, h: 34 }, PANEL, 8);
  skills.forEach(([label, move], i) => {
    const x = 25 + i * 109;
    const rest = b.remaining(move);
    p.text(label, x, 540, 11, WHITE);
    p.text(rest ? seconds(rest) + '秒' : '就绪', x + 87, 540, 10, rest ? DIM : PALE, 'right');
    p.rect({ x, y: 550, w: 87, h: 2 }, TRACK, 1);
    p.rect({ x, y: 550, w: 87 * (1 - rest / b.cooldowns[move]), h: 2 }, PALE, 1);
  });

  const opportunities = b.enemies.filter(e => b.executable(e));
  const until = Math.max(0, ...opportunities.map(e => e.markUntil - b.ms));
  button(p, executeBox, '斩杀', until ? '斩印 ' + seconds(until) + ' 秒' : '等待斩印', until > 0);
  button(p, shockBox, '震域', b.rage >= 100 ? '怒满 · 可放' : '怒气 ' + b.rage + ' / 100', b.rage >= 100);
  button(p, pauseBox, '暂歇');
  if (run.notice) {
    p.rect({ x: 96, y: 488, w: 168, h: 28 }, PANEL, 9);
    p.text(run.notice, WIDTH / 2, 502, 13, WHITE, 'center');
  }
}

function modal(p: Painting, run: CourtyardRun) {
  const b = run.battle;
  p.rect({ x: 0, y: 0, w: WIDTH, h: HEIGHT }, '#171d1caa');
  if (b.phase === 'countdown') {
    p.text(String(Math.ceil(b.countdown / 1000)), WIDTH / 2, 303, 65, WHITE, 'center');
    p.text('准备继续', WIDTH / 2, 368, 16, WHITE, 'center');
    return;
  }
  const card = { x: 36, y: 130, w: 288, h: 396 };
  p.rect(card, WHITE, 14);
  p.text('雁津关 · 山河卷', WIDTH / 2, 162, 13, '#505b57', 'center');
  const title = b.phase === 'ready' ? '松江古渡' : b.phase === 'paused' ? '暂歇' : b.phase === 'won' ? '渡口已清' : '行者倒地';
  p.text(title, WIDTH / 2, 207, 32, INK, 'center');
  p.rect({ x: 78, y: 239, w: 204, h: 1 }, '#88928b7a');

  const lines: [string, string][] = [];
  if (b.phase === 'ready') {
    lines.push(['点地', '奔跑连斩'], ['划动', '弦月斩'], ['同处双点', '翻滚'], ['按住再松', '蓄力斩']);
    p.text('斩印亮起可斩杀，怒满可发动震域', WIDTH / 2, 422, 12, INK, 'center');
  } else if (b.phase === 'paused') {
    lines.push(['已战', time(b.ms)], ['击破', b.kills + ' / ' + TROOP_COUNT], ['得分', String(b.score.total)]);
  } else if (b.result) {
    const r = b.result;
    lines.push(['击破', String(r.parts.kills)], ['连击', String(r.parts.combo)],
      ['技巧', String(r.parts.skill)], ['清关', String(r.parts.clear)]);
    p.text('总分  ' + r.total.toLocaleString('zh-CN'), WIDTH / 2, 401, 21, INK, 'center');
    p.text(time(r.ms) + '  ·  ' + r.kills + ' / ' + TROOP_COUNT + ' 击破  ·  最高 ' + r.bestChain + ' 连',
      WIDTH / 2, 432, 12, '#505b57', 'center');
  }
  lines.forEach(([name, value], i) => {
    p.text(name, 74, 269 + 32 * i, 14, '#505b57');
    p.text(value, 286, 269 + 32 * i, 15, INK, 'right');
  });
  const primary = b.phase === 'ready' ? '开始突围' : b.phase === 'paused' ? '继续' : '再战';
  p.rect(modalButton, INK, 8);
  p.text(primary, WIDTH / 2, modalButton.y + modalButton.h / 2, 16, WHITE, 'center');
}

export function paintBattle(p: Painting, run: CourtyardRun) {
  if (run.battle.phase === 'battle') {
    field(p, run);
    hud(p, run);
  } else {
    modal(p, run);
  }
}
