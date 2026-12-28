import { CARDS, ORDERS, linked, PAIRS } from './cards.ts';
import type { Card, Pick } from './cards.ts';
import { draftBoxes, draftConfirm } from './controls.ts';
import type { CourtyardRun } from './controls.ts';
import type { Painting } from './overlay.ts';
import type { Journey } from './journey.ts';
import { box, clock, cutPaper, ease, ink, label, line, mountains, paper, points,
  red, screen, seal, shade, silver, sprite, traveller } from './paper.ts';

const numerals=['〇','一','二','三','四','五','六','七','八','九','十'];
const star=(rank:number)=>numerals[rank]+'星';
function chapter(stage:CourtyardRun['battle']['stage']) {
  const n=stage.number;
  const index=n<=10 ? numerals[n] : n<20 ? '十'+numerals[n-10] : n===20 ? '二十' : String(n);
  return (stage.chapter ?? '初渡')+' · '+(stage.endless ? '第'+stage.endless+'层' : '第'+index+'关');
}

export function landing(p:Painting,j:Journey,action:string,ms:number) {
  const r=j.run, b=r.battle;
  const art=sprite(p,0,0,360,640,screen);
  if (!art) {
    mountains(p,425);
    traveller(p,108,309,1.74,3);
    p.polygon?.([{x:0,y:372},{x:144,y:374},{x:181,y:361},{x:157,y:386},{x:0,y:398}],ink);
    line(p,0,372,143,374,silver,1.6);
    line(p,143,374,181,361,silver,1.6);
    line(p,193,330,193,372,ink,2);
    p.rect(box(186,341,15,22),ink,4);
    p.rect(box(189,344,9,16),paper,3);
    label(p,'雁 津 关',179,75,64,ink,'kai');
    seal(p,'雁',311,70,.81);
    label(p,'山　河　卷',180,136,17,ink);
    p.rect(box(0,405,360,235),ink);
    cutPaper(p,box(50,444,260,50),paper,'#999999',2);
    [78,180,282].forEach((x,i)=>{
      cutPaper(p,box(x-25,519,50,31),'#292929','#9b9b98');
      label(p,['卷','关','玄'][i],x,535,23,paper,'kai');
      label(p,['见闻','总榜','设置'][i],x,566,15);
    });
  }
  if (ms) {
    const glow=(1+Math.sin(ms/990))/2;
    shade(p,.12+.38*glow,()=>{
      p.rect(box(190,344,11,17),'#fffefa',5);
      for (let k=0;k<5;k++) {
        const x=218+13*k+6*Math.sin(ms/412+k), y=376+(k%3)*5;
        line(p,x,y,x+27,y-2,paper,.7);
      }
    });
    for (let k=0;k<9;k++) {
      const t=(ms/3300+k*.41)%1;
      shade(p,.72*Math.sin(t*Math.PI),()=>p.rect(box(14+k*35+t*26,396-73*t,1.6,1.6),paper,1));
    }
    const x=73+Math.min(1,ms%5700/1050)*220;
    if (x<293) line(p,x,486,x+14,451,'#ffffff75',7);
  }
  const name=j.hasSave ? b.stage.name+' · '+points(r.total)+'分' : '初渡 · 松江古渡';
  label(p,name,180,425,13,paper,'body',128);
  label(p,action,180,469,29,'#111111','kai',133);
  if (j.hasSave) {
    cutPaper(p,box(139,582,82,44),ink,'#b4b4b1');
    label(p,'新　局',180,604,15);
  }
  const best=j.best;
  const status=j.storageError || j.message || (best ? '个人最佳  '+points(best.total)+' 分  ·  '+best.cleared+' 关' :
    '点地连斩　·　双点闪身　·　划动弦月　·　长按蓄斩');
  const y=j.hasSave?505:623;
  p.rect(box(24,y-9,312,18),'#111111a0',6);
  label(p,status,180,y,11.5,j.storageError?'#ff9788':silver,'body',302);
}

// Use the returning blade, guard and palm poses by technique, never by slot.
const pose:Record<Pick['id'],number> = {
  return:0, fracture:0, shadow:0, sigil:0, wide:0, armor:1, perfect:1, shield:1,
  echo:2, drum:2, lantern:2,
};
const effects: Record<Card,[string,string]> = {
  return:['弦月折返伤害','%'],fracture:['满蓄裂波伤害','%'],shadow:['闪身墨影伤害','点'],
  echo:['震域再震伤害','%'],sigil:['第三刀挂痕增伤','%'],drum:['单招三杀回怒','点'],
  lantern:['点斩牵引范围','倍'],armor:['完美闪身获盾','点'],
};
export function describePick(pick:Pick) {
  const row=pose[pick.id];
  if (pick.kind==='order') {
    return {row,name:ORDERS[pick.id].name,rank:'军令 · 一关',detail:ORDERS[pick.id].detail};
  }
  const card=CARDS[pick.id], n=pick.rank;
  const [stat,unit]=effects[pick.id];
  const value=(i:number)=>card.values[i-1]+unit;
  return {row,name:card.name,rank:n===1?'初得 · 一星':star(n-1)+' → '+star(n),
    detail:stat+'  '+(n===1?'':value(n-1)+' → ')+value(n)};
}

// Capture only immutable display data. Claiming an offer updates the save
// immediately, even while the old card is still being stamped on screen.
export function draftState(r:CourtyardRun) {
  const b=r.battle;
  const cards=r.offer!.map((pick,i)=>({...describePick(pick),pair:r.previewLink(i)?.name}));
  // Reserve the three approved poses first. Fill any extra technique slots
  // from the remaining poses so one hand never repeats an illustration.
  const available=new Set([0,1,2]);
  const indices=cards.map((_,i)=>i);
  const priority=(i:number)=>Number(!['return','armor','echo'].includes(r.offer![i].id));
  for (const i of indices.sort((a,b)=>priority(a)-priority(b))) {
    const card=cards[i];
    if (!available.has(card.row)) card.row=available.values().next().value!;
    available.delete(card.row);
  }
  const held=(Object.keys(r.ranks) as Card[]).filter(id=>r.ranks[id])
    .map(id=>CARDS[id].name+' '+r.ranks[id]+'★');
  const links=PAIRS.filter(pair=>linked(r.ranks,pair)).map(pair=>pair.name);
  const inventory=[...held,...links];
  return {
    title:chapter(b.stage)+'已清',
    stats:'气血 '+b.health+'　│　怒气 '+b.rage+'　│　总分 '+points(r.total),
    selected:r.selected, inventory,
    promo:b.stage.number===20?'四册已合 · 择艺后进入余阵':'',
    cards,
  };
}
export interface Motion {
  age:number;
  changed:number;
  stamp?:number;
  all?:boolean;
}
const steady={age:1000,changed:1000};
export function drawDraft(p:Painting,state:ReturnType<typeof draftState>,motion:Motion=steady,
    video:'ready'|'waiting'|'off'|'none'='none') {
  p.rect(screen,ink);
  if (!sprite(p,0,640,360,155,box(0,0,360,155))) {
    mountains(p,119);
    p.rect(box(95,39,173,65),'#f8f6f0de',20);
    label(p,'择 艺',180,71,56,ink,'kai');
    seal(p,'艺',262,62,.8);
    p.rect(box(67,8,226,28),ink,14);
  }
  label(p,state.title,180,24,14,paper,'body',142);
  label(p,state.stats,180,141,13,paper,'body',243);
  state.cards.forEach((card,i)=>{
    const b=draftBoxes[i], selected=i===state.selected, y=b.y+b.h/2;
    const t=selected ? ease(motion.changed/120) : 0;
    const base=Math.round(30+215*t);
    const front=t>.5?ink:paper, sub=t>.5?'#393939':silver;
    const edge=selected?'#d3382e':'#b7b7b4';
    cutPaper(p,b,'rgb('+base+','+base+','+base+')',edge);
    const ctx=p.pen;
    if (ctx) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(19,b.y+1);
      ctx.lineTo(170,b.y+1);
      ctx.lineTo(154,b.y+b.h-1);
      ctx.lineTo(19,b.y+b.h-1);
      ctx.lineTo(7,b.y+b.h-13);
      ctx.lineTo(7,b.y+13);
      ctx.closePath();
      ctx.clip();
    }
    const w=164;
    if (!sprite(p,360,360+110*card.row,165,110,box(3,b.y,w,b.h))) {
      p.rect(box(7,b.y+1,146,b.h-2),silver);
      traveller(p,79,y,.99,card.row);
    }
    if (ctx) {
      const fade=ctx.createLinearGradient(123,0,157,0);
      fade.addColorStop(0,'rgba('+base+','+base+','+base+',0)');
      fade.addColorStop(1,'rgb('+base+','+base+','+base+')');
      ctx.fillStyle=fade;
      ctx.fillRect(123,b.y,50,b.h);
      ctx.restore();
    }
    cutPaper(p,b,'#00000000',edge,selected?2.4:1.1);
    cutPaper(p,box(9,b.y+3,b.w-6,b.h-6),'#00000000',edge,.65);
    const mid=y-(card.pair?10:0);
    label(p,card.name,161,mid-17,29,front,'kai',78,'left');
    label(p,card.rank,338,mid-16,13,sub,'body',96,'right');
    line(p,161,mid+4,341,mid+4,'#88888899',.8);
    label(p,card.detail,162,mid+21,14,front,'body',179,'left');
    if (card.pair) {
      seal(p,'合',171,mid+43,.63);
      label(p,'可解锁 · '+card.pair,186,mid+43,15,t>.5?red:paper,'kai',154,'left');
    }
    if (selected) {
      p.polygon?.([{x:343,y:y+9},{x:351,y:y-8},{x:359,y:y-15},{x:355,y:y-2}],red);
      line(p,342,y+10,358,y-11,paper,1.4);
    }
    if (motion.stamp!==undefined && (selected || motion.all)) {
      const f=ease(motion.stamp/160);
      shade(p,f,()=>seal(p,'已习',33,b.y+27,1.53-.61*f));
    }
  });
  const held=state.inventory;
  if (state.promo || !held.length) {
    label(p,state.promo || '轻点一项，查看本次所学',180,513,12,silver);
  } else {
    const rows=held.length>6 ? [held.slice(0,6),held.slice(6)] : [held];
    rows.forEach((row,i)=>label(p,(i===0?'已持有　':'')+row.join(' · '),180,
      rows.length===1?513:505+14*i,rows.length===1?12:11,silver,'body',338));
  }
  const art=video!=='none' && sprite(p,360,240,360,118,box(0,522,360,118));
  if (!art) {
    cutPaper(p,draftConfirm,paper,silver);
    label(p,'免费选这项',94,560,18,ink);
    if (video!=='none') {
      cutPaper(p,box(189,535,165,49),ink,silver);
      label(p,'看视频全拿',271,560,16);
      label(p,'←  保存离开',180,610,14);
    }
  }
  if (state.selected<0) {
    p.rect(draftConfirm,'#151515d9',9);
    label(p,'轻点选牌',94,560,16,silver);
  }
  if (video==='waiting' || video==='off') {
    p.rect(box(189,535,165,49),'#151515f5',8);
    label(p,video==='waiting'?'等待确认…':'视频暂不可用',271,560,14,'#c1c1bf');
  }
}

export function resultState(j:Journey) {
  const r=j.run, b=r.battle, s=r.summary!, best=j.previousBest;
  const diff=best ? s.total-best.total : 0;
  const delta=best ? s.cleared-best.cleared : 0;
  const high=!best || diff>0 || (!diff && delta>0);
  const note=[b.fallenTo?'倒地于'+b.fallenTo:'', j.links.length?'已触发'+j.links.join('、'):''].filter(Boolean);
  return {s,high, title:chapter(b.stage),note:note.join('　·　'),
    caption:!best?'首次记录':!diff&&!delta?'追平个人最佳':high?'超越个人最佳':'距个人最佳还差',
    change:!best||!diff&&!delta?'':(high?'+':'')+points(Math.abs(diff || delta))+(diff?' 分':' 关')};
}
export function drawRecord(p:Painting,state:ReturnType<typeof resultState>,age:number) {
  const {s,high,title,caption,change,note}=state;
  p.rect(screen,ink);
  if (!sprite(p,360,0,360,240,box(0,0,360,240))) {
    mountains(p,233);
    traveller(p,90,171,1,3);
    label(p,'战 绩',180,64,58,ink,'kai');
    seal(p,'雁',277,57,.8);
  }
  sprite(p,360,692,360,108,box(0,532,360,108));
  line(p,18,255,93,255,'#999999',.7);
  line(p,267,255,342,255,'#999999',.7);
  label(p,title,180,256,16,paper,'body',158);
  label(p,'总',38,296,15);
  label(p,'分',38,314,15);
  label(p,points(s.total),180,307,68,'#ffffff','number',254);
  if (high) {
    const f=ease((age-240)/160);
    shade(p,f,()=>seal(p,'新高',321,304,1.55-.55*f));
  }
  label(p,caption,change?126:180,359,15,paper,'body',140);
  if (change) label(p,change,249,359,24,high?'#ff8677':paper,'number',110);
  for (const y of [384,452]) line(p,14,y,346,y,'#cecece80',.8);
  const values=[s.parts.kills,s.parts.combo,s.parts.skill,s.parts.clear];
  ['击破','连击','技巧','清关'].forEach((name,i)=>{
    const x=55.5+83*i;
    if (i) line(p,x-41.5,395,x-41.5,442,'#cecece80',.8);
    shade(p,ease((age-55*i)/220),()=>{
      label(p,name,x,401,13,silver);
      label(p,points(values[i]),x,430,25,'#ffffff','number',76);
    });
  });
  const stats=[['已清',s.cleared+' 关'],['最高',s.bestChain+' 连'],['用时',clock(s.ms)]];
  stats.forEach(([name,value],i)=>{
    const x=51+104*i;
    label(p,name,x,475,13,silver);
    label(p,value,x+46,475,19,paper,'number',60);
  });
  label(p,note,180,501,13,silver,'body',325);
  cutPaper(p,box(80,529,200,50),paper,'#858585',2);
  cutPaper(p,box(84,533,192,42),'#00000000','#939393',.8);
  label(p,'再　战',180,555,24,ink,'kai');
  for (const d of [-1,1]) {
    const x=180+d*65;
    p.path([{x:x+d*21,y:550},{x,y:554},{x:x-d*15,y:570},{x:x+d*7,y:560},
      {x:x+d*19,y:542},{x:x-d*5,y:549}],red,1.3);
    line(p,x-d*12,561,x+d*18,545,red,.7);
  }
  ['总榜','分享战绩','返回大厅'].forEach((name,i)=>label(p,name,79+101*i,604,15));
  for (const x of [129,231]) line(p,x,597,x,612,'#ababab',.8);
}
