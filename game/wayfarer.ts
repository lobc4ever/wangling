import { add,mul,cross,D,turn,pose,product,joint,part,rotate } from '../enemy-atlas/assets/Atlas/Ink.ts';
import type { V, Part, Pose } from '../enemy-atlas/assets/Atlas/Ink.ts';
import { clamp,ELEVATION } from './field.ts';
import type { Point } from './field.ts';
import type { CourtyardBattle } from './battle.ts';
import { bleedOf,body,cutCloth,point,tie } from './wayfarer-mesh.ts';
import { beat,gait,neutral } from './choreography.ts';
import type { Combat } from './choreography.ts';
import type { Stance } from './footwork.ts';
import { entry,angle,wrap,ease,LEAD,STANCE,FLASH } from './stride.ts';
import type { Step } from './stride.ts';

export const bindings=[
 'Spine','Head','Brim','Hem.R','Hem.L',
 'Thigh.R','Calf.R','Boot.R','Sleeve.R','Cuff.R','Hand.R','Edge',
 'Thigh.L','Calf.L','Boot.L','Sleeve.L','Cuff.L','Hand.L',
 'Train.R','Rag.R','Train.L','Rag.L'
] as const;
export const links=14;
export const figureScale=1;
const diff=(a:V,b:V)=>add(a,mul(b,-1));
const unit=(v:V)=>mul(v,1/(Math.hypot(...v)||1));
const lerp=(a:V,b:V,t:number)=>add(a,mul(diff(b,a),t));
const pitch=-20;
export function presentation(player:Point,cameraYaw:number,perspective=false) {
  // Perspective already gives the intended view of the rig. The old depth
  // bias along a parallel ray would enlarge the hero and detach the scarf.
  if(perspective) return {map:(v:V)=>v,front:(p:Part[])=>p,parts:(p:Part[])=>p};
  const q=product(turn(pitch,cameraYaw/D),turn(0,-cameraYaw/D));
  const origin:V=[player.x,0,player.z];
  const map=(v:V)=>add(origin,rotate(q,diff(v,origin)));
  // Orthographic depth bias only for the solid hero and wet seams. The
  // unshifted joints still drive drops and world-space contact coordinates.
  const lift:V=[3*Math.sin(cameraYaw)*Math.cos(ELEVATION),3*Math.sin(ELEVATION),3*Math.cos(cameraYaw)*Math.cos(ELEVATION)];
  return {map,front:(parts:Part[])=>parts.map(({mesh,transform:t})=>part(mesh,{...t,p:add(t.p,lift)})),parts:(items:Part[])=>items.map(({mesh,transform:t})=>
    part(mesh,{p:map(t.p),q:product(q,t.q),s:t.s}))};
}
export function modelWash(parts:Part[]) {
  const wet:Part[]=[];
  for(const {mesh,transform} of parts){
    const m=bleedOf(mesh);
    if(m)wet.push(part(m,transform));
  }
  return wet;
}
export interface TrailSample {
  ms:number;origin:Point;grip:V;tip:V;knot:V;waist:V;brim:V;
  yaw:number;pressure:number;pace:number;roll:number;pivot:number;
  tails:V[][];limbs:{arm:V[];leg:V[]}[];soles:V[];contact?:V;contactAt?:number;
  sweep:number;lift:number;turn:number;
}
// Aim the local Y along the limb. A polar frame based on the actor's right
// vector avoids the half-turn singularity of shortest-arc +Y to -Y.
function link(a:V,b:V,base:Pose) {
  const [x,y,z]=rotate([0,-base.q[1],0,base.q[3]],diff(b,a));
  const p=pose(a,product(base.q,turn(Math.atan2(z,y)/D,0,-Math.atan2(x,Math.hypot(y,z))/D)));
  p.s[1]=Math.hypot(x,y,z);
  return p;
}
// Exact two-link solve. Clamp the target before solving, never stretch the mesh.
function solve(a:V,target:V,pole:V,l:number,r:number) {
  const axis=unit(diff(target,a));
  const reach=clamp(Math.hypot(...diff(target,a)),Math.abs(l-r)+.008,l+r-.001);
  const along=(l*l-r*r+reach*reach)/(2*reach);
  const normal=unit(cross(axis,cross(pole,axis)));
  const mid=add(add(a,mul(axis,along)),mul(normal,Math.sqrt(Math.max(0,l*l-along*along))));
  return [a,mid,add(a,mul(axis,reach))];
}

function delayed(h:TrailSample[],age:number,key:'yaw'|'sweep'|'lift'|'turn'){
  const t=h[0].ms-age;
  for(let i=1;i<h.length;i++){
    const a=h[i-1],b=h[i];
    if(b.ms>t)continue;
    const u=clamp((a.ms-t)/(a.ms-b.ms||1),0,1);
    return a[key]+u*(key==='yaw'?wrap(b[key]-a[key]):b[key]-a[key]);
  }
  return h[h.length-1][key];
}
function silk(h:TrailSample[],side:number) {
  const now=h[0],chain=[now.knot],s=side?1:-1;
  const length=side?1.294:1.719;
  for(let j=1;j<=links;j++){
    const u=j/links,lag=u*(side?148:119),wind=delayed(h,lag,'lift');
    const drag=delayed(h,lag,'yaw');
    const bend=drag+s*(.238+.17*Math.sin(4*u))+.155*Math.sin(now.ms*.0065-5.6*u+side);
    const wave=.27*Math.sin(now.ms*.009-7.2*u+side*1.41);
    const end=chain[j-1];
    // Keep fresh links on the outside of the upper back when the
    // torso drops under its earlier trajectory. Only the ends can fall.
    const clearance=now.knot[1]+.065*Math.sin(u*Math.PI)-.035-.86*ease((u-.4)/.6);
    const rise=Math.max((.136-end[1])*9,(clearance-end[1])*7,-.77+1.03*wind+wave+.17*s-.13*(1-u));
    const tangent:V=[-Math.sin(bend),rise,-Math.cos(bend)];
    chain.push(add(end,mul(unit(tangent),length/links)));
  }
  return chain;
}
const emptyCombat=():Combat=>({kind:'',age:Infinity,beat:0,hold:0,pull:0,aim:0});

export class Wayfarer {
  private readonly perspective:boolean;
  constructor(perspective=false) { this.perspective=perspective; }
  private meshes=cutCloth();
  private owner?:CourtyardBattle;
  private last?:Part[];
  private action?:CourtyardBattle['action'];
  private phase?:CourtyardBattle['phase'];
  private id=-1;
  private foot=1;
  private depart?:Stance;
  private stance?:Stance;
  private aim=0;
  private swing=-142;
  private camera=0;
  private facing=0;
  private twist=0;
  private bank=0;
  private tilt=0;
  private height=0;
  readonly history:TrailSample[]=[];
  private reset() {
    this.history.length=0;
    this.id=-1;this.stance=this.depart=undefined;
    this.action=undefined;this.aim=0;this.swing=-142;
  }
  sample(b:CourtyardBattle,swipe?:Point,camera=0) {
    const ms=b.ms;
    if(this.owner!==b || ms<(this.history[0]?.ms??0))this.reset();
    const before=this.history[0],dt=before?ms-before.ms:0;
    if(before && dt===0 && this.last && this.action===b.action && this.phase===b.phase && camera===this.camera)
      return this.last;
    const a=b.action, log=b.stride, k=log.count?log.ago():entry();
    if(!log.count)k.yaw=k.angle=angle(b.facing);
    const flash=b.rollStart;
    const step=flash!==undefined && (k.move!=='flash'||ms-k.age!==flash)
      ? {...k,age:ms-flash,id:k.id+1,move:'flash' as const,foot:-1,angle:angle(b.facing)}:k;
    if(this.id!==step.id){
      this.depart=this.stance;
      if(this.depart && before && this.foot!==step.foot)
        this.depart={...this.depart,front:this.depart.rear,rear:this.depart.front};
      this.id=step.id;this.foot=step.foot;
    }
    const prep=b.windup;
    const c=emptyCombat();
    c.kind=a?.kind??'';c.age=a?ms-a.at:Infinity;c.beat=a?.beat??0;c.hold=a?.hold??0;
    c.pull=b.chargeAt!==null?clamp((ms-b.chargeAt)/820,.18,1):swipe?.65:prep?.amount??0;
    if(prep && c.age>140)c.beat=prep.beat;
    const direction=swipe??prep?.toward??(a && c.age<240 && c.kind!=='hit' && c.kind!=='roll'?
      {x:Math.cos(a.angle),z:Math.sin(a.angle)}:b.facing);
    if(step.move==='idle' || (!b.walking && step.age>320)){
      const yaw=before?this.facing:step.yaw;
      this.facing=yaw+wrap(angle(direction)-yaw)*(1-Math.exp(-dt/71));
    } else this.facing=step.yaw;
    const force=Math.max(c.pull,beat(c).pressure);
    const desired=clamp(wrap(angle(direction)-this.facing),-1.3,1.3)*force;
    this.aim+=(desired-this.aim)*(1-Math.exp(-dt/37));
    c.aim=this.aim;
    this.stance=gait(step,ms,b.walking,this.depart);
    this.owner=b; this.action=a; this.phase=b.phase;this.camera=camera;
    const plant=log.latestPlant;
    const stamp=plant && plant.at>(before?.ms??ms-10) && ms-plant.at<=100 ?plant:undefined;
    this.last=this.bind(ms,b.player,{...step,yaw:this.facing},this.stance,c,plant,stamp,b.phase==='lost');
    return this.last;
  }
  // The rig inspector and GLB exporter call the same IK and fabric code.
  study(ms:number,clip:string){
    if(ms<=(this.history[0]?.ms??-1))this.reset();
    const k=entry(),c=emptyCombat();
    k.at=ms;k.foot=-1;k.age=ms;
    if(clip==='Low_Flash')k.move='flash';
    if(clip==='Run_Brake'||clip==='Reverse'){
      const change=clip==='Reverse',stop=change?580:940;
      k.move=ms>=stop?'stop':change && ms>=190?'turn':'push';
      k.age=ms>=stop?ms-stop:change?(ms>=190?ms-190:ms+200):ms;
      k.phase=Math.max(0,(k.age-(k.move==='turn'?60:40))*.005);
      k.yaw=change?Math.PI*ease((ms-190)/113):0;
      k.spin=Math.sin(k.yaw);
    }
    if(clip==='Three_Beats') {
      const times=[120,410,740];
      const j=ms<300?0:ms<600?1:2;
      c.kind='auto';c.beat=j;c.age=ms-times[j];c.hold=44;
      c.pull=ease((c.age+116)/116)*(1-ease(c.age/24));
    }
    if(clip==='Recoil'){c.kind='hit';c.age=ms;}
    if(this.id!==k.id || k.age===0 || k.age===5)this.depart=this.stance;
    this.id=k.id;
    this.stance=clip==='Bind'?neutral:gait(k,ms,k.move==='push'||k.move==='turn',this.depart);
    return this.bind(ms,{x:0,z:0},k,this.stance,c);
  }
  private bind(ms:number,origin:Point,k:Step,s:Stance,c:Combat,plant?:Step,stamp?:Step,down=false){
    const m=this.meshes,parts:Part[]=[], last=this.history[0],dt=ms-(last?.ms??ms);
    const {reach,load,reverse,high,strike,recoil,pressure}=beat(c);
    const base=pose([origin.x,0,origin.z],turn(0,k.yaw/D));
    const pace=ease((s.flare-12)/49), roll=k.move==='flash'?k.age:Infinity;
    const pivot=k.move==='turn'?k.age:Infinity;
    const swing=Math.cos(k.phase*2*Math.PI/1.975)*pace*(roll<FLASH?0:1);
    const blend=!last?1:1-Math.exp(-dt/(roll<FLASH?12:26));
    this.height+=((down?.207:s.pelvis[1]-.072*load-.069*reach-.062*recoil)-this.height)*blend;
    const hipY=this.height;
    const waist=joint(base,[.044*k.spin,hipY,s.pelvis[0]+.046*reach-.041*load]);
    const tilt=this.tilt+=((down?-80:s.spine-13*load+(high?23:11)*reach-35*recoil)-this.tilt)*blend;
    const twist=this.twist+=(-33*k.spin+8*swing+39*reverse*load-49*strike+c.aim/D-this.twist)*blend;
    const bank=this.bank+=(-16*k.spin+13*strike-9*load+17*recoil-this.bank)*blend;
    const spine=joint(waist,[0,0,0],product(turn(tilt,0,bank),turn(0,twist)));
    const head=pose(joint(spine,[0,body.chin-body.pelvis,.009]).p,
      product(base.q,turn(down?-59:s.brim-12*recoil+4*reach,twist*.21,bank*.31)));
    if(down)head.p[1]=.42;
    parts.push(part(m.coat,spine),part(m.mask,head),part(m.hat,head));
    const knot=joint(spine,tie).p;
    const h:TrailSample={ms,origin:{...origin},yaw:k.yaw+D*twist*.42,knot,waist:waist.p,
      tip:knot,grip:knot,pressure,pace,roll,pivot,tails:[],soles:[],limbs:[],
      brim:joint(head,[0,.4,0]).p,turn:k.spin,sweep:s.flare+9*Math.abs(strike),lift:s.silk+.36*reach};
    if(last?.ms===ms)this.history.shift();
    this.history.unshift(h);
    while(this.history.length>19||ms-this.history[this.history.length-1].ms>350)this.history.pop();
    h.tails=[silk(this.history,0),silk(this.history,1)];
    const trains:Part[]=[];
    for(const side of [-1,1]){
      let seam=joint(waist,[side*.078,.083,-.076]);
      for(let i=0;i<3;i++){
        const lag=9+i*38+(side>0?29:0);
        const sweep=delayed(this.history,lag,'sweep');
        const flow=delayed(this.history,lag,'turn');
        const a=Math.max(sweep+(i-1)*7+side*3+4*Math.sin(ms*.006+side-i),
          Math.acos(clamp((seam.p[1]-.022)/(.305*(3-i)),0,1))/D);
        const rel=turn(a,twist*.24+side*(12+5*i)-42*flow,side*(10-i*2));
        const strip=pose(seam.p,product(base.q,rel));
        (i?trains:parts).push(part(m.hems[side===-1?0:1][i],strip));
        seam=joint(strip,[0,-.248,0]);
      }
    }
    for(const side of [-1,1]){
      const right=side<0,leading=k.foot===side;
      const hip=joint(waist,[side*.096,0,0]).p;
      const foot=leading?s.front:s.rear;
      const toe=joint(base,[side*STANCE,foot[1],foot[0]],turn(foot[2],side*7));
      if(leading && k.move==='turn' && k.age<60){
        const target=joint(pose(base.p,turn(0,k.angle/D)),[side*STANCE,body.ankle,.24]);
        toe.p=lerp(toe.p,target.p,ease((k.age-8)/52));
      }
      if(plant && plant.id===k.id && side===plant.foot && ms-plant.at<=87) {
        // Hold the *displayed* contact, accounting for the shallower character
        // projection. Keep the same anchor when 210→250 skips the landing.
        const age=ms-plant.at, lock=1-ease((age-40)/47);
        const forward=plant.move==='flash'?LEAD:plant.move==='stop'?.17:.24;
        const dx=plant.x-origin.x, dz=plant.z-origin.z;
        const ax=Math.sin(this.camera),az=Math.cos(this.camera);
        const correction=this.perspective?0:(dx*ax+dz*az)*(Math.sin(ELEVATION)/Math.sin(ELEVATION+pitch*D)-1);
        const ref=joint(pose(base.p,turn(0,plant.angle/D)),[side*STANCE,body.ankle,forward]).p;
        toe.p=lerp(toe.p,add(ref,[dx+ax*correction,0,dz+az*correction]),lock);
        toe.q=turn(foot[2]*(1-lock),(k.yaw+wrap(plant.angle-k.yaw)*lock)/D+side*7);
      }
      if(last && dt>0 && !(leading && k.plant)){
        const prev=last.limbs[right?0:1].leg[2];
        const pin=add(prev,[origin.x-last.origin.x,0,origin.z-last.origin.z]);
        const speed=Math.hypot(...diff(toe.p,pin))/(dt*.016);
        if(speed>1)toe.p=lerp(pin,toe.p,1/speed);
      }
      // Roll up onto the toe rather than burying its tip under the ground.
      const incline=Math.max(0,foot[2])*D;
      toe.p[1]=Math.max(toe.p[1],body.ankle*Math.cos(incline)+.173*Math.sin(incline));
      const guide=leading && k.move==='turn' ? turn(0,(k.yaw+wrap(k.angle-k.yaw)*ease(k.age/60))/D) : base.q;
      const leg=solve(hip,toe.p,rotate(guide,[side*.19,0,1]),body.leg,body.leg);
      toe.p=leg[2];
      parts.push(part(m.thigh,link(hip,leg[1],base)),part(m.shin,link(leg[1],toe.p,base)),part(m.foot,toe));
      const sole:V=[toe.p[0],0,toe.p[2]];
      h.soles.push(sole);
      if(stamp && side===stamp.foot){h.contact=sole;h.contactAt=stamp.at;}
      const shoulder=joint(spine,[side*.191,body.shoulder-body.pelvis-.018+(right?.006:-.011),.018]).p;
      const target=right?s.grip:s.palm;
      const wrist=joint(base,[side*(.279+.13*Math.abs(k.spin)),down?.12:target[1],target[0]]).p;
      const pull=joint(spine,[side*(right?.478:.31),right?.718:.32,right?-.177:.431]).p;
      const arc=right?-.282+.416*strike:.39-.127*strike;
      const hit=joint(spine,[arc,right?(high?.582:.358):.144,right?.507:-.173]).p;
      let goal=lerp(lerp(wrist,pull,load),hit,reach);
      if(last && dt>0){
        const v=last.limbs[right?0:1].arm[2];
        goal=lerp(goal,add(v,[origin.x-last.origin.x,0,origin.z-last.origin.z]),Math.exp(-dt/(reach?25:28)));
      }
      const arm=solve(shoulder,goal,rotate(spine.q,[side*.81,-.9,-.79]),body.upper,body.lower);
      const yaw=-144-4*pace+8*swing-38*k.spin;
      if(right){
        const desired=yaw+(wrap(((-83*reverse)-yaw)*D)/D)*load;
        const final=desired+wrap((55*strike+c.aim/D-desired)*D)/D*reach;
        this.swing+=clamp(wrap((final-this.swing)*D)/D*(1-Math.exp(-dt/25)),-dt*2.34,dt*2.34);
      }
      const palm=pose(arm[2],product(base.q,turn(right?s.edge*(1-reach)-59*load-(high?27:9)*reach+4*pace:0,right?this.swing:0,bank*.62)));
      parts.push(part(m.sleeve,link(shoulder,arm[1],base)),part(m.cuff,link(arm[1],arm[2],base)),part(m.hand,palm));
      if(right){parts.push(part(m.edge,palm));h.grip=palm.p;h.tip=joint(palm,point).p;}
      h.limbs.push({leg,arm});
    }
    return parts.concat(trains);
  }
}
