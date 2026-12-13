import type { Painting } from './overlay.ts';
import type { CourtyardRun } from './controls.ts';
import type { ScreenPoint as XY } from './field.ts';
import type { TrailSample } from './wayfarer.ts';
import { figureScale, presentation } from './wayfarer.ts';
import { soak, wetStroke, tint } from './wash.ts';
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
  const view=presentation(run.battle.player,run.camera.yaw);
  const attached=(v:V)=>proj(view.map(v));
  const sampleAt=(s:TrailSample,v:V)=>proj(presentation(s.origin,run.camera.yaw).map(v));
  const reduced=run.reducedEffects, ms=now.ms;
  // The scarf uses a camera-facing width on each projected 3D chain. Keep the
  // tips intact in reduced mode. Paint movement underneath the red cloth.
  const black='#101622ca', white='#f4f5f0b0', red='#cc1717';
  if(!reduced) {
    const {roll,pivot,yaw,pace,origin}=now;
    const rolling=roll<240;
    const point=(back:number,side:number,h:number)=>attached([
      origin.x-Math.sin(yaw)*back+Math.cos(yaw)*side,h,
      origin.z-Math.cos(yaw)*back-Math.sin(yaw)*side]);
    // Let the light edge of the figure wick into the ground. The dark
    // centre stays on the depth-tested mesh; wisps follow the previous back.
    const old=history.find(h=>ms-h.ms>=104)??history[history.length-1];
    const waist=attached(now.waist), shoulder=attached(now.back);
    const tail=mix(point(.89,.08,.23),sampleAt(old,old.back),.5*pace);
    const brim=attached(now.brim);
    soak(p,brim,14,.61,1.8,1.12,.62);
    soak(p,waist,12,.53,4,1.1,.9);
    wetStroke(p,[brim,shoulder,waist,tail,point(1.25,.19,.14)],8.5,.28,3,.67);
    if(pace>.15) {
      const wisp=[shoulder,mix(waist,tail,.37),tail,point(1.32,-.16,.4),point(1.91,.16,.15)];
      wetStroke(p,wisp,6.8,.38,1.66,.87*pace);
    }
    const stroke=(n:number,curve:(u:number)=>XY,width:number,seed=0)=>{
      const pts=Array.from({length:n+1},(_,i)=>curve(i/n));
      width*=figureScale;
      if(width>=1.6) wetStroke(p,pts,width*1.45,.22,seed,.87);
      else brush(p,pts,width,black,white,seed);
      if(width<2.5) return;
      // Short broken hairlines sit outside the belly; stagger both ends.
      for(const s of [-1,1]){
        const hairs=pts.slice(s<0?1:3,s<0?-2:-1).map((q,j)=>{
          const i=j+(s<0?1:3), u=i/n;
          return off(q,norm(pts[i-1],pts[i+1]),s*width*(.97+.23*Math.sin(seed+3*u))*
            Math.sin(Math.PI*u)**.72);
        });
        brush(p,hairs,.47,black,black,seed+s);
      }
    };
    const curve=(a:XY,b:XY,c:XY,d:XY)=>(u:number)=>{
      const ab=mix(a,b,u),bc=mix(b,c,u),cd=mix(c,d,u);
      return mix(mix(ab,bc,u),mix(bc,cd,u),u);
    };
    // Let go of the coat stroke on shoulder contact. Its old end is a world
    // position, so stopping or changing direction bends it instead of moving it.
    if(pace>.06 && pivot>180) {
      const life=rolling?165:260;
      let oldest=now;
      for(const h of history) if(ms-h.ms<=life) oldest=h;
      const swing=Math.sin(ms*.016)*.27;
      const back=mix(point(2.43,.34,.39+swing),sampleAt(oldest,oldest.waist),.37);
      const draw=rolling?Math.max(0,1-roll/108,(roll-210)/43):Math.min(1,(roll-210)/43);
      if(draw>0){
        stroke(18,curve(attached(now.waist),point(.9,.16,.22),point(1.38,-.27,.91+swing),back),4.9*pace*draw,3);
        stroke(15,curve(attached(now.sleeve),point(.86,.18,.71),point(1.25,-.14,1.19),point(1.96,.29,.85+swing)),2.1*pace*draw,5);
        stroke(14,curve(attached(now.waist),point(.78,.24,.14),point(1.47,0,.17),point(2.22,.1,.56)),1.43*pace*draw);
      }
      // Small tapered flecks tear off the rear boot at steady time intervals.
      for(let t=0;t<6;t++) {
        const mark=Math.floor(ms/45)*45-t*45;
        const s=history.find(h=>h.ms<=mark);
        if(!s || s.pace<.2 || s.roll<200) continue;
        const q=sampleAt(s,s.soles.reduce((a,b)=>
          (a[0]-b[0])*Math.sin(s.yaw)+(a[2]-b[2])*Math.cos(s.yaw)<0?a:b));
        const life=(ms-mark)/285;
        const r=(1-life)*1.05;
        const x=q.x+Math.sin(mark*.198)*3, y=q.y+Math.cos(mark*.228)*1.7;
        const angle=run.camera.yaw+Math.PI/2-s.yaw;
        const dir={x:Math.cos(angle),y:Math.sin(angle)}, n={x:-dir.y,y:dir.x};
        const tip=off({x,y},dir,-life*14);
        p.polygon?.([off(tip,dir,-4*r),off(tip,n,r),off(tip,dir,1.4*r),off(tip,n,-r)],black);
      }
    }
    if(rolling) {
      const t=roll/240;
      // Wrap the stroke from the shoulder under the back, then leave a gap
      // between the ground and the raised hems as the boots come through.
      stroke(22,curve(point(1.83,-.3,1.47),point(2.18,-.27,.02),
        point(.96,.12,-.22),point(-.62,.08,.15)),3.7*Math.sin(t*Math.PI)**1.6,6);
      stroke(14,curve(point(1.81,-.1,.34),point(1.48,.02,.14),
        point(.8,-.04,.04),point(.52,.05,.08)),1.51*Math.sin(t*Math.PI));
    } else if(pivot<355) {
      const t=pivot/355, power=Math.sin(Math.PI*t);
      for(const j of [0,1]){
        const sweep=(u:number)=>{
          const a=(j+t*.83+u*.79)*Math.PI;
          const r=1.27+u*.54;
          return point(r*Math.cos(a),r*Math.sin(a),.32+.38*u);
        };
        stroke(24,sweep,power*(j?5.1:3.9),j*7);
        const e=sweep(.99), d=sweep(.9);
        if(power>.46) spatter(p,e,Math.atan2(e.y-d.y,e.x-d.x),.64,j+3,11*power,black);
      }
    }
    for(const s of history) {
      if(!s.contact || ms-s.ms>=210) continue;
      const foot=sampleAt(s,s.contact), back=sampleAt(s,[s.contact[0]-Math.sin(s.yaw),0,s.contact[2]-Math.cos(s.yaw)]);
      const t=(ms-s.ms)/210;
      soak(p,foot,9,t,1,1.18,.43);
      spatter(p,foot,Math.atan2(back.y-foot.y,back.x-foot.x),.16+.84*t,9,18,black);
      stroke(8,u=>mix(foot,back,u),2.8*(1-t));
    }
  }
  for(const [side,chain] of now.tails.entries()) {
    const line=chain.map(attached);
    const width=(side?2.12:3.38)*figureScale;
    if(!reduced) brush(p,line,width*1.55,'#ad161437','#b3372622',side);
    brush(p,line,width,red,reduced?red:'#ed332c',side*3);
    if(!reduced) {
      const end=line.slice(-8).map((v,i)=>off(v,norm(line[i+6],line[i+7]),(7-i)*width*.16));
      brush(p,end,.39,red,red);
    }
  }
  if(reduced) return;

  // Reproject the entire trail on every camera turn. Never record the screen position.
  const tip=attached(now.tip), grip=attached(now.grip);
  const trace:XY[]=[tip];
  for(let i=1;i<history.length;i++) {
    const prev=history[i-1], sample=history[i], u=(ms-sample.ms)/128;
    if(u>=1) break;
    const a=sampleAt(prev,prev.tip), b=sampleAt(sample,sample.tip);
    const energy=Math.max(prev.pressure,sample.pressure);
    if(energy>0 && Math.hypot(a.x-b.x,a.y-b.y)>0.25) {
      const inner=(s:TrailSample)=>mix(sampleAt(s,s.grip),sampleAt(s,s.tip),0.35+u*0.56);
      p.polygon?.([a,b,inner(sample),inner(prev)],tint('#19212a',.47*energy*(1-u)));
    }
    trace.push(b);
  }
  if(trace.length>2) {
    const smooth=[tip];
    for(let i=1;i<trace.length-1;i++) {
      smooth.push(mix(trace[i-1],trace[i],0.68),mix(trace[i],trace[i+1],0.32));
    }
    const flying=now.pressure>0 || run.battle.chargeAt!==null;
    if(flying) wetStroke(p,smooth,3.85,.12,4);
  }
  if(now.pressure>0.2 || run.battle.chargeAt!==null) {
    const a=Math.atan2(tip.y-grip.y,tip.x-grip.x);
    spatter(p,tip,a,0.3,13,12,black);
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
