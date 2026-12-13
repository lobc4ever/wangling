import type { Painting } from './overlay.ts';
import type { CourtyardRun } from './controls.ts';
import type { ScreenPoint as XY } from './field.ts';
import type { TrailSample } from './wayfarer.ts';
import { figureScale, presentation } from './wayfarer.ts';
import { soak, wetStroke, flowing } from './wash.ts';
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
    wetStroke(p,[brim,shoulder,waist,tail,point(1.25,.19,.14)],5.6,.32,3,.56);
    const glide=Math.max(...now.limbs.map(l=>l.mist));
    if(glide>.02) soak(p,proj([origin.x,0,origin.z]),13,.36,2.2,.43*glide,.17);
    if(pace>.15) {
      const wisp=[shoulder,mix(waist,tail,.37),tail,point(1.32,-.16,.4),point(1.91,.16,.15)];
      wetStroke(p,wisp,4.6,.38,1.66,.62*pace*(1-.58*glide));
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
    // Connect shoulder, elbow and wrist (hip, knee and ankle) with one
    // tapered wash. Only the trailing edge borrows the last free-limb pose.
    const past=history.find(h=>ms-h.ms>=57)??old;
    for(const [index,limb] of now.limbs.entries()) {
      for(const part of ['arm','leg'] as const) {
        const [a,b,c]=limb[part].map(attached);
        const core=part==='leg'?1-.94*limb.mist:1;
        const end=sampleAt(past,past.limbs[index][part][2]);
        const travel=Math.min(1,Math.hypot(end.x-c.x,end.y-c.y)/9);
        const fluid=part==='arm'?.74:limb.free;
        const pull=travel*fluid;
        const bend=mix(mix(a,c,.5),b,1.35);
        const edge=mix(c,end,pull*.43);
        const path=curve(a,bend,mix(bend,c,.55),edge);
        const pts=Array.from({length:17},(_,i)=>path(i/16));
        wetStroke(p,pts,2.65+1.21*pull,.07+.11*pull,index*3,core*(.64+.28*pull));
        if(pull>.14) {
          const drag=curve(b,c,mix(c,end,.61),end);
          wetStroke(p,Array.from({length:14},(_,i)=>drag(i/13)),1.15+1.68*pull,.26,index+1,.74*pull*core);
        }
      }
    }
    // Let go of the coat stroke on shoulder contact. Its old end is a world
    // position, so stopping or changing direction bends it instead of moving it.
    if(pace>.06) {
      const life=rolling?165:260;
      let oldest=now;
      for(const h of history) if(ms-h.ms<=life) oldest=h;
      const swing=Math.sin(ms*.006)*.14;
      const back=mix(point(2.43,.34,.39+swing),sampleAt(oldest,oldest.waist),.37);
      const draw=rolling?Math.max(0,1-roll/108,(roll-210)/43):
        Math.min(1,(roll-210)/75)*(1-.83*glide)*(1-(now.turn?.swing??0));
      if(draw>0){
        stroke(18,curve(attached(now.waist),point(.9,.16,.22),point(1.38,-.27,.91+swing),back),4.9*pace*draw,3);
        stroke(15,curve(attached(now.sleeve),point(.86,.18,.71),point(1.25,-.14,1.19),point(1.96,.29,.85+swing)),2.1*pace*draw,5);
        stroke(14,curve(attached(now.waist),point(.78,.24,.14),point(1.47,0,.17),point(2.22,.1,.56)),1.43*pace*draw);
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
    } else if(pivot<355 && now.turn) {
      const {swing,pivot:move}=now.turn;
      const side=move.sign;
      const scale=move.step==='cross'?.53:move.step==='carry'?1.22:1;
      const last=history.find(h=>ms-h.ms>=138)??old;
      const a=sampleAt(last,last.waist),b=sampleAt(old,old.sleeve);
      const c=point(1.42,side*1.21,.27);
      stroke(34,curve(waist,c,b,a),swing*4.4*scale,3);
      stroke(26,curve(shoulder,point(1.22,side*1.43,.58),b,mix(b,a,.73)),swing*1.42*scale,6);
    }
    for(const s of history) {
      if(!s.contact || ms-s.ms>=210) continue;
      const foot=sampleAt(s,s.contact), back=sampleAt(s,[s.contact[0]-Math.sin(s.yaw),0,s.contact[2]-Math.cos(s.yaw)]);
      const t=(ms-s.ms)/210;
      soak(p,foot,9,t,1,1.18,.43);
      stroke(8,u=>mix(foot,back,u),2.8*(1-t));
    }
  }
  for(const [side,chain] of now.tails.entries()) {
    const line=flowing(chain.map(attached));
    const width=(side?2.12:3.38)*figureScale;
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
