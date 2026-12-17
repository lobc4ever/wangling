import { spatter } from './brush.ts';
import { divisions, scroll } from './calligraphy.ts';
import { wetStroke, soak, tint } from './wash.ts';
import { sweepArc } from './ink-particles.ts';
import { CRESCENT_DEGREES, markHeight, warningsFor } from './battle.ts';
import type { Effect, Enemy, Warning } from './battle.ts';
import { CARDS, linked, ORDERS, PAIRS } from './cards.ts';
import { draftBoxes, draftConfirm, modalButton, shockBox } from './controls.ts';
import type { Box, CourtyardRun } from './controls.ts';
import { add, clamp, HEIGHT, WIDTH } from './field.ts';
import type { Point, ScreenPoint } from './field.ts';
import { CHAIN_MS, multiplier } from './score.ts';
import { ENEMIES, isBoss, isTwin, MINIMUM_MS } from './waves.ts';
import type { Part } from '../enemy-atlas/assets/Atlas/Ink.ts';
import { soldierRing, warningCover } from './warning-rings.ts';

export interface Painting {
  readonly worldVfx?: boolean;
  /** Set only when the world renderer receives battle.effects as DrawFrame.skills. */
  readonly worldSkills?: boolean;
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

function arc(run: CourtyardRun, origin: Point, radius: number, start = 0, sweep = Math.PI * 2,
    n = divisions(radius,sweep)) {
  return Array.from({ length: n+1 }, (_, i) => {
    const theta = start + i * sweep / n;
    return run.camera.project({ x: origin.x + radius * Math.cos(theta), z: origin.z + radius * Math.sin(theta) }, 0.045);
  });
}

const gold = '#c89c54', seal = '#a43a2b', rice = '#ebdab4', soot = '#292e2d';
const tau = Math.PI*2;
// Taper each pass against the local tangent. Gaps in the dry tracks leave
// the paper showing, while the centre of the stroke stays on the supplied arc.
function nib(p: Painting, line: ScreenPoint[], width: number, pigment: string, opacity: number, seed: number) {
  if (line.length<2 || opacity<=0) return;
  if (!p.polygon) {
    p.path(line,tint(pigment,opacity),width*.64);
    return;
  }
  const n=line.length-1;
  const edges=line.map((q,i)=>{
    const a=line[Math.max(0,i-1)], b=line[Math.min(n,i+1)], u=i/n;
    const x=b.y-a.y, y=a.x-b.x, len=Math.hypot(x,y)||1;
    const load=(.09+Math.sin(Math.PI*u)**.48)*(1.3-.78*u);
    const w=width*.5*load*(1+.17*Math.sin(17*u+seed)+.12*Math.cos(i*2.61+seed))/len;
    return (side:number)=>({x:q.x+x*w*side,y:q.y+y*w*side});
  });
  const stroke=(from:number,to:number,left:number,right:number,ink:string,alpha:number)=>{
    const part=edges.slice(Math.floor(from*n),Math.ceil(to*n)+1);
    p.polygon!([...part.map(f=>f(left)),...part.reverse().map(f=>f(right))],tint(ink,opacity*alpha));
  };
  stroke(0,1,-1.35,1.36,soot,.21);
  stroke(0,1,-.92,.81,soot,.83);
  stroke(.01,.91,-.48,.46,pigment,.97);
  stroke(.07,.48,-.11,.16,rice,.86);
  stroke(.33,.84,.91,1.12,pigment,.77);
}
function inkArc(p: Painting, run: CourtyardRun, center: Point, radius: number, pigment: string,
    start=-Math.PI/2, sweep=tau, width=4.1, alpha=1) {
  if (radius <= .01 || Math.abs(sweep)<.001) return;
  const breath=.89+.11*Math.sin(run.battle.ms*.005);
  const n=Math.abs(sweep)>5 ? 3 : Math.abs(sweep)>2 ? 2 : 1;
  for (let j=0; j<n; ++j) {
    const offset=j===0 ? 0 : j===1 ? .91 : 2.14;
    const part=n===1 ? 1 : j===0 ? .88 : j===1 ? (n===2 ? 1.09 : 1.17) : .86;
    nib(p,arc(run,center,radius,start+sweep*offset/n,sweep*part/n),
      width*breath*(j===1 ? .76 : 1),pigment,alpha*breath,j+4);
  }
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
    const hub=run.camera.project(run.battle.player);
    const near=Math.hypot(q.x-hub.x,q.y-hub.y+13)<25;
    const crowded=run.battle.enemies.length>=16;
    const size = (heavy ? 17 : 11) * (1 - t) * (near?.28:crowded?.54:1);
    const spark = h.blocked ? '#aadaf1' : '#fffff7';
    const dir = Math.atan2(h.away.z, h.away.x) + run.camera.yaw;
    const at = (a: number,r: number) => ({x:q.x+Math.cos(a)*r, y:q.y+Math.sin(a)*r});
    if (!near && !run.reducedEffects && run.ink!=='off' && i < 8) {
      if(i<4) {
        soak(p,q,heavy?21:14,t,h.id,.91);
        const cross=Array.from({length:12},(_,k)=>at(dir-1.04+(k-6)*.016,(k-5)*size*.43));
        wetStroke(p,cross,heavy?5.9:3.9,t,h.id,.95);
      }
      spatter(p,q,dir,t,h.id,heavy ? 36:23,tint('#0b1115',.89*(1-t)));
    }
    const cut = [at(dir-1.15,size*1.4),at(dir+1.99,size*1.58)];
    if(near || run.ink==='off' || run.reducedEffects || !p.polygon) {
      p.path(cut,deep,Math.max(.6,size*.32));
      p.path(cut,spark,Math.max(.4,size*.14));
    } else {
      const a=dir-1.15, r=size*.113;
      const flash=[at(a,-2.22*size),at(dir+.4,r),at(a,1.77*size),at(dir+.4,-r)];
      p.polygon(flash,tint(spark,1-t));
      p.polygon([at(a,-size*1.6),at(dir+.51,r*.49),at(dir+.42,size*.83),
        at(dir+.37,-r*.4)],tint(spark,(1-t)**2*.83));
      p.path([at(a+.05,-size*1.77),at(a+.01,size*.85)],tint(spark,(1-t)*.92),.6);
    }
    if (h.blocked) p.path([at(0,8),at(1.57,8),at(3.14,8),at(4.71,8)],ivory,1.8,true);
  }
}

function effect(p: Painting, run: CourtyardRun, e: Effect) {
  const age = run.battle.ms - e.at;
  if (age < 0) return;
  const rich=run.ink!=='off' && !run.reducedEffects;
  if (e.kind==='shock' || e.kind==='echo' || e.kind==='charge') {
    const start=e.kind==='shock'?112:e.kind==='charge'?64:0;
    const end=e.kind==='shock'?640:e.kind==='charge'?405:446;
    if(age>=end) return;
    const progress=clamp((age-start)/(end-start),0,1);
    const gain=1-(1-clamp(progress*1.55,0,1))**2;
    const radius=age<start ? .46+1.76*(1-age/start) : .46+(e.radius-.46)*gain;
    const fade=clamp((1-progress)*3,0,1);
    if (rich) {
      for (let j=0;j<3;j++) {
        const a=j*tau/3+progress*(e.kind==='charge'?5:1);
        wetStroke(p,arc(run,e.pos,radius*.91,a,1.83),e.kind==='shock'?11:7,progress,j,.88);
      }
    }
    inkArc(p,run,e.pos,radius,e.kind==='echo' ? '#829b9e' : gold,progress*1.6,tau,rich?7:4.7,fade);
    return;
  }
  if (e.kind==='crescent' || e.kind==='return') {
    const back=e.kind==='return', u=clamp((age-(e.hold??0))/(back?295:350),0,1);
    if(u>=1) return;
    const {start,sweep}=sweepArc(e);
    const travel=back?1-clamp((u-.12)/.85,0,1):clamp((u-.1)/.62,0,1);
    const radius=e.radius*(.29+.71*travel), span=sweep*clamp(.07+u*2.5,0,1);
    // The world strip sweeps from local -X to +X. Its yaw grows opposite
    // to the ground-plane atan2(z,x) angle used by this canvas.
    if (rich) scroll(p,run,e.pos,radius,start+sweep,-span,11,u*.79,4,.88);
    inkArc(p,run,e.pos,radius,rice,start+sweep,-span,6,clamp((1-u)*4,0,1));
    return;
  }
  if (age > 370 && e.kind !== 'dust') return;
  const solid = !!e.contacts?.length;
  const t = clamp((age - (e.hold ?? 0)) / (solid ? 230 : 145), 0, 1);
  if (e.contacts && t >= 1) return;
  const heavy = (e.hold ?? 0) >= 45;
  const line = (points: ScreenPoint[], width: number, hue = ivory) => {
    const w = Math.max(0.2,width * (1 - t));
    p.path(points, tint('#111923',(solid?.82:.42)*(1-t)),w*1.14);
    p.path(points,tint(hue,.94*(1-t)),w*.52);
  };
  const contactEdge=(points:ScreenPoint[])=>{
    const light=(1-t)**2;
    p.path(points,tint('#192329',light*.27),solid?1.27:.76);
    p.path(points,tint('#fffef8',light*(solid?.96:.62)),solid?.79:.47);
  };
  if (e.kind === 'fracture' || e.kind === 'blade') {
    const along = { x: Math.cos(e.angle), z: Math.sin(e.angle) };
    const side = { x: -along.z, z: along.x };
    const reach=e.radius*clamp(.08+t*1.76,0,1);
    const tip = add(e.pos, along, reach);
    const edge = (origin: Point, sign: number) => run.camera.project(add(origin, side, sign*(e.amount ?? 0)),0.05);
    for(const sign of [-1,1]) {
      const trace=Array.from({length:11},(_,i)=>edge(add(e.pos,along,reach*i/10),sign*(1-i*0.037)));
      if(rich) wetStroke(p,trace,solid?10:3.1,t,sign*6,solid?1:.46);
      nib(p,trace,3.3,sign>0?gold:rice,1-t,sign);
    }
    line([edge(tip,-1),edge(tip,1)],solid ? 2 : 1.15,rice);
    return;
  }
  if (e.kind === 'auto') {
    const {start,sweep}=sweepArc(e);
    const cut=t*t*.76;
    const width=solid?(heavy?14.2:7.6):4.2;
    if(rich)scroll(p,run,e.pos,e.radius,start,sweep,width,t,e.beat??4,solid?1.12:.55);
    // The complete keyline remains on the collision boundary at contact.
    contactEdge(arc(run,e.pos,e.radius,start+sweep*cut,sweep*(1-cut)));
    return;
  }
  if (e.kind === 'execute' && e.from) {
    const from=e.from;
    if (rich) wetStroke(p,Array.from({length:12},(_,i)=>run.camera.project({
      x:from.x+(e.pos.x-from.x)*i/11,z:from.z+(e.pos.z-from.z)*i/11},0.52+0.46*Math.sin(i*0.29))),
      11,t,9);
    line([run.camera.project(from,0.55),run.camera.project(e.pos,0.55)],2,'#fafbf7');
    const q = run.camera.project(e.pos,0.9);
    for (const k of [-1,1]) {
      const d=clamp(age/64,.34,1);
      const trace=Array.from({length:13},(_,j)=>({x:q.x+4*k*(j-6)*d,y:q.y-3.3*(j-6)*d}));
      nib(p,trace,7,k===1?rice:gold,1-t,4+k);
    }
    return;
  }
  if (e.kind === 'roll') return; // The rig now draws this below the actor.
  if (e.contacts) {
    inkArc(p,run,e.pos,e.radius,gold,t,tau,4,1-t);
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
  inkArc(p,run,e.pos,e.radius,e.kind === 'hit' ? seal : gold,age*.003,tau,4,1-age/370);
  if (e.kind === 'dodge' || e.kind === 'hit') {
    const pt = run.camera.project(e.pos, 2.1 + age / 900);
    p.rect({x: pt.x - 26, y: pt.y - 9, w: 52, h: 18}, BARREN, 8);
    p.text(e.kind === 'hit' ? (e.amount ? '−' + e.amount + ' 气血' : '护盾挡击') : '完美闪避', pt.x, pt.y, 10, WHITE, 'center');
  }
}

function warning(p: Painting, run: CourtyardRun, enemy: Enemy, tell: Warning,
    cover: ReturnType<typeof warningCover>, later = false) {
  const progress = clamp((run.battle.ms - tell.start) / (tell.impact - tell.start), 0, 1);
  const marker = tell.direction ? add(tell.pos, tell.direction, (tell.reach ?? 0) * 0.5) : tell.pos;
  const pt = run.camera.project(marker);
  if (pt.x < 34 || pt.x > WIDTH - 34 || pt.y < 120 || pt.y > 518) {
    const label = tell.move === 'volley' ? '重箭' : tell.move === 'shot' ? '箭线' : tell.move === 'push' ? '前压'
      : enemy.kind === 'spear' ? '突进' : '横扫';
    edgeCue(p, pt, ENEMIES[enemy.kind].name + label);
  }
  if (p.worldVfx) return;
  const pigment=tell.side==='R'?'#829b9e':progress>.78?gold:seal;
  const stroke = (points: ScreenPoint[], width=5) => nib(p,points,width,pigment,.97,3);
  if (tell.direction && tell.reach !== undefined) {
    const along = tell.direction;
    const side = { x: -along.z, z: along.x };
    const tip = add(tell.pos, along, tell.reach);
    const project = (point: Point) => run.camera.project(point, 0.08);
    if (tell.move === 'shot' || tell.move === 'volley') {
      const spacing=tell.side==='R' ? .61 : .94;
      const gap = spacing * (.17+.39*(1-progress));
      for (let i = 0; i < tell.reach; i += spacing) {
        const a = add(tell.pos, along, i);
        const b = add(tell.pos, along, Math.min(tell.reach, i + spacing - gap));
        for (const sign of [-1, 1]) {
          const s=add(a, side, sign * tell.radius), end=add(b, side, sign * tell.radius);
          stroke([s,{x:(s.x+end.x)/2,z:(s.z+end.z)/2},end].map(project), 4);
        }
      }
      return;
    }
    for(const sign of [-1,1]) {
      const start=add(tell.pos,side,sign*tell.radius);
      stroke(Array.from({length:18},(_,j)=>project(add(start,along,tell.reach!*j/17))));
    }
    stroke([add(tip,side,-tell.radius),tip,add(tip,side,tell.radius)].map(project));
    for (let distance = 0.65 + progress * 0.65; distance < tell.reach - 0.15; distance += 1) {
      const arrow = add(tell.pos, along, distance);
      const rear = add(arrow, along, -0.28);
      stroke([add(rear, side, -0.24), arrow, add(rear, side, 0.24)].map(project), 3.2);
    }
    return;
  }

  if (enemy.kind === 'soldier') {
    // Start at screen noon. 120 chords keep each clipping step below 1.5 px
    // for the 1.15 m soldier radius and divide evenly into ten pairs of marks.
    const ring = arc(run,tell.pos,tell.radius,-Math.PI/2-run.camera.yaw,Math.PI*2,120);
    // Keep the existing silhouette split and stroke-only renderer contract.
    // Polygon surfaces can lay a tapered stroke within each clipped section.
    if (!p.polygon) soldierRing(p,ring,cover,progress,later);
    else soldierRing({rect(){},text(){},path(points,_,width){
      if (width>3) p.path(points,tint(soot,.52),3.1);
      else nib(p,points,3.6,later?gold:pigment,.94,2);
    }},ring,cover,progress,later);
    return;
  }
  const start=-Math.PI/2-run.camera.yaw;
  p.path(arc(run,tell.pos,tell.radius,start),tint(soot,.53),1.4);
  inkArc(p,run,tell.pos,tell.radius,seal,start,tau,isBoss(enemy.kind)?7:5);
  inkArc(p,run,tell.pos,tell.radius,gold,start,tau*progress,4);
}

function field(p: Painting, run: CourtyardRun, hero: Part[]) {
  const battle = run.battle;
  if (battle.ms >= MINIMUM_MS - 2500 && battle.ms < MINIMUM_MS) {
    for (const arrival of battle.arrivals.filter(a => isBoss(a.kind))) {
      const center = battle.stage.routes[arrival.route][0];
      const radius = isTwin(arrival.kind) ? 2.8 : 5.34;
      const t=(MINIMUM_MS-battle.ms)/2500;
      inkArc(p,run,center,radius,seal,t*.69,tau,6.2);
      inkArc(p,run,center,radius*t,gold,-t*1.5,tau,3.7);
    }
  }

  for (const e of battle.effects) {
    if (p.worldVfx && (e.kind==='auto' || e.kind==='crescent')) continue;
    if (p.worldSkills && (e.kind==='shock' || e.kind==='echo' || e.kind==='charge' ||
        e.kind==='return' || e.kind==='fracture' || e.kind==='blade' || e.kind==='execute')) continue;
    if ((run.reducedEffects || run.ink==='off') && (e.kind==='dust' || e.kind==='shadow')) continue;
    effect(p,run,e);
  }
  for (const e of battle.effects) impact(p,run,e);
  for (const enemy of battle.enemies) {
    if (!p.worldVfx && isTwin(enemy.kind) && enemy.warning) {
      const foot = run.camera.project(enemy.pos);
      p.path([{ x: foot.x - 11, y: foot.y + 4 }, { x: foot.x + 11, y: foot.y + 4 }], INK, 6);
      p.path([{ x: foot.x - 8, y: foot.y + 4 }, { x: foot.x + 8, y: foot.y + 4 }], WHITE, 1.5);
    }
    const pt = run.camera.project(enemy.pos, markHeight(enemy.kind));
    if (battle.marked(enemy)) {
      const size = battle.executable(enemy) ? 11 : 8;
      const gap = Math.min(5,(enemy.markUntil-battle.ms)/280);
      p.rect({ x: pt.x - size, y: pt.y - size, w: size * 2, h: size * 2 }, battle.executable(enemy)?seal:soot, 3);
      p.text('斩', pt.x, pt.y, size + 1, WHITE, 'center');
      for (let k = 0; k < 4; k++) {
        const a = Math.PI * k / 2 + Math.PI / 4;
        const breath=Math.sin(battle.ms*.008);
        nib(p,Array.from({length:11},(_,i)=>{
          const v=a-.44+i*.088, r=size+gap+1+(4+breath)*Math.sin(Math.PI*i/10);
          return {x:pt.x+Math.cos(v)*r,y:pt.y+Math.sin(v)*r};
        }),4.2,gold,1,k);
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
    inkArc(p,run,battle.player,r,gold,angle-sweep/2,sweep,4.2);
  }
  if (battle.chargeAt !== null) {
    const t=clamp((battle.ms-battle.chargeAt)/820,0,1), start=-Math.PI/2-run.camera.yaw;
    inkArc(p,run,battle.player,2.8,soot,start,tau,3.7,.74);
    inkArc(p,run,battle.player,2.8,t===1?rice:gold,start,tau*t,t===1?6.3:4.9);
  }

  const recentImpact = battle.effects.some(e => e.contacts?.length && battle.ms - e.at < 200);
  if (battle.stage.number === 1 && !battle.startedMoving && !battle.action && battle.chargeAt === null && battle.kills === 0 && !battle.enemies.some(e=>e.warning) && battle.phase === 'battle') {
    const lead = battle.enemies[2]?.pos ?? battle.nextLocation;
    if (lead) {
      const pt = run.camera.project({ x: lead.x, z: lead.z - 1.3 });
      const center = { x: clamp(pt.x, 91, 269), y: clamp(pt.y, 140, 391) };
      inkArc(p,run,{x:lead.x,z:lead.z-1.3},.61,gold,battle.ms*.001,tau,5.7);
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
      inkArc(p,run,location,.62,gold,-battle.ms*.0014,tau,5.4);
      p.rect({ x: pt.x - 45, y: pt.y - 34, w: 90, h: 21 }, BARREN, 10);
      p.text(label, pt.x, pt.y - 23.5, 11, WHITE, 'center');
    }
  } else if (battle.enemies.length > 0) {
    const visible = battle.enemies.map(enemy => run.camera.project(enemy.pos, 0.75));
    const onField = visible.some(pt => pt.x > 18 && pt.x < WIDTH - 18 && pt.y > 127 && pt.y < 503);
    if (!onField) edgeCue(p, visible[0], '敌军来向');
  }
  const rings: {enemy: Enemy; tell: Warning}[] = [];
  for (const enemy of battle.enemies) {
    for (const tell of warningsFor(enemy)) {
      if (!p.worldVfx && enemy.kind === 'soldier') rings.push({enemy,tell});
      else warning(p,run,enemy,tell,[]);
    }
  }
  if (!rings.length) return;
  const cover = warningCover(run.camera,hero);
  // Draw the most imminent edge through both crossings. Never sort the battle list.
  rings.sort((a,b) => b.tell.impact-a.tell.impact || b.enemy.id-a.enemy.id);
  rings.forEach(({enemy,tell},i) => warning(p,run,enemy,tell,cover,i < rings.length-1));
}

function hud(p: Painting, run: CourtyardRun) {
  const b = run.battle;
  // Leave the upper scroll and the gate's moon visible between title and
  // clock. Keep the full turnBox and the reserved interaction area intact.
  const wash = '#142020cf';
  p.rect({ x: 14, y: 15, w: 192, h: 51 }, wash, 6);
  p.rect({ x: 284, y: 15, w: 62, h: 51 }, wash, 6);
  p.rect({ x: 14, y: 71, w: 332, h: 25 }, wash, 5);
  p.rect({ x: 58, y: 24, w: 1, h: 33 }, '#e3c48766');
  p.rect({ x: 14, y: 28, w: 2.5, h: 24 }, bronze);
  p.text('↻', 36, 32, 23, WHITE, 'center');
  p.text('转镜', 36, 53, 10, PALE, 'center');
  const title = b.stage.endless ? '余阵 ' + b.stage.endless + ' 层 · 第 ' + b.stage.number + ' 关'
    : '第 ' + b.stage.number + ' 关  ' + b.stage.name;
  p.text(title, 67, 31, b.stage.endless ? 13 : 15, WHITE);
  const bosses = b.enemies.filter(e => isBoss(e.kind));
  const chapter = b.stage.chapter ?? '初渡';
  p.text(bosses.length ? bosses.map(e => ENEMIES[e.kind].name + ' ' + e.hp).join(' · ') : chapter + '  /  山河卷',
    67, 52, bosses.length > 1 ? 10 : 11, PALE);
  p.text(time(b.ms), 315, 31, 16, WHITE, 'center');
  p.text('目标 ' + time(b.targetMs), 315, 52, 10, PALE, 'center');
  p.text('气血', 23, 83, 11, PALE);
  const barWidth = b.shield ? 51 : 83;
  p.rect({ x: 51, y: 81, w: barWidth, h: 5 }, TRACK, 2);
  p.rect({ x: 51, y: 81, w: barWidth * b.health / 100, h: 5 }, b.health <= 25 ? '#ffb779' : '#88dfc7', 2);
  p.text(String(b.health) + (b.shield ? ' +' + b.shield + '盾' : ''), 160, 83, 11, WHITE, 'right');
  p.text('得分  ' + run.total.toLocaleString('zh-CN'), 175, 83, 11, WHITE);
  p.text('击破 ' + b.kills + '/' + b.arrivals.length, 337, 83, 11, PALE, 'right');
  if (b.score.chain) {
    const chainText = b.score.chain + ' 连  ×' + multiplier(b.score.chain) + '  ·  ' +
      seconds(CHAIN_MS - (b.ms - b.score.lastKill)) + '秒';
    p.rect({ x: 218, y: 100, w: 128, h: 20 }, wash, 5);
    p.text(chainText, 337, 110, 11, '#f1d29e', 'right');
  }

  const skills = [['闪身', 'roll'], ['弦月', 'crescent'], ['蓄斩', 'charge']] as const;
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
    lines.push(['点地', '奔跑连斩'], ['划动', '弦月斩'], ['同处双点', '闪身'], ['按住再松', '蓄力斩']);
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

export function paintBattle(p: Painting, run: CourtyardRun, hero: Part[] = []) {
  if (run.battle.phase === 'battle') {
    field(p, run, hero);
    hud(p, run);
  } else {
    if (run.offer) draft(p, run);
    else modal(p, run);
  }
}
