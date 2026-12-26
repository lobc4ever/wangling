import { rotate } from '../enemy-atlas/assets/Atlas/Ink.ts';
import type { Ink, Part, V } from '../enemy-atlas/assets/Atlas/Ink.ts';
import { CRESCENT_DEGREES } from './battle.ts';
import type { CourtyardBattle, Effect } from './battle.ts';
import type { CourtyardRun } from './controls.ts';
import { clamp, ELEVATION } from './field.ts';
import type { FollowCamera, ScreenPoint } from './field.ts';
import type { Painting } from './overlay.ts';
import { bindings, presentation } from './wayfarer.ts';
import type { TrailSample } from './wayfarer.ts';
import { tint } from './wash.ts';

// One coordinate system for the visible keyline and its departing drops.
// The combat system owns radius, angle and the instant of contact.
export function sweepArc(e:Effect) {
  const span=(e.degrees??CRESCENT_DEGREES)*Math.PI/180;
  const sweep=(e.beat===1 || e.kind==='return') ? -span : span;
  return {start:e.angle-sweep*.5,sweep};
}

export function ringArc(e:Effect,index:number,t:number) {
  if(e.kind==='charge') return {start:-2.21, sweep:Math.PI*1.97, radius:e.radius};
  const lobes=e.kind==='shock'?5:3;
  return {start:(index/lobes+t*.12)*2*Math.PI, sweep:Math.PI*2.13/lobes,
    radius:e.radius*(.87-.07*(index%2))};
}

export const dropLimit=128;
const clothStep=32, gravity=25, drag=3.1, ink='#0c1521';
const travel=(seconds:number)=>-Math.expm1(-drag*seconds)/drag;
const fade=(opacity:number)=>tint(ink,Math.round(opacity*32)/32);
const emitters=['Hem.R','Hem.L','Cuff.R','Cuff.L'] as const;
const joints=emitters.map(name=>bindings.indexOf(name));
type Source=typeof emitters[number] | 'sweep' | 'ring' | 'landing';

interface Drop {
  source:Source; born:number; flight:number; dry:number;
  x:number; y:number; z:number; vx:number; vy:number; vz:number;
  size:number; seed:number;
}

// Select an actual vertex at the projecting edge of each garment. Transform
// it with the same non-uniform scale and orientation as the displayed limb.
const tips=new WeakMap<Ink,V[]>();
function contour({mesh,transform}:Part,id:number):V {
  let local=tips.get(mesh);
  if(!local) {local=[];tips.set(mesh,local);}
  if(!local[id]) {
    const vertices=mesh.positions,side=id%2?1:-1;
    let best=-Infinity;
    for(let i=0;i<vertices.length;i+=3) {
      const x=vertices[i],y=vertices[i+1],z=vertices[i+2];
      const score=side*x+(id<2?-z*.85:y*1.6);
      if(score>best) {best=score;local[id]=[x,y,z];}
    }
  }
  const [x,y,z]=local[id], {p,q,s}=transform;
  const v=rotate(q,[x*s[0],y*s[1],z*s[2]]);
  return [p[0]+v[0],Math.max(.04,p[1]+v[1]),p[2]+v[2]];
}

// Exact time of floor contact. After that point x,z remain fixed, including
// across camera turns. No numerical integration or gameplay RNG involved.
export function location(d:Readonly<Drop>,ms:number) {
  const t=clamp((ms-d.born)/1000,0,d.flight), dx=travel(t);
  return {x:d.x+d.vx*dx,z:d.z+d.vz*dx,
    height: t>=d.flight ? 0 : d.y+(d.vy-.5*gravity*t)*t};
}

function randomStream(seed:number) {
  let state=(seed^0x739abe11)>>>0;
  return ()=> {
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return state/4294967296;
  };
}

// Each renderer owns one pool. The GLB, simulation, saves and replay clock
// remain untouched. Only the initial velocity is inherited from the rig.
export class InkParticles {
  private pool:Drop[]=[];
  private cursor=0;
  private emitted=new WeakSet<Effect>();
  private owner?:CourtyardBattle;
  private stamp=-1;
  private prev:V[]=[];
  private yaw=0;
  private lastLanding=-Infinity;

  get drops():readonly Readonly<Drop>[] {return this.pool;}

  private launch(source:Source,born:number,x:number,y:number,z:number,
                 vx:number,vy:number,vz:number,size:number,seed:number) {
    const flight=(vy+Math.sqrt(vy*vy+2*gravity*y))/gravity;
    const dry=born+flight*1000+160+size*88+seed*66;
    if(this.pool.length<dropLimit)
      this.pool.push({source,born,x,y,z,vx,vy,vz,size,seed,flight,dry});
    else {
      // Prefer dry slots so a sudden burst needn't erase fresh ink.
      const first=this.cursor;
      while(this.pool[this.cursor].dry>born) {
        this.cursor=(this.cursor+1)%dropLimit;
        if(this.cursor===first) break;
      }
      const d=this.pool[this.cursor];
      d.source=source; d.born=born; d.flight=flight; d.dry=dry;
      d.x=x; d.y=y; d.z=z; d.vx=vx; d.vy=vy; d.vz=vz; d.size=size; d.seed=seed;
      this.cursor=(this.cursor+1)%dropLimit;
    }
  }

  private cloth(frame:TrailSample,points:V[]) {
    const dt=frame.ms-this.stamp;
    const pivot=frame.pivot<295, roll=frame.roll<240;
    const flick=pivot || roll || frame.pressure>.08;
    if(!flick) return;
    for(let at=(Math.floor(this.stamp/clothStep)+1)*clothStep;at<=frame.ms;at+=clothStep) {
      const rnd=randomStream(at), f=(at-this.stamp)/dt;
      const tick=at/clothStep;
      // Both hems shed on alternating beats. A second stream follows the
      // cuffs during a turn, roll or follow-through, never during idle.
      for(let j=0;j<(flick?2:1);j++) {
        const id=(tick+j)%2+j*2, a=this.prev[id],b=points[id];
        const x=a[0]+(b[0]-a[0])*f,y=a[1]+(b[1]-a[1])*f,z=a[2]+(b[2]-a[2])*f;
        const dx=(b[0]-a[0])*1000/dt, dz=(b[2]-a[2])*1000/dt;
        const velocity=Math.hypot(dx,dz);
        const inherit=Math.min(flick?.53:.21,(flick?7:2.8)/(velocity||1));
        const side=(id%2?1:-1)*(.65+2.4*rnd());
        const back=roll?5.4:pivot?1.1:2.65;
        const sin=Math.sin(frame.yaw),cos=Math.cos(frame.yaw);
        const vx=dx*inherit+side*cos-back*sin, vz=dz*inherit-side*sin-back*cos;
        const lift=clamp((b[1]-a[1])*330/dt,-1,1.45)+.45+1.85*rnd();
        const size=(flick?1.08:.84)*(.48+1.32*rnd());
        this.launch(emitters[id],at,x,y,z,vx,lift,vz,size,rnd());
        if(size>1.22) this.launch(emitters[id],at,x,y,z,vx+1.5*(rnd()-.5),lift+.75,
          vz+1.85*(rnd()-.5),size*.36,rnd());
      }
    }
  }

  private land(frame:TrailSample,camera:FollowCamera) {
    if(!frame.contact || frame.contactAt===undefined || frame.contactAt<=this.lastLanding)return;
    this.lastLanding=frame.contactAt;
    const rnd=randomStream(frame.ms);
    const [x,,z]=presentation(frame.origin,camera.yaw,camera.usesBattleLens).map(frame.contact);
    for(let i=0;i<5;i++) {
      const a=frame.yaw+Math.PI+(rnd()-.5)*3.6;
      const speed=2+5.8*rnd();
      this.launch('landing',frame.contactAt,x,.04,z,Math.sin(a)*speed,
        .9+2.4*rnd(),Math.cos(a)*speed,.66+1.22*rnd(),rnd());
    }
  }

  private attack(e:Effect) {
    const ring=e.kind==='charge'||e.kind==='shock';
    if(!ring && e.kind!=='crescent' && e.kind!=='return' && e.kind!=='auto') return;
    const hit=!!e.contacts?.length;
    const random=randomStream(e.at*31+Math.round(e.angle*113)+(e.beat??0));
    const count=ring?(e.kind==='shock'?5:2):2;
    const arc=sweepArc(e);
    const force=(hit?1:.57)*(e.kind==='auto'?.69:1);
    for(let i=0;i<count;i++) {
      // Group the marks in unequal fans, leaving gaps of untouched paper.
      const u=e.kind==='charge'?(i?.88:.39):i===0?.42:.95;
      // The end of the arc breaks at impact. The other groups detach
      // in sequence as the weight of the stroke travels along it.
      const end=!ring && i===count-1;
      const t=end?0:.28*u;
      const born=e.at+(end?0:(e.hold??0)*.6+t*(hit?230:145));
      const {start,sweep,radius}=ring?ringArc(e,i,t):{...arc,radius:e.radius};
      const n=hit?(i===count-1?6:3):1;
      for(let k=0;k<n;k++) {
        const a=start+sweep*clamp((e.kind==='shock'?.81:end?.982:u)+(random()-.5)*.071,0,1);
        const dx=Math.cos(a),dz=Math.sin(a);
        const speed=(3.2+random()*7.7)*Math.sign(sweep)*force;
        const outward=(.5+random()*4.2)*force;
        const r=radius-(ring?.02:random()*.12);
        const size=(k===0?2.15:.4+1.18*random()**1.5)*Math.sqrt(force);
        this.launch(ring?'ring':'sweep',born,e.pos.x+r*dx,.045,e.pos.z+r*dz,
          dx*outward-dz*speed,1.35+random()*3.35, dz*outward+dx*speed,size,random());
      }
    }
  }

  update(run:CourtyardRun,parts:Part[],frame:TrailSample) {
    const b=run.battle, ms=b.ms,dt=ms-this.stamp;
    const reset=this.owner!==b || dt<0 || dt>160;
    if(reset || run.reducedEffects || run.ink!=='high') {
      this.pool.length=0;
      this.cursor=0;
      this.prev=[];
      this.lastLanding=run.reducedEffects?ms:-Infinity;
      if(reset) this.emitted=new WeakSet();
    }
    const camera=run.camera;
    if(!run.reducedEffects && run.ink==='high') {
      const points=joints.map((joint,i)=>contour(parts[joint],i));
      // The view correction pivots the actor around the feet. Never treat a
      // camera cut as a swing or rotate a drop that is already in flight.
      if(dt>0 && this.prev.length && camera.yaw===this.yaw) this.cloth(frame,points);
      this.land(frame,camera);
      this.prev=points;
    }
    for(const e of b.effects) {
      if(this.emitted.has(e)) continue;
      this.emitted.add(e);
      if(!run.reducedEffects && run.ink==='high' && ms-e.at<=160) this.attack(e);
    }
    this.yaw=camera.yaw;
    this.stamp=ms;
    this.owner=b;
  }

  paint(p:Painting,camera:FollowCamera) {
    if(!p.polygon) return;
    for(const d of this.pool) {
      const ms=this.stamp;
      if(ms<d.born || ms>=d.dry) continue;
      const at=location(d,ms),q=camera.project(at,at.height);
      const touch=d.born+1000*d.flight;
      if(ms>=touch) {
        const age=(ms-touch)/(d.dry-touch);
        stain(p,q.x,q.y,d,age);
      } else {
        const tail=location(d,ms-18-36*d.seed);
        const back=camera.project(tail,tail.height);
        const fall=(ms-d.born)/(touch-d.born);
        const width=d.size*(1-.32*fall);
        const dx=q.x-back.x,dy=q.y-back.y,length=Math.hypot(dx,dy);
        const ux=length>.01?dx/length:1,uy=length>.01?dy/length:0;
        const mark=(x:number,y:number)=>({x:q.x+x*ux-y*uy,y:q.y+y*ux+x*uy});
        const pigment=(.73+.25*d.seed)*(1-.35*fall);
        const r=width;
        const drop=(w:number,tail:number,alpha:number)=>{
          const L=length*tail;
          const outline=Array.from({length:18},(_,i)=>{
            const a=i*Math.PI/9, x=Math.cos(a);
            return mark(w*x-L*((1-x)*.5)**2,w*Math.sin(a)*(.81+.19*x));
          });
          p.polygon!(outline,fade(alpha));
        };
        if(r>1) {
          drop(r*1.64,1.24,pigment*.17);
        }
        drop(r,1,pigment);
      }
    }
  }
}

// Fast wet edge and a slowly dissolving centre. Fixed local asymmetry avoids
// shimmering when the camera follows a moving character.
function stain(p:Painting,x:number,y:number,d:Drop,t:number) {
  const radius=d.size*(.82+2.45*Math.sqrt(t)), power=(1-t)**1.6;
  if(power<.028) return;
  const outline:ScreenPoint[]=[];
  for(let i=0;i<32;i++) {
    const a=i*Math.PI*2/32+d.seed*6;
    const w=radius*(1+.11*Math.sin(3*a+d.seed*11)+.09*Math.cos(7*a));
    outline.push({x:w*Math.cos(a),y:w*Math.sin(a)*Math.sin(ELEVATION)});
  }
  const spread=(scale:number,alpha:number)=>{
    if(power*alpha>.015)
      p.polygon!(outline.map(v=>({x:x+v.x*scale,y:y+v.y*scale})),fade(power*alpha));
  };
  if(d.size>1) {
    spread(1.65,.08);
    spread(1.32,.11);
  }
  spread(1,.2);
  spread(.72,.24);
  spread(.42,.46);
}
