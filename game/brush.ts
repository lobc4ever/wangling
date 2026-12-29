import type { Painting } from './overlay.ts';
import type { CourtyardRun } from './controls.ts';
import type { ScreenPoint as XY } from './field.ts';
import type { TrailSample } from './wayfarer.ts';
import { figureScale, presentation } from './wayfarer.ts';
import { wetStroke, flowing } from './wash.ts';
import { clamp } from './field.ts';
import type { V } from '../enemy-atlas/assets/Atlas/Ink.ts';

const mix=(a:XY,b:XY,t:number)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
const norm=(a:XY,b:XY)=>{
  const x=b.y-a.y, y=a.x-b.x, n=Math.hypot(x,y)||1;
  return {x:x/n,y:y/n};
};
const off=(a:XY,n:XY,d:number)=>({x:a.x+n.x*d,y:a.y+n.y*d});

// A split nib leaves narrow channels of paper. Each strip is short enough to fold
// back on itself without triangulating an entire self-intersecting loop.
export function brush(p:Painting,line:XY[],width:number,ink:string,light:string,seed=0) {
  if (!p.polygon || line.length<2 || width<0.18) return;
  const n=line.length-1;
  const profile=line.map((q,i)=>{
    const u=i/n;
    const side=norm(line[Math.max(0,i-1)],line[Math.min(n,i+1)]);
    const belly=(0.03+Math.sin(Math.PI*u)**0.65)*(1.18-0.55*u);
    const r=width*belly*(0.86+0.14*Math.sin(seed+13.7*i));
    return (k:number)=>off(q,side,k*r);
  });
  function band(a:number,b:number,start:number,end:number,fill:string) {
    for(let i=start;i<end;i+=5) {
      const slice=profile.slice(i,Math.min(end,i+5)+1);
      p.polygon!([...slice.map(f=>f(a)),...slice.reverse().map(f=>f(b))],fill);
    }
  }
  band(-0.83,0.61,0,n,ink);
  band(0.73,1.02,0,Math.ceil(n*0.82),ink);
  band(-0.51,-0.29,Math.floor(n*0.23),n,light);
  if(width>4) band(-1.18,-1.04,Math.floor(n*0.11),Math.ceil(n*0.73),ink);
}

// The random-looking spacing is fixed for the lifetime of an impact.
export function spatter(p:Painting,q:XY,angle:number,age:number,seed:number,power:number,ink='#101f21') {
  if(age>=1) return;
  const t=1-(1-age)**3;
  for(let i=0;i<6;i++) {
    const a=angle+Math.sin(i*8.17+seed)*1.27;
    const h=0.18+(i*0.371+seed*0.73)%0.82;
    const r=power*(0.3+t*0.95)*h;
    const d={x:Math.cos(a),y:Math.sin(a)}, end=off(q,d,r);
    const w=(1-age)*(i%4===1 ? 2.3:0.78+0.35*(i%3));
    if(i%3===0) {
      const tangent={x:-d.y,y:d.x};
      p.polygon?.(Array.from({length:16},(_,j)=>{
        const a=j*Math.PI/8;
        return off(off(end,d,w*Math.cos(a)-r*.27*(1-Math.cos(a))),tangent,w*Math.sin(a));
      }),ink);
    }
    else p.rect({x:end.x-w,y:end.y-w,w:w*2,h:w*2},ink,w);
  }
}

export function trailingInk(p:Painting,run:CourtyardRun,history:TrailSample[]) {
  const now=history[0];
  if(!now) return;
  const proj=([x,h,z]:number[])=>run.camera.project({x,z},h);
  const view=presentation(run.battle.player,run.camera.yaw,run.camera.usesBattleLens);
  const attached=(v:V)=>proj(view.map(v));
  const sampleAt=(s:TrailSample,v:V)=>proj(presentation(s.origin,run.camera.yaw,run.camera.usesBattleLens).map(v));
  const reduced=run.reducedEffects||run.ink==='off', ms=now.ms;
  // The scarf uses a camera-facing width on each projected 3D chain. Keep the
  // tips intact in reduced mode. Paint movement underneath the red cloth.
  const black='#101622ca', white='#f4f5f0b0', red='#cc1717';
  for(const [side,chain] of now.tails.entries()) {
    const line=flowing(chain.map(attached));
    const width=(side?1.24:1.91)*figureScale;
    if(!reduced) brush(p,line,width*1.55,'#ad161437','#b3372622',side);
    brush(p,line,width,red,reduced?red:'#ed332c',side*3);
    if(!reduced) {
      const end=line.slice(-8).map((v,i)=>off(v,norm(line[line.length-9+i],line[line.length-8+i]),(7-i)*width*.16));
      brush(p,end,.39,red,red);
    }
  }
  if(reduced) return;

  // Reproject the entire trail on every camera turn. Never record the screen position.
  const tip=attached(now.tip), grip=attached(now.grip);
  const trace:XY[]=[tip];
  for(let i=1;i<history.length;i++) {
    const sample=history[i];
    if(ms-sample.ms>=128) break;
    trace.push(sampleAt(sample,sample.tip));
  }
  if(trace.length>2) {
    const smooth=flowing(trace.map((v,i)=>i===0||i===trace.length-1?v:
      mix(v,mix(trace[i-1],trace[i+1],.5),.63)));
    const flying=now.pressure>0 || run.battle.chargeAt!==null;
    if(flying) wetStroke(p,smooth,2.51,.22,4,.85);
  }
  if(now.pressure>0.2 || run.battle.chargeAt!==null) {
    const a=Math.atan2(tip.y-grip.y,tip.x-grip.x);
    if(now.pressure>.25 && now.pressure<.62) spatter(p,tip,a,1-now.pressure,13,9,black);
    if(run.battle.chargeAt!==null) {
      const pull=clamp((ms-run.battle.chargeAt)/820,0,1);
      for(let i=0;i<5;i++){
        const phase=(ms/400+i*0.2)%1;
        const angle=a+phase*2.06+i*2.56;
        const dist=(1-phase)*pull*32;
        const dot={x:tip.x+dist*Math.cos(angle),y:tip.y+dist*Math.sin(angle)};
        const r=phase*pull*2.3;
        p.rect({x:dot.x-r,y:dot.y-r,w:2*r,h:2*r},i%2?black:white,r);
      }
    }
  }
}
