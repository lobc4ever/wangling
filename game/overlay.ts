import { CRESCENT_DEGREES, markHeight, warningsFor } from './battle.ts';
import type { Effect, Enemy, Warning } from './battle.ts';
import { CARDS, linked, ORDERS, PAIRS } from './cards.ts';
import { draftBoxes, draftConfirm, modalButton, shockBox } from './controls.ts';
import type { Box, CourtyardRun } from './controls.ts';
import { add, clamp, HEIGHT, WIDTH } from './field.ts';
import type { Point, ScreenPoint } from './field.ts';
import { CHAIN_MS, multiplier } from './score.ts';
import { ENEMIES, isBoss, isTwin, MINIMUM_MS } from './waves.ts';

export interface Painting {
  polygon?(points: ScreenPoint[], color: string): void;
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
  p.rect(box, strong ? '#fce6b6' : '#112725ed', 6);
  p.text(name, cx, box.y + box.h / 2 - (sub ? 7 : 0), 16, strong ? INK : WHITE, 'center');
  if (strong) p.rect({x:box.x+13,y:box.y+6,w:box.w-26,h:1.2},'#886328');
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

const ivory = '#fffbe3', bronze = '#f1be69', deep = '#112728';
function impact(p: Painting, run: CourtyardRun, e: Effect) {
  const age = run.battle.ms - e.at;
  if (!e.contacts || age >= 200) return;
  const t = clamp((age - (e.hold ?? 0)) / (200 - (e.hold ?? 0)), 0, 1);
  const heavy = (e.hold ?? 0) >= 45;
  for (const [i, h] of e.contacts.entries()) {
    const q = run.camera.project(h.pos, Math.min(1.35, markHeight(h.kind) * 0.47));
    const size = (heavy ? 17 : 11) * (1 - t);
    const spark = h.blocked ? '#aadaf1' : heavy ? bronze : ivory;
    const dir = Math.atan2(h.away.z, h.away.x) + run.camera.yaw;
    const at = (a: number,r: number) => ({x:q.x+Math.cos(a)*r, y:q.y+Math.sin(a)*r});
    if (!run.reducedEffects && i < 8) {
      for (let j=0; j<(heavy ? 8 : 5); j++) {
        const a = dir + Math.sin(j * 8 + h.id) * 1.88;
        const r = (j % 3 + 1) * (3 + 12*t) * (heavy ? 1.3 : 1);
        const end = at(a,r);
        p.path([at(a,r*0.64),end],j%3 ? '#14221fe0' : spark, Math.max(0.3,(1-t)*(j%3+1)));
        if (j%2) p.rect({x:end.x+3,y:end.y+3,w:2.3*(1-t),h:2.3*(1-t)},deep);
      }
    }
    const cut = [at(dir-1.15,size*0.85),at(dir+1.99,size*1.27)];
    p.path(cut,deep,Math.max(0.6,size*0.54));
    p.path(cut,spark,Math.max(0.4,size*0.28));
    p.path([at(dir,size*0.7),at(dir+Math.PI,size*0.7)],ivory,1.8*(1-t));
    if (h.blocked) p.path([at(0,8),at(1.57,8),at(3.14,8),at(4.71,8)],ivory,1.8,true);
  }
}

function effect(p: Painting, run: CourtyardRun, e: Effect) {
  const age = run.battle.ms - e.at;
  if (age > 370 && e.kind !== 'dust') return;
  const solid = !!e.contacts?.length;
  const t = clamp((age - (e.hold ?? 0)) / (solid ? 230 : 145), 0, 1);
  if (e.contacts && t >= 1) return;
  const heavy = (e.hold ?? 0) >= 45;
  const line = (points: ScreenPoint[], width: number, hue = ivory) => {
    const w = Math.max(0.25,width * (1 - t));
    p.path(points, solid ? '#0d2224eb' : '#20322f88', w * 1.7);
    p.path(points, hue, w * 0.65);
  };
  if (e.kind === 'fracture' || e.kind === 'blade') {
    const along = { x: Math.cos(e.angle), z: Math.sin(e.angle) };
    const side = { x: -along.z, z: along.x };
    const tip = add(e.pos, along, e.radius);
    const edge = (origin: Point, sign: number) => run.camera.project(add(origin, side, sign*(e.amount ?? 0)),0.05);
    line([edge(e.pos,-1),edge(tip,-1),edge(tip,1),edge(e.pos,1)],solid ? 3 : 1.15);
    return;
  }
  if (e.kind === 'auto' || e.kind === 'crescent' || e.kind === 'return') {
    const sweep = Math.PI * (e.degrees ?? CRESCENT_DEGREES) / 180;
    const reverse = e.beat === 1 || e.kind === 'return';
    const start = e.angle + (reverse ? 0.5 : -0.5) * sweep;
    const points = arc(run,e.pos,e.radius,start,(reverse ? -1 : 1)*sweep);
    // Complete hit boundary at contact. Erase the trailing end, never grow into range.
    const tail = Math.min(22, Math.floor(23*t));
    const shown = points.slice(tail);
    if (solid) {
      const ink = heavy ? bronze : '#ffefc0';
      const trail = (depth: number) => shown.map((_,i) => {
        const offset = (tail+i)/24;
        const a = start + (reverse ? -1 : 1)*sweep*offset;
        const brush = (0.05 + Math.sin(Math.PI*i/(shown.length-1)) * (0.45 + offset)) * (1-t);
        const r = e.radius - depth*brush;
        return run.camera.project(add(e.pos,{x:Math.cos(a),z:Math.sin(a)},r),0.045);
      });
      const width = heavy ? 0.56 : e.kind === 'auto' ? 0.31 : 0.44;
      p.polygon?.([...shown,...trail(width).reverse()],'#132420e0');
      p.polygon?.([...shown,...trail(width*0.6).reverse()],ivory);
      line(shown,heavy ? 2.4 : 1.55,ink);
      if (tail < 18) {
        p.path(trail(width*0.86).slice(1,-3),ink,(heavy ? 1.62 : 0.9)*(1-t));
        p.path(trail(width*1.33).slice(2,-2),'#142421b0',1.1*(1-t));
      }
    } else line(shown,1.25);
    return;
  }
  if (e.kind === 'execute' && e.from) {
    line([run.camera.project(e.from,0.55),run.camera.project(e.pos,0.55)],5,bronze);
    const q = run.camera.project(e.pos,0.9);
    for (const k of [-1,1]) line([{x:q.x-22*k,y:q.y+16},{x:q.x+24*k,y:q.y-22}],4);
    return;
  }
  if (e.kind === 'roll') {
    if (age >= 240) return;
    const behind = run.camera.project(e.pos,0.22), at = run.camera.project(run.battle.player,0.22);
    for (const d of [-4,4]) p.path([{x:behind.x+d,y:behind.y},{x:at.x+d,y:at.y}],'#f6fce0ad',1.8);
    return;
  }
  if (e.contacts) {
    line(arc(run,e.pos,e.radius),solid ? heavy ? 5.4 : 3.5 : 1.1, heavy ? bronze : ivory);
    if (solid && e.kind !== 'echo') {
      const radius = e.radius * (0.6 + t*0.56);
      p.path(arc(run,e.pos,radius),'#213c39a8',5*(1-t),true);
      p.path(arc(run,e.pos,radius*0.96),ivory,2*(1-t),true);
    }
    return;
  }
  if (e.kind === 'dust') {
    if (age > 400) return;
    const pt = run.camera.project(e.pos);
    for (let i=0;i<3;i++) {
      const x = pt.x + (i-1)*(8+age/30), y = pt.y - age/35 - i%2*4;
      p.rect({x,y,w:3,h:2},'#28362f75');
    }
    return;
  }
  p.path(arc(run,e.pos,e.radius),e.kind === 'hit' ? deep : bronze,3,true);
  if (e.kind === 'dodge' || e.kind === 'hit') {
    const pt = run.camera.project(e.pos, 2.1 + age / 900);
    p.rect({x: pt.x - 26, y: pt.y - 9, w: 52, h: 18}, BARREN, 8);
    p.text(e.kind === 'hit' ? (e.amount ? '−' + e.amount + ' 气血' : '护盾挡击') : '完美闪避', pt.x, pt.y, 10, WHITE, 'center');
  }
}

function warning(p: Painting, run: CourtyardRun, enemy: Enemy, tell: Warning) {
  const progress = clamp((run.battle.ms - tell.start) / (tell.impact - tell.start), 0, 1);
  const marker = tell.direction ? add(tell.pos, tell.direction, (tell.reach ?? 0) * 0.5) : tell.pos;
  const pt = run.camera.project(marker);
  if (pt.x < 34 || pt.x > WIDTH - 34 || pt.y < 120 || pt.y > 518) {
    const label = tell.move === 'volley' ? '重箭' : tell.move === 'shot' ? '箭线' : tell.move === 'push' ? '前压'
      : enemy.kind === 'spear' ? '突进' : '横扫';
    edgeCue(p, pt, ENEMIES[enemy.kind].name + label);
  }
  const outlined = (points: ScreenPoint[], closed = false, heavy = 6) => {
    p.path(points, '#0d181cff', heavy + 1, closed);
    p.path(points, progress > 0.78 ? '#ffe5a6' : '#fffff4', Math.max(1.5, heavy * 0.46), closed);
  };
  if (tell.direction && tell.reach !== undefined) {
    const along = tell.direction;
    const side = { x: -along.z, z: along.x };
    const tip = add(tell.pos, along, tell.reach);
    const ends = add(tip, along, -0.5);
    const project = (point: Point) => run.camera.project(point, 0.08);
    if (tell.move === 'shot' || tell.move === 'volley') {
      const gap = 0.62 * (1 - progress);
      for (let i = 0; i < tell.reach; i += 0.85) {
        const a = add(tell.pos, along, i);
        const b = add(tell.pos, along, Math.min(tell.reach, i + 0.85 - gap));
        for (const sign of [-1, 1]) {
          outlined([add(a, side, sign * tell.radius), add(b, side, sign * tell.radius)].map(project), false, 4);
        }
      }
      return;
    }
    outlined([add(tell.pos, side, -tell.radius), add(ends, side, -tell.radius), tip,
      add(ends, side, tell.radius), add(tell.pos, side, tell.radius)].map(project));
    for (let distance = 0.65 + progress * 0.65; distance < tell.reach - 0.15; distance += 1) {
      const arrow = add(tell.pos, along, distance);
      const rear = add(arrow, along, -0.28);
      outlined([add(rear, side, -0.24), arrow, add(rear, side, 0.24)].map(project), false, 3.2);
    }
    return;
  }

  if (isBoss(enemy.kind)) {
    const teeth = Array.from({ length: 64 }, (_, i) => {
      const angle = i * Math.PI / 32;
      const radius = tell.radius - (i % 4 === 1 || i % 4 === 2 ? 0.18 : 0);
      return run.camera.project(add(tell.pos, { x: Math.cos(angle), z: Math.sin(angle) }, radius));
    });
    outlined(teeth, true, 7);
    for (let i = -4; i <= 4; i++) {
      const r = tell.radius - 0.4;
      const x = i * r / 5;
      const z = Math.sqrt(r * r - x * x);
      const strip = [{x, z: -z}, {x, z}].map(offset => run.camera.project(add(tell.pos, offset)));
      p.path(strip, '#22282855', 1.2);
    }
  } else outlined(arc(run, tell.pos, tell.radius), true, 4);
  outlined(arc(run, tell.pos, tell.radius * (1 - 0.7 * progress)), true, isBoss(enemy.kind) ? 4 : 2);
}

function field(p: Painting, run: CourtyardRun) {
  const battle = run.battle;
  for (const bounds of [battle.stage.bounds, ...battle.stage.obstacles]) {
    const bound = [
      { x: bounds.left, z: bounds.north }, { x: bounds.right, z: bounds.north },
      { x: bounds.right, z: bounds.south }, { x: bounds.left, z: bounds.south },
    ].map(c => run.camera.project(c));
    p.path(bound, '#fcfcf389', 1.2, true);
  }
  if (battle.ms >= MINIMUM_MS - 2500 && battle.ms < MINIMUM_MS) {
    for (const arrival of battle.arrivals.filter(a => isBoss(a.kind))) {
      const center = battle.stage.routes[arrival.route][0];
      const radius = isTwin(arrival.kind) ? 2.8 : 5.34;
      p.path(arc(run, center, radius), '#1e2424b0', 4, true);
      p.path(arc(run, center, radius * (MINIMUM_MS - battle.ms) / 2500), WHITE, 1.7, true);
    }
  }

  for (const e of battle.effects) if (!run.reducedEffects || e.kind === 'hit' || e.kind === 'dodge') effect(p, run, e);
  for (const e of battle.effects) impact(p,run,e);
  for (const enemy of battle.enemies) {
    if (isTwin(enemy.kind) && enemy.warning) {
      const foot = run.camera.project(enemy.pos);
      p.path([{ x: foot.x - 11, y: foot.y + 4 }, { x: foot.x + 11, y: foot.y + 4 }], INK, 6);
      p.path([{ x: foot.x - 8, y: foot.y + 4 }, { x: foot.x + 8, y: foot.y + 4 }], WHITE, 1.5);
    }
    const pt = run.camera.project(enemy.pos, markHeight(enemy.kind));
    if (battle.marked(enemy)) {
      const size = battle.executable(enemy) ? 11 : 8;
      const gap = Math.min(5,(enemy.markUntil-battle.ms)/280);
      p.rect({ x: pt.x - size, y: pt.y - size, w: size * 2, h: size * 2 }, INK, size);
      p.text('斩', pt.x, pt.y, size + 1, WHITE, 'center');
      for (let k = 0; k < 4; k++) {
        const a = Math.PI * k / 2 + Math.PI / 4;
        p.path([size + 1 + gap, size + 5 + gap].map(r => ({
          x: pt.x + Math.cos(a) * r, y: pt.y + Math.sin(a) * r,
        })), WHITE, 2);
      }
    } else if (enemy.hp !== enemy.maxHp) {
      p.rect({ x: pt.x - 10, y: pt.y - 1, w: 20, h: 3 }, INK, 1);
      p.rect({ x: pt.x - 9, y: pt.y, w: 18 * enemy.hp / enemy.maxHp, h: 1 }, WHITE);
    }
  }
  if (run.swipe) {
    const direction = run.swipe;
    const angle = Math.atan2(direction.z,direction.x);
    const r = battle.crescentRadius;
    const sweep = Math.PI*CRESCENT_DEGREES/180;
    p.path(arc(run,battle.player,r,angle-sweep/2,sweep),'#13252175',1.4);
  }
  if (battle.chargeAt !== null) {
    p.path(arc(run, battle.player, 2.8), '#202826b5', 3, true);
    p.path(arc(run, battle.player, 2.8, -Math.PI / 2, Math.PI * 2 * clamp((battle.ms - battle.chargeAt) / 820, 0.1, 1)), WHITE, 2);
  }

  const recentImpact = battle.effects.some(e => e.contacts?.length && battle.ms - e.at < 200);
  if (battle.stage.number === 1 && !battle.startedMoving && !battle.action && battle.chargeAt === null && battle.kills === 0 && !battle.enemies.some(e=>e.warning) && battle.phase === 'battle') {
    const lead = battle.enemies[2]?.pos ?? battle.nextLocation;
    if (lead) {
      const pt = run.camera.project({ x: lead.x, z: lead.z - 1.3 });
      const center = { x: clamp(pt.x, 91, 269), y: clamp(pt.y, 140, 391) };
      p.path(arc(run, { x: lead.x, z: lead.z - 1.3 }, 0.61), INK, 4, true);
      p.path(arc(run, { x: lead.x, z: lead.z - 1.3 }, 0.61), WHITE, 2, true);
      p.rect({ x: center.x - 68, y: center.y - 38, w: 136, h: 23 }, PANEL, 11);
      p.text(battle.stage.hint, center.x, center.y - 26, 13, WHITE, 'center');
    }
  } else if (!recentImpact && (battle.enemies.length === 0 || (battle.nextArrival && battle.nextArrival.due - battle.ms <= 450)) && battle.nextLocation) {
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
    if (!onField) edgeCue(p, visible[0], '敌军来向');
  }
  for (const enemy of battle.enemies) for (const tell of warningsFor(enemy)) warning(p,run,enemy,tell);
}

function hud(p: Painting, run: CourtyardRun) {
  const b = run.battle;
  p.rect({ x: 14, y: 17, w: 332, h: 103 }, '#112725ed', 7);
  p.rect({x:67,y:68,w:262,h:0.8},'#e3c48744');
  p.rect({x:14,y:32,w:2.5,h:26}, bronze);
  p.rect({ x: 25, y: 24, w: 29, h: 29 }, '#eef1e52a', 5);
  p.text('↻', 39.5, 37, 22, WHITE, 'center');
  p.text('转镜', 39.5, 60, 9, DIM, 'center');
  const title = b.stage.endless ? '余阵 ' + b.stage.endless + ' 层 · 第 ' + b.stage.number + ' 关'
    : '第 ' + b.stage.number + ' 关  ' + b.stage.name;
  p.text(title, 67, 37, 17, WHITE);
  const bosses = b.enemies.filter(e => isBoss(e.kind));
  const chapter = b.stage.chapter ?? '初渡';
  p.text(bosses.length ? bosses.map(e => ENEMIES[e.kind].name + ' ' + e.hp).join('  ·  ') : chapter + '  /  山河卷',
    67, 58, 11, PALE);
  p.text(time(b.ms), 330, 37, 18, WHITE, 'right');
  p.text('气血', 26, 80, 11, PALE);
  const barWidth = b.shield ? 112 : 132;
  p.rect({ x: 59, y: 78, w: barWidth, h: 5 }, TRACK, 2);
  p.rect({ x: 59, y: 78, w: barWidth * b.health / 100, h: 5 }, b.health <= 25 ? '#ffb779' : '#88dfc7', 2);
  p.text(String(b.health) + (b.shield ? ' +' + b.shield + '盾' : ''), 240, 80, 12, WHITE, 'right');
  p.text('击破 ' + b.kills + ' / ' + b.arrivals.length, 330, 80, 12, PALE, 'right');
  p.text('得分  ' + run.total.toLocaleString('zh-CN'), 26, 103, 13, WHITE);
  const chainText = b.score.chain ? b.score.chain + ' 连  ×' + multiplier(b.score.chain) + '  ·  ' +
    seconds(CHAIN_MS - (b.ms - b.score.lastKill)) + '秒' : '目标 ' + time(b.targetMs);
  p.text(chainText, 330, 103, 12, PALE, 'right');

  const skills = [['翻滚', 'roll'], ['弦月', 'crescent'], ['蓄斩', 'charge']] as const;
  p.rect({ x: 14, y: 527, w: 332, h: 34 }, '#112725ed', 6);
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
  button(p, run.actionBoxes.execute, '斩杀', until ? '斩印 ' + seconds(until) + ' 秒' : '等待斩印', until > 0);
  button(p, shockBox, '震域', b.rage >= 100 ? '怒满 · 可放' : '怒气 ' + b.rage + ' / 100', b.rage >= 100);
  if (b.rage > 0 && b.rage < 100) p.rect({x:135,y:615,w:99*b.rage/100,h:2},bronze);
  button(p, run.actionBoxes.pause, '暂歇');
  const recoveringBoss = b.stage.number === 5 && b.enemies.some(e => e.kind === 'general' && e.recovering);
  const hint = run.notice || (!b.lessonDone && (recoveringBoss ? '按住再松，趁收招打满蓄斩'
    : b.stage.number !== 1 && b.ms < 6200 ? b.stage.hint : ''));
  if (hint) {
    const w = Math.min(330, hint.length * 13 + 28);
    p.rect({ x: (WIDTH - w) / 2, y: 488, w, h: 28 }, PANEL, 9);
    p.text(hint, WIDTH / 2, 502, hint.length > 23 ? 11 : 13, WHITE, 'center');
  }
}

export function draft(p: Painting, run: CourtyardRun, controls = true) {
  const options = run.offer!;
  const b = run.battle;
  p.rect({ x: 0, y: 0, w: WIDTH, h: HEIGHT }, '#17201fe8');
  const passage = { 5: '初渡 · 第一册', 10: '回声 · 第二册', 15: '同袍 · 第三册', 20: '四册已合，雁渡天明' } as Record<number, string>;
  p.text(passage[b.stage.number] ?? b.stage.name + ' · 已清场', 26, 45, 14, PALE);
  if (b.stage.number === 20) {
    for (const [x, y] of [[284, 38], [313, 55]]) {
      p.path([{ x: x - 14, y: y - 7 }, { x: x - 4, y }, { x, y: y + 5 },
        { x: x + 4, y }, { x: x + 15, y: y - 8 }], PALE, 3);
    }
    p.text('择艺后进入余阵', 333, 89, 12, WHITE, 'right');
  }
  p.text('择艺', 24, 81, 32, WHITE);
  p.text('气血 ' + b.health + '  ·  怒气 ' + b.rage + '  ·  总分 ' + run.total.toLocaleString('zh-CN'), 27, 119, 12, PALE);
  options.forEach((pick, index) => {
    const box = draftBoxes[index];
    const focused = run.selected === index;
    p.rect(box, focused ? WHITE : '#333c39', 10);
    const main = focused ? INK : WHITE;
    const sub = focused ? '#485651' : PALE;
    const card = pick.kind === 'card' ? CARDS[pick.id] : ORDERS[pick.id];
    p.text(card.name, 41, box.y + 21, 19, main);
    if (pick.kind === 'card') {
      p.text(pick.rank === 1 ? '初得 · 一星' : '★ ' + (pick.rank - 1) + '  →  ' + pick.rank, 316, box.y + 20, 12, sub, 'right');
      const detail = CARDS[pick.id].describe(CARDS[pick.id].values[pick.rank - 1]);
      p.text(detail, 41, box.y + 48, 12, main);
      const pair = run.previewLink(index);
      if (pair) p.text('本次解锁 ' + pair.name, 41, box.y + 68, 11, sub);
      else if (pick.rank > 1) {
        const values = CARDS[pick.id].values;
        p.text('当前 ' + values[pick.rank - 2] + '  →  ' + values[pick.rank - 1], 41, box.y + 68, 11, sub);
      }
    } else {
      p.text(ORDERS[pick.id].detail, 41, box.y + 49, 12, main);
      p.text('军令 · 持续一关', 316, box.y + 20, 11, sub, 'right');
    }
  });
  const held = Object.entries(run.ranks).filter(([, rank]) => rank > 0) as [keyof typeof CARDS, number][];
  const known = PAIRS.filter(pair => linked(run.ranks, pair)).map(pair => pair.name);
  if (held.length) {
    const inventory = held.map(([id, rank]) => CARDS[id].name + ' ' + rank + '★');
    for (let i = 0; i < inventory.length; i += 4) {
      p.text(inventory.slice(i, i + 4).join('   '), 27, 450 + i * 4.5, 11, PALE);
    }
  }
  if (known.length) p.text(known.join(' · '), 27, 493, 12, WHITE);
  if (controls) button(p, draftConfirm, '免费选这项', run.selected >= 0 ? '' : '先轻点一张牌', run.selected >= 0);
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
  const title = b.phase === 'ready' ? b.stage.name : b.phase === 'paused' ? '暂歇' : b.phase === 'won' ? '本卷已通' : '行者倒地';
  p.text(title, WIDTH / 2, 207, 32, INK, 'center');
  p.rect({ x: 78, y: 239, w: 204, h: 1 }, '#88928b7a');

  const lines: [string, string][] = [];
  if (b.phase === 'ready') {
    lines.push(['点地', '奔跑连斩'], ['划动', '弦月斩'], ['同处双点', '翻滚'], ['按住再松', '蓄力斩']);
    p.text('斩印亮起可斩杀，怒满可发动震域', WIDTH / 2, 422, 12, INK, 'center');
  } else if (b.phase === 'paused') {
    lines.push(['已战', time(b.ms)], ['击破', b.kills + ' / ' + b.arrivals.length], ['得分', String(run.total)]);
  } else if (run.summary) {
    const r = run.summary;
    lines.push(['击破', String(r.parts.kills)], ['连击', String(r.parts.combo)],
      ['技巧', String(r.parts.skill)], ['清关', String(r.parts.clear)]);
    p.text('总分  ' + r.total.toLocaleString('zh-CN'), WIDTH / 2, 401, 21, INK, 'center');
    p.text(time(r.ms) + '  ·  已清 ' + r.cleared + ' 关  ·  最高 ' + r.bestChain + ' 连',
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
    if (run.offer) draft(p, run);
    else modal(p, run);
  }
}
