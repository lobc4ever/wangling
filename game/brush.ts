import type { Painting } from './overlay.ts';
import type { CourtyardRun } from './controls.ts';
import type { ScreenPoint as XY } from './field.ts';
import type { TrailSample } from './wayfarer.ts';
import { clamp } from './field.ts';

const fade=(ink:string,t:number)=>ink+Math.round(255*clamp(t,0,1)).toString(16).padStart(2,'0');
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
  for(let i=0;i<10;i++) {
    const a=angle+Math.sin(i*8.17+seed)*1.27;
    const h=0.18+(i*0.371+seed*0.73)%0.82;
    const r=power*(0.3+t*0.95)*h;
    const d={x:Math.cos(a),y:Math.sin(a)}, end=off(q,d,r);
    const w=(1-age)*(i%4===1 ? 2.3:0.78+0.35*(i%3));
    if(i%3===0) p.polygon?.([off(q,d,r*0.23),off(end,{x:-d.y,y:d.x},w),off(end,{x:d.y,y:-d.x},w)],ink);
    else p.rect({x:end.x-w,y:end.y-w,w:w*2,h:w*2},ink,w);
  }
}

export function trailingInk(p:Painting,run:CourtyardRun,history:TrailSample[]) {
  const now=history[0];
  if(!now) return;
  const proj=([x,h,z]:number[])=>run.camera.project({x,z},h);
  const reduced=run.reducedEffects, ms=now.ms;
  // Advect two ragged hems from past neck transforms, limiting the spacing during rolls.
  const cloth:XY[]=[], hem:XY[]=[];
  let cursor=0, x=now.knot[0], y=now.knot[1], z=now.knot[2];
  for(let i=0;i<=14;i++) {
    const u=i/14, delay=u*270;
    while(cursor+1<history.length && ms-history[cursor+1].ms<=delay) cursor++;
    const sample=history[cursor], next=history[cursor+1]??sample;
    const f=clamp((delay-ms+sample.ms)/Math.max(1,sample.ms-next.ms),0,1);
    const heading=sample.yaw+Math.atan2(Math.sin(next.yaw-sample.yaw),Math.cos(next.yaw-sample.yaw))*f;
    const knot=(k:number)=>sample.knot[k]+(next.knot[k]-sample.knot[k])*f;
    const wave=ms*0.009-u*5.4;
    const drift=u*(1.08+0.48*Math.sin(wave)+sample.pressure*0.36);
    const dx=knot(0)-x-1.88*u*Math.sin(heading)+Math.cos(heading)*drift;
    const dz=knot(2)-z-1.88*u*Math.cos(heading)-Math.sin(heading)*drift;
    const dy=knot(1)-y+u*(0.3*Math.cos(wave)-0.28+sample.pressure*0.66);
    const w=i===0 ? 0 : 0.196/(Math.hypot(dx,dy,dz)||1);
    x+=dx*w; y+=dy*w; z+=dz*w;
    cloth.push(proj([x,y,z]));
    hem.push(proj([x+0.22*u*Math.cos(heading),y-0.24*u,z-0.23*u*Math.sin(heading)]));
  }
  brush(p,hem,2.7,'#391d1b','#d7341a');
  brush(p,cloth,4.45,'#b61e12','#ff6931',2);
  if(reduced) return;
  if(run.battle.walking || now.pressure) spatter(p,cloth[12],
    Math.atan2(cloth[13].y-cloth[10].y,cloth[13].x-cloth[10].x),0.32,4,13,'#882215cf');

  // Reproject the entire trail on every camera turn. Never record the screen position.
  const tip=proj(now.tip), grip=proj(now.grip);
  const trace:XY[]=[tip];
  for(let i=1;i<history.length;i++) {
    const prev=history[i-1], sample=history[i], u=(ms-sample.ms)/128;
    if(u>=1) break;
    const a=proj(prev.tip), b=proj(sample.tip);
    const energy=Math.max(prev.pressure,sample.pressure);
    if(energy>0 && Math.hypot(a.x-b.x,a.y-b.y)>0.25) {
      const inner=(s:TrailSample)=>mix(proj(s.grip),proj(s.tip),0.35+u*0.56);
      p.polygon?.([a,b,inner(sample),inner(prev)],fade('#0a2022',0.71*energy*(1-u)));
    }
    trace.push(b);
  }
  if(trace.length>2) {
    const smooth=[tip];
    for(let i=1;i<trace.length-1;i++) {
      smooth.push(mix(trace[i-1],trace[i],0.68),mix(trace[i],trace[i+1],0.32));
    }
    const flying=now.pressure>0 || run.battle.chargeAt!==null;
    if(!flying) smooth.length=Math.min(6,smooth.length);
    brush(p,smooth,flying?3.5:0.94,flying?'#102124e0':'#1021248a','#fff9cd');
  }
  if(now.pressure>0.2 || run.battle.chargeAt!==null) {
    const a=Math.atan2(tip.y-grip.y,tip.x-grip.x);
    spatter(p,tip,a,0.3,13,12);
    if(run.battle.chargeAt!==null) {
      const pull=clamp((ms-run.battle.chargeAt)/820,0,1);
      for(let i=0;i<5;i++){
        const phase=(ms/400+i*0.2)%1;
        const angle=a+phase*2.06+i*2.56;
        const dist=(1-phase)*pull*32;
        const dot={x:tip.x+dist*Math.cos(angle),y:tip.y+dist*Math.sin(angle)};
        const r=phase*pull*2.3;
        p.rect({x:dot.x-r,y:dot.y-r,w:2*r,h:2*r},i%2?'#15282a':'#fff1a7',r);
      }
    }
  }
}
