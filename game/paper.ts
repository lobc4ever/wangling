import type { Painting } from './overlay.ts';
import type { Box } from './controls.ts';
import { clamp } from './field.ts';
import { inkSource } from './ink-source.ts';

export const paper = '#f7f6f3', ink = '#161616', silver = '#d8d8d6', red = '#ad231c';
export const box = (x:number,y:number,w:number,h:number) => ({x,y,w,h});
export const screen = box(0,0,360,640);
export const points = (value:number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export const clock = (ms:number) => String(Math.floor(ms/60000)).padStart(2,'0') + ':' +
  String(Math.floor(ms/1000)%60).padStart(2,'0');
export const ease = (t:number) => 1 - (1-clamp(t,0,1)) ** 3;
const fonts = {
  kai: '"Kaiti SC",KaiTi,STKaiti,serif',
  body: '"Songti SC",SimSun,serif',
  number: 'Cambria,Georgia,"Times New Roman",serif',
};
export function label(p:Painting, text:string, x:number, y:number, size:number, color=paper,
    face:keyof typeof fonts='body', max=350, align:'left'|'right'|'center'='center') {
  const ctx=p.pen;
  if (!ctx) return p.text(text,x,y,size,color,align);
  ctx.fillStyle=color;
  ctx.font='bold '+size+'px '+fonts[face];
  ctx.textAlign=align;
  ctx.textBaseline='middle';
  const width=ctx.measureText(text).width;
  if (width>max) ctx.font='bold '+Math.max(8,Math.floor(size*max/width))+'px '+fonts[face];
  ctx.fillText(text,x,y,max);
}

export function shade(p:Painting, opacity:number, draw:()=>void) {
  const c=p.pen;
  if (!c || opacity>=1) { draw(); return; }
  const old=c.globalAlpha;
  c.globalAlpha=old*clamp(opacity,0,1);
  draw();
  c.globalAlpha=old;
}

// Decode once. An unavailable illustration must never disable a control.
let image: HTMLImageElement | undefined, loaded=false;
export function prepareSheet() {
  if (!inkSource || image || typeof document==='undefined') return;
  try {
    image=document.createElement('img');
    image.onload=()=>{ loaded=!!image && image.width===900 && image.height===1000; };
    image.onerror=()=>{ loaded=false; };
    image.src=inkSource;
  } catch { loaded=false; }
}
export function sprite(p:Painting, sx:number,sy:number,sw:number,sh:number, dest:Box) {
  if (!p.pen || !loaded || !image) return false;
  try {
    p.pen.drawImage(image,sx*1.25,sy*1.25,sw*1.25,sh*1.25,dest.x,dest.y,dest.w,dest.h);
    return true;
  } catch {
    loaded=false;
    return false;
  }
}
export function line(p:Painting,x:number,y:number,x2:number,y2:number,color=silver,width=1) {
  p.path([{x,y},{x:x2,y:y2}],color,width);
}
export function cutPaper(p:Painting,b:Box,fill:string,edge:string,weight=1) {
  const {x,y,w,h}=b, d=Math.min(12,h/4);
  const path=[{x:x+d,y},{x:x+w-d,y},{x:x+w,y:y+d},{x:x+w,y:y+h-d},
    {x:x+w-d,y:y+h},{x:x+d,y:y+h},{x,y:y+h-d},{x,y:y+d}];
  if (p.polygon) p.polygon(path,fill); else p.rect(b,fill,6);
  p.path(path,edge,weight,true);
}
export function seal(p:Painting, word:string,x:number,y:number,scale=1) {
  const ctx=p.pen;
  if (ctx) {
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(-.085);
    ctx.scale(scale,scale);
    x=y=0;
  }
  const h=word.length===1?26:46;
  p.rect(box(x-14,y-h/2,28,h),red,2);
  p.rect(box(x-12,y-h/2+2,24,h-4),paper,1);
  p.rect(box(x-11,y-h/2+3,22,h-6),red,1);
  Array.from(word).forEach((c,i)=>label(p,c,x,y+(i-(word.length-1)/2)*17,16,paper,'kai'));
  ctx?.restore();
}

// No art download in the public edition. Layer silhouettes on the same paper
// bounds as the production sheet, including an ink figure and two scarf tails.
export function traveller(p:Painting,x:number,y:number,s:number,pose:number) {
  const stroke=(ax:number,ay:number,bx:number,by:number,w:number,c=ink)=>
    line(p,x+s*ax,y+s*ay,x+s*bx,y+s*by,c,w*s);
  const polygon=(coords:number[][],color:string)=>p.polygon?.(coords.map(([a,b])=>({x:x+a*s,y:y+b*s})),color);
  for (const side of [-1,1]) {
    stroke(0,14,side*(pose===1?11:16),31,11);
    stroke(side*(pose===1?11:16),31,side*21,43,7);
    stroke(side*21,43,side*26,43,5);
  }
  polygon([[-18,-6],[14,-7],[9,6],[24,26],[-12,20],[-29,26],[-14,7]],ink);
  stroke(-10,0,7,12,2,paper);
  if (pose===0) {
    stroke(8,1,33,-3,8); stroke(30,-3,60,-24,3);
    polygon([[32,-4],[60,-24],[55,-16],[33,0]],ink);
  } else if (pose===1) {
    stroke(-18,-3,17,9,9); stroke(18,-3,-17,9,9); stroke(16,-4,-17,8,1.5,paper);
  } else if (pose===3) {
    stroke(12,-1,19,17,9); stroke(18,10,32,36,3);
  } else {
    stroke(7,2,33,37,10); stroke(31,38,44,41,4);
    for (const k of [1,1.36]) p.path(Array.from({length:40},(_,i)=>({
      x:x+s*(13+k*40*Math.cos(i/6)),y:y+s*(40+k*6*Math.sin(i/6))})),ink,1.4*s);
  }
  p.rect(box(x-14*s,y-30*s,28*s,27*s),ink,10*s);
  const d=pose===3?1:-1;
  polygon([[-13,-8],[9,-12],[d*37,-3],[d*66,-13],[d*42,2],[d*21,0],[d*50,15],[d*24,10],[-9,-3]],red);
  polygon([[-40,-22],[-9,-41],[6,-42],[43,-23],[18,-19],[-12,-20]],ink);
  polygon([[-34,-24],[-9,-38],[6,-39],[35,-24],[-8,-27]],paper);
  for (let i=-3;i<=3;i++) stroke(i*2,-38,i*10,-25,1,'#535353');
}
export function mountains(p:Painting,height:number) {
  p.rect(box(0,0,360,height),paper);
  p.rect(box(214,16,86,86),'#dfdfdd',43);
  for (let i=0;i<4;i++) {
    const peaks=Array.from({length:121},(_,k)=>({
      x:k*3, y:height*(.56+.1*i-.32*Math.abs(k/60-1)+.044*Math.sin(k*.22+i)+.011*Math.cos(k*.73+i)+.004*Math.sin(k*4.21))
    }));
    p.polygon?.([...peaks,{x:360,y:height},{x:0,y:height}],['#cdcdcb','#adadab','#717171','#292929'][i]);
    p.path(peaks,'#4b4b4b70',2);
  }
  for (let i=0;i<14;i++) {
    const x=(i*191)%317,y=height-30+i*2;
    line(p,x,y,x+30,y,'#ffffff66',.8);
  }
  for (let i=0;i<5;i++) {
    const x=242+i*15,y=height*.49-i*5;
    p.path([{x:x-6,y:y-3},{x,y},{x:x+6,y:y-5}],ink,1.5);
  }
}
