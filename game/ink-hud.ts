import { MARK_MS } from './battle.ts';
import type { CourtyardBattle, Enemy } from './battle.ts';
import { shockBox } from './controls.ts';
import type { Box, CourtyardRun } from './controls.ts';
import { clamp } from './field.ts';
import type { ScreenPoint } from './field.ts';
import type { Painting } from './overlay.ts';
import { box, clock, ease, ink, label, line, paper, points, red, shade, silver, sprite } from './paper.ts';
import { CHAIN_MS, multiplier } from './score.ts';
import { ENEMIES, isBoss } from './waves.ts';

const seconds=(ms:number)=>(Math.ceil(ms/100)/10).toFixed(1)+'秒';
const trace=(x:number,y:number,r:number,f=1,ry=r)=>Array.from({length:49},(_,i)=>{
  const a=Math.PI*(i*f/24-.5);
  return {x:x+r*Math.cos(a),y:y+ry*Math.sin(a)};
});

export function mark(p:Painting,run:CourtyardRun,enemy:Enemy,pt:ScreenPoint) {
  const b=run.battle, ready=!b.actionLock && b.executable(enemy);
  const age=MARK_MS-(enemy.markUntil-b.ms);
  const gap=ready && !run.reducedEffects && run.ink!=='off' ? 6*(1-ease(age/120)) : 0;
  const {x,y}=pt, r=ready?15:11;
  const diamond=[{x,y:y-r},{x:x+r,y},{x,y:y+r},{x:x-r,y}];
  if (p.polygon) p.polygon(diamond,ready?red:'#3b3b3b');
  else p.rect(box(x-r*.75,y-r*.75,1.5*r,1.5*r),ready?red:'#444444',3);
  p.path(diamond,ink,2.8,true);
  p.path(diamond,silver,.95,true);
  if (ready) for (let k=0;k<4;k++) {
    const a=Math.PI*k/2, c=Math.cos(a),s=Math.sin(a);
    const at=(u:number,v:number)=>({x:x+(u+gap)*c-v*s,y:y+(u+gap)*s+v*c});
    const plume=[at(10,0),at(13,-3),at(16,-2.5),at(20,0),at(16,2.5),at(13,3)];
    p.polygon?.(plume,paper);
    p.path(plume,ink,1,true);
    p.path([at(11,0),at(18,0)],'#585858',.75);
  }
  label(p,'斩',x,y,ready?14:11,paper,'kai');
}

function sword(p:Painting,b:CourtyardBattle) {
  const x=33,y=69,w=208, hp=clamp(b.health/100,0,1);
  if (!sprite(p,662,452,35,46,box(0,51,35,46))) {
    line(p,9,73,33,73,silver,4);
    line(p,29,65,29,81,paper,2);
  }
  const blade=[{x,y},{x:x+w-10,y},{x:x+w,y:y+4},{x:x+w-10,y:y+8},{x,y:y+8}];
  p.polygon?.(blade,'#090909');
  p.path(blade,'#b3b3b3',1,true);
  if (hp>0) {
    const end=x+(w-10)*hp;
    p.rect(box(x+1,y+1,Math.max(0,end-x-1),6),'#cd372a');
    line(p,x+1,y+2,end,y+2,'#ffaca4',1.5);
    line(p,x+1,y+6,end,y+6,red,1.5);
    if (hp===1) p.polygon?.([{x:end,y:y+1},{x:end+8,y:y+4},{x:end,y:y+7}],'#cc362e');
  }
}

function title(p:Painting,run:CourtyardRun) {
  const b=run.battle, stage=b.stage;
  if (!sprite(p,602,452,50,49,box(1,3,50,49))) {
    p.rect(box(8,7,37,38),'#353535',19);
    label(p,'↻',27,18,19);
    label(p,'转镜',27,34,10);
  }
  if (run.pressed==='turn') p.rect(box(6,6,40,40),'#ffffff55',20);
  p.rect(box(51,8,20,25),red);
  label(p,String(stage.number),61,21,16,paper,'number',18);
  label(p,stage.name,79,19,23,paper,'kai',111,'left');
  sprite(p,536,520,70,39,box(190,0,64,36));
  const bosses=b.enemies.filter(e=>isBoss(e.kind));
  const sub=bosses.length ? bosses.map(e=>ENEMIES[e.kind].name+' '+e.hp).join(' · ') :
    stage.endless ? '余阵 · 第 '+stage.endless+' 层' : (stage.chapter ?? '初渡')+'　·　山 河 卷';
  label(p,sub,79,41,12,silver,'body',174,'left');
  label(p,clock(b.ms),347,16,20,paper,'number',85,'right');
  label(p,'目标 '+clock(b.targetMs),347,39,12,silver,'body',89,'right');
  line(p,11,51,349,51,'#ffffff66',.75);
  label(p,'气血  '+b.health+(b.shield?'　盾 +'+b.shield:''),38,61,13,paper,'body',190,'left');
  sword(p,b);
  label(p,'得分  '+points(run.total)+'  │  击破  '+b.kills+' / '+b.arrivals.length,38,88,13,paper,'body',211,'left');
  const chain=b.score.chain;
  if (chain) {
    label(p,String(chain),286,74,34,paper,'number',53);
    label(p,'连',335,64,18,paper,'kai');
    label(p,'× '+multiplier(chain),345,84,14,silver,'number',39,'right');
    const f=clamp(1-(b.ms-b.score.lastKill)/CHAIN_MS,0,1);
    line(p,265,96,346,96,'#555555',1);
    line(p,265,96,265+81*f,96,paper,1.3);
  }
}

function orb(p:Painting, b:Box, key:'execute'|'shock'|'pause', caption:string,
    ready:boolean, pressed:boolean, fraction=0) {
  const pause=key==='pause', cut=key==='execute';
  const x=b.x+b.w/2,y=b.y+b.h/2, r=pause?29.5:42, d=r*2;
  const ctx=p.pen;
  const ring=(radius:number,f:number,stroke:string,w:number)=>{
    if (!ctx) return p.path(trace(x,y,radius,f),stroke,w);
    ctx.strokeStyle=stroke;
    ctx.lineWidth=w;
    ctx.beginPath();
    ctx.arc(x,y,radius,-Math.PI/2,Math.PI*(2*f-.5));
    ctx.stroke();
  };
  if (ctx) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x,y,r,0,Math.PI*2);
    ctx.clip();
  }
  p.rect(box(x-r,y-r,d,d),'#101010',r);
  const art=sprite(p,key==='shock'?628:536,pause?452:360,d,d,box(x-r,y-r,d,d));
  if (!art && pause) {
    for (const dx of [-4,4]) line(p,x+dx,y-14,x+dx,y-4,paper,4);
  } else if (!art && cut) {
    p.path([{x:x-24,y:y-6},{x:x+3,y:y-13},{x:x+21,y:y-28},{x:x+12,y:y-15},
      {x:x-9,y:y-6},{x:x-24,y:y-6}],paper,2);
  } else if (!art) {
    for (const k of [10,17,25]) p.path(trace(x,y-14,k,1,k*.32),silver,1.3);
    line(p,x,y-26,x,y-14,paper,3);
  }
  if (art) p.rect(box(x-r*.62,y+(pause?0:1),r*1.24,r*.84),'#101010',9);
  if (!ready) p.rect(box(x-r,y-r,d,d),'#14141480',r);
  ctx?.restore();
  const color=ready?paper:'#b2b2b2';
  ring(r-2,1,color,1.5);
  ring(r-4.2,1,'#9f9f9f',.75);
  if (fraction>0) {
    ring(r-3,clamp(fraction,0,1),ready && cut?'#db4036':'#9c9c9c',3.8);
    ring(r-3,clamp(fraction,0,1),ready?'#ffe9e4':'#d4d4d4',1.5);
  }
  label(p,cut?'斩杀':pause?'暂歇':'震域',x,y+10,pause?13:16,color,'kai');
  if (caption) label(p,caption,x,y+24,10.5,color,'body',55);
  if (pressed) p.rect(box(x-r,y-r,d,d),'#00000057',r);
}

export function hud(p:Painting,run:CourtyardRun) {
  const b=run.battle;
  p.rect(box(0,0,360,99),'#181818fa');
  p.rect(box(0,527,360,113),'#1b1b1b');
  const ctx=p.pen;
  if (ctx) {
    for (const [from,to] of [[99,120],[527,509]]) {
      const g=ctx.createLinearGradient(0,from,0,to);
      g.addColorStop(0,'#191919fa');
      g.addColorStop(1,'#19191900');
      ctx.fillStyle=g;
      ctx.fillRect(0,from,360,to-from);
    }
  }
  title(p,run);
  const skills=[['闪身','roll'],['弦月','crescent'],['蓄斩','charge']] as const;
  skills.forEach(([name,move],i)=>{
    const x=7+116*i, rest=b.remaining(move), f=1-rest/b.cooldowns[move];
    if (!sprite(p,612+i*36,520,31,27,box(x,526,31,27))) {
      for (let k=0;k<3;k++) line(p,x+5+k*5,542,x+17+k*4,532,paper,1.3);
    }
    label(p,name,x+34,538,12,paper,'body',27,'left');
    label(p,rest?seconds(rest):'就绪',x+103,538,11,silver,'body',38,'right');
    line(p,x+33,550,x+102,550,'#5d5d5d',2);
    if (f>0) line(p,x+33,550,x+33+69*f,550,paper,2.4);
  });
  const target=b.executionTarget();
  const ttl=(target ?? b.enemies.find(e=>b.marked(e)))?.markUntil;
  const left=ttl ? ttl-b.ms : 0;
  const lock=b.actionLock;
  const ready=!!target && !lock, full=b.rage>=100 && !lock;
  const boxes=run.actionBoxes;
  orb(p,boxes.execute,'execute',left?seconds(left):'等待斩印',ready,run.pressed==='execute',left/MARK_MS);
  orb(p,shockBox,'shock',lock || (full?'怒满可放':'怒气 '+b.rage),full,run.pressed==='shock',b.rage/100);
  orb(p,boxes.pause,'pause','',true,run.pressed==='pause');
  if (full && !run.reducedEffects && run.ink!=='off') {
    const f=b.ms%1450/1450;
    shade(p,1-f,()=>p.path(trace(180,581,8+17*f,1,3+5*f),paper,1));
  }
  const recovering=b.stage.number===5 && b.enemies.some(e=>e.kind==='general' && e.recovering);
  const hint=run.notice || (!b.lessonDone && (recovering?'按住再松，趁收招打满蓄斩':
    b.stage.number!==1 && b.ms<6200?b.stage.hint:''));
  if (hint) {
    const w=Math.min(338,hint.length*13+32);
    p.rect(box(180-w/2,487,w,27),'#151515ed',5);
    label(p,hint,180,501,13,paper,'body',w-12);
  }
}
