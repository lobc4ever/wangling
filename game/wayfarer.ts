import { add, mul, pose, joint, part, turn, between, D, cross, rotate, product } from '../enemy-atlas/assets/Atlas/Ink.ts';
import type { V, Part } from '../enemy-atlas/assets/Atlas/Ink.ts';
import type { CourtyardBattle } from './battle.ts';
import { pivotFrom, transfer, turningStep, strokeAge, shortTurn as shortest } from './turning.ts';
import type { Transfer, Turn } from './turning.ts';
import { clamp, ELEVATION } from './field.ts';
import type { Point } from './field.ts';
import { heroPose } from './pose.ts';
import { bleedOf, cutCloth, glideWash } from './wayfarer-mesh.ts';
import { blend as blendPose, glidePose, launchMs, rollMs, rollMotion, sampleKeys, settle, steps } from './footwork.ts';
import type { Stance } from './footwork.ts';

const PI = Math.PI;
const bearing = (f: Point) => Math.atan2(f.x,f.z);
const unit = (v:V) => mul(v,1/(Math.hypot(...v)||1));
const offset = (a:V,b:V) => add(a,mul(b,-1));
const ease = (n:number) => { const u=clamp(n,0,1); return u*u*(3-2*u); };

export const bindings = [
  'Spine','Head','Brim','Hem.R','Hem.L',
  'Thigh.R','Calf.R','Boot.R','Sleeve.R','Cuff.R','Hand.R','Edge',
  'Thigh.L','Calf.L','Boot.L','Sleeve.L','Cuff.L','Hand.L',
] as const;

export interface TrailSample {
  ms:number; knot:V; grip:V; tip:V; yaw:number; pressure:number;
  origin:Point; waist:V; soles:V[]; sleeve:V; brim:V; back:V; pivot:number; roll:number; pace:number;
  contact?:V; tails:V[][];
  limbs: {arm:V[];leg:V[];free:number; mist:number}[];
  turn?:Transfer;
}

// Two-link IK. Project the bend guide onto the normal plane of the reach.
// Keep both links the same length until the exaggerated key poses stretch them.
function hinge(start:V, end:V, guide:V, half:number) {
  const delta=offset(end,start), d=Math.hypot(...delta);
  const normal=unit(cross(delta,cross(guide,delta)));
  // Smooth the last few degrees of extension instead of snapping locked.
  const reach=half*half-d*d*.25;
  return add(mul(add(start,end),.5),mul(normal,Math.sqrt(.0012+.5*(reach+Math.hypot(reach,.019)))));
}

// Two fixed-length chains, each pinned to the knot. Sample by elapsed time,
// not by history index, so the ends can still point along the previous path.
export const links=14;
function scarf(now:TrailSample, history:TrailSample[], lift:number) {
  return [0,1].map(side=>{
    const bones=[now.knot];
    let index=0;
    const length = side ? 2.51 : 2.95;
    for(let i=1;i<=links;i++) {
      const u=i/links, delay=u*(side?162:279);
      while(index+1<history.length && now.ms-history[index+1].ms<=delay) index++;
      const a=history[index]??now, b=history[index+1]??a;
      const f=clamp((delay-now.ms+a.ms)/Math.max(1,a.ms-b.ms),0,1);
      const delayed=a.yaw+shortest(b.yaw-a.yaw)*f;
      const pull=ease((now.roll+26)/64)*(1-ease((now.roll-190)/130));
      const yaw=delayed+shortest(now.yaw-delayed)*pull;
      const anchor=add(a.knot,mul(offset(b.knot,a.knot),f));
      const wave=now.ms*.0062-u*6.6+side*1.22;
      const fall=clamp(-lift*1.6,0,1);
      // Integrate tangent vectors rather than chasing delayed positions. A
      // target behind the previous joint cannot flip a link through 180°.
      const sideWind=(side?.11:-.1)+.74*fall+.23*Math.sin(wave);
      const bend=yaw+sideWind;
      const prev=bones[i-1], lag=offset(anchor,now.knot);
      const rise=lift*(side?.19:.53)-side*.18-.34*fall+.42*Math.cos(wave)+.22*Math.sin(4*u);
      const tangent:V=[-Math.sin(bend)+.12*lag[0],Math.max((.09-prev[1])*4,rise+.1*lag[1]),
        -Math.cos(bend)+.12*lag[2]];
      bones.push(add(prev,mul(unit(tangent),length/links)));
    }
    return bones;
  });
}

// A steeper view is useful for navigation, but hides the face and both
// hands behind a wide brim. Present the figure from 29° above the horizon
// inside the 54° battlefield. Rotate about the feet, never the camera or the
// stored samples. Project old blade and scarf anchors with their own origins.
export const figureScale=.70;
export function modelWash(parts:Part[]) {
  const wash:Part[]=[];
  for(const {mesh,transform} of parts) {
    const wet=bleedOf(mesh);
    if(wet) wash.push(part(wet,transform));
  }
  return wash;
}
export function presentation(player:Point, cameraYaw:number) {
  const q=product(turn(-25,cameraYaw/D),turn(0,-cameraYaw/D));
  const origin:V=[player.x,0,player.z];
  const map=(v:V)=>add(origin,mul(rotate(q,offset(v,origin)),figureScale));
  return {
    map,
    parts:(parts:Part[])=>parts.map(({mesh,transform:t})=>
      part(mesh,{p:map(t.p),q:product(q,t.q),s:mul(t.s,figureScale)})),
  };
}

interface Combat { arm:number; left:number; yaw:number; twist:number; lean:number; tilt:number; leg:number; lift:number }
interface Motion {
  ms:number; origin:Point; yaw:number; look:number; roll:number; pivot:number; pace:number;
  studyPhase?:number; stance:Stance; pressure:number; weight:number; high:number; combat?:Combat; fallen?:boolean;
  turning?:Transfer; camera?:number; facingOffset?:number; rollBank?:number;
}

export class Wayfarer {
  private meshes=cutCloth();
  private pigment=glideWash();
  readonly plumes:Part[]=[];
  private last?: CourtyardBattle;
  private lastAction?: CourtyardBattle['action'];
  private lastPhase?: CourtyardBattle['phase'];
  private lastParts:Part[]=[];
  private stamp=-1;
  private position:Point={x:0,z:0};
  private heading=0;
  private direction=0;
  private pace=0;
  private lead=-1;
  private depart?:Stance;
  private yawSpeed=0;
  private handAngle?:number;
  private movedAt=-Infinity;
  private turn?:Turn;
  private side=1;
  private chainSide=0;
  private rollBank=0;
  private slashEntry=0;
  private plants:({x:number;z:number;at:number;yaw:number;anchor:V;lock:number}|undefined)[]=[];
  private aimOffset=0;
  private residual?:Transfer;
  private lastCamera=0;
  private stoppedAt=-Infinity;
  private rollAt=-Infinity;
  private moving=false;
  private combat?:Combat;
  private recovery?:Stance;
  private rollingFrom?:Stance;
  private rollEntry={weight:0,aim:0,raised:0};
  private lastStance?:Stance;
  private looking=0;
  private readiness=0;
  private raised=0;
  private turnLean=0;
  private rollHeading=0;
  readonly history:TrailSample[]=[];

  sample(b:CourtyardBattle, swipe?:Point,camera=0) {
    const ms=b.ms, a=b.action;
    if(this.last===b && this.stamp===ms && this.lastAction===a && this.lastPhase===b.phase
      && camera===this.lastCamera && bearing(b.heading)===this.direction)
      return this.lastParts;
    const m=heroPose(b,swipe), age=a?ms-a.at:Infinity;
    const dt=Math.max(0,ms-this.stamp);
    const distance=Math.hypot(b.player.x-this.position.x,b.player.z-this.position.z);
    const reset=this.last!==b || ms<this.stamp || dt>160 || distance>2.1;
    const direction=bearing(b.heading);
    const target=b.walking && !swipe && b.chargeAt===null && age>150 && !b.windup
      ? direction : bearing(m.facing);
    if(reset) {
      this.history.length=0;
      this.combat=undefined;
      this.lead=-1;
      this.yawSpeed=0;
      this.handAngle=this.depart=this.residual=undefined;
      this.pace=this.looking=this.readiness=this.turnLean=this.raised=0;
      this.lastStance=this.rollingFrom=this.recovery=undefined;
      this.moving=false;
      this.heading=target;
      this.direction=direction;
      this.rollAt=this.stoppedAt=this.movedAt=-Infinity;
      this.turn=undefined;
      this.chainSide=this.slashEntry=this.rollBank=this.aimOffset=0;
      this.side=1;
      this.lastAction=undefined;
    }
    if(reset || camera!==this.lastCamera) this.plants=[];
    this.lastCamera=camera;
    if(b.rollStart!==undefined) this.rollAt=b.rollStart;
    else if(a?.kind==='roll') this.rollAt=a.at;
    const elapsed=ms-this.rollAt;
    const rolling=elapsed<rollMs;
    const high=b.chargeAt!==null || !!swipe;
    const strike=a && a.kind!=='roll' && a.kind!=='hit';
    const progress=strokeAge(a,ms);
    const pressure=strike?1-ease((progress-.32)/.58):0;
    const attack=!!strike && age<=(a.hold??0)+100;
    const contact=attack && this.lastAction!==a;
    const held=attack && !contact && age<(a.hold??0);
    const blend=(tau:number)=>1-Math.exp(-dt/tau);
    const change=shortest(direction-this.direction);
    const beforeYaw=this.heading;
    if(!rolling && this.lastStance && this.moving && Math.abs(change)>.12) {
      this.residual=transfer(this.turn,ms);
      if(this.residual) this.heading=this.residual.yaw;
      this.turn=pivotFrom(ms,this.heading,direction,change,this.lastStance,
        contact?this.lastAction:a,this.side,this.yawSpeed);
      if(this.turn.step!=='bank') this.lead=-this.turn.support;
    }
    if(rolling && (reset || this.history[0]?.roll>=rollMs)) {
      this.rollingFrom=reset?undefined:this.lastStance;
      this.rollEntry={weight:this.readiness,aim:this.aimOffset,raised:this.raised};
      this.rollHeading=this.heading;
      const prev=this.history[0]?.turn;
      const lowShoulder=(this.combat?.lean??0)/D;
      this.rollBank=prev?prev.bank+prev.twist*.24:lowShoulder+
        this.side*(strokeAge(this.lastAction,ms)<1.25?17:0);
      this.residual=undefined;
      this.turn=undefined;
      this.plants=[];
    }
    const turning=transfer(this.turn,ms);
    if(turning && this.residual) {
      // Retain the weight shift and lean if a turn is interrupted.
      const rem=1-ease(turning.u/.42);
      for(const k of ['twist','bank','side','lift','swing'] as const)
        turning[k]+=rem*(this.residual[k]-turning[k]);
    }
    const sign=turning?.pivot.sign??0;
    if(contact && a) {
      const renewed=a.kind==='auto' && !!a.beat && this.lastAction?.kind==='auto';
      this.chainSide=renewed?this.side:0;
      this.side=a.beat===1?-1:1;
      const arrival=shortest(bearing(m.facing)-this.heading);
      this.slashEntry=a.kind==='crescent' && turning
        ? (arrival*sign>=0?1:-1)*sign : 0;
    }
    // Feet follow travel. A moving attack can face across the running line.
    // Contact only holds the upper body, never the steering input.
    const targetHeading=turning?.yaw??(b.walking && !rolling ? direction:target);
    const diff=shortest(targetHeading-this.heading);
    if(rolling) this.heading=elapsed>=55?target:
      this.rollHeading+shortest(target-this.rollHeading)*ease(elapsed/55);
    else if(turning) this.heading=turning.yaw;
    else this.heading+=diff*blend(attack||high?32:49);
    if(dt>0) this.yawSpeed=shortest(this.heading-beforeYaw)/dt;
    const aim=shortest(bearing(m.facing)-this.heading);
    const desired=clamp(aim,-1.55,1.55)*(high?1:Math.max(b.windup?.amount??0,
      strike?1-ease((progress-.16)/.64):0));
    const carryIn=1-ease(elapsed/55);
    this.aimOffset=rolling?this.rollEntry.aim*carryIn:
      this.aimOffset+(desired-this.aimOffset)*blend(contact?34:43);
    const facingOffset=this.aimOffset*(1-.58*(turning?.swing??0));
    if(strike && progress<1.15 && !rolling && !high) {
      const travel=Math.sin(PI*clamp(progress,0,1));
      const end=ease(progress/.46)*(1-ease((progress-.51)/.56));
      const miss=a?.contacts?.length?0:1;
      m.twist-=this.side*(.15+.14*miss)*travel;
      m.yaw-=this.side*(.23+.22*miss)*end;
      m.arm+=.42*end;
      m.lean+=this.side*.12*miss*travel;
      if(this.chainSide) {
        const join=1-ease(progress/.4);
        m.yaw+=this.chainSide*.79*join;
        m.twist-=this.chainSide*.36*join;
        m.left-=.25*join;
      }
      m.twist+=this.slashEntry*.62*(1-ease(progress/.65));
    }
    if(swipe && turning) {
      const aligned=aim*sign>=0;
      m.twist=sign*(aligned?.84:-.66);
      m.arm=aligned?-1.4:-.78;
      m.left=aligned?-.35:-1.15;
      m.lean=sign*(aligned?.24:-.21);
      m.yaw+=aligned?.43:-.75;
    }
    this.looking+=((rolling||turning?0:clamp(diff,-1,1))-this.looking)*blend(38);
    this.turnLean+=(this.looking-this.turnLean)*blend(72);
    if(rolling) this.looking=this.turnLean=0;
    if(rolling || elapsed===rollMs) {
      this.movedAt=this.rollAt+rollMs-launchMs;
      this.moving=true;
      this.pace=1;
      this.lead=-1;
      this.depart=undefined;
    } else {
      if(b.walking && !this.moving) {
        this.movedAt=ms;
        this.lead=-1;
        this.depart=this.lastStance;
        this.recovery=undefined;
      }
      if(!b.walking && this.moving) {
        this.stoppedAt=ms;
        this.recovery=this.lastStance;
      }
      this.moving=b.walking;
      this.pace+=((b.walking?1:0)-this.pace)*blend(b.walking?65:94);
    }
    this.direction=direction;
    const pivot=turning && turning.pivot.step!=='bank'?turning.u*355:Infinity;
    const travelMs=ms-this.movedAt;
    let stance=this.moving?glidePose(travelMs,this.lead):steps[0];
    if(this.moving && this.depart && travelMs<86)
      stance=blendPose(this.depart,stance,ease(travelMs/86));
    if(rolling) {
      stance=sampleKeys(rollMotion,elapsed);
      if(this.rollingFrom && elapsed<40) stance=blendPose(this.rollingFrom,stance,ease(elapsed/40));
    } else if(elapsed<rollMs+124) {
      const push=rollMotion[rollMotion.length-1];
      // Continue in the landing revolution. Mixing 399° into 39° backwards
      // would spin the torso an extra turn in the first glide.
      stance=blendPose({...push,spine:push.spine-360,brim:push.brim-360,
        front:[push.front[0],push.front[1],push.front[2]-360],
        rear:[push.rear[0],push.rear[1],push.rear[2]-360]},stance,ease((elapsed-rollMs)/124));
    } else if(!b.walking && this.recovery && ms-this.stoppedAt<420) {
      stance=settle(this.recovery,ms-this.stoppedAt,this.lead);
    }
    if(turning && !rolling && b.walking) stance=turningStep(stance,turning);
    this.lastStance=stance;
    const prep=b.windup;
    const targetWeight=rolling?0:high?1:Math.max(prep?.amount??0,
      a && a.kind!=='roll'?1-ease((age-(a.hold??0)-72)/(a.kind==='shock'?360:154)):0);
    // Only the displayed limbs ease into a strike. The arc and the reaction
    // still coincide with the simulation event on its first frame.
    if(rolling) this.readiness=this.rollEntry.weight*carryIn;
    else this.readiness+=(targetWeight-this.readiness)*blend(attack?29:43);
    this.raised=rolling?this.rollEntry.raised*carryIn:this.raised+((high?1:0)-this.raised)*blend(high?39:30);
    const weight=this.readiness<.003?0:this.readiness;
    if(this.combat && weight) {
      for(const key of ['arm','left','yaw','twist','lean','tilt','lift','leg'] as const) {
        const old=this.combat[key];
        m[key]=old+shortest(m[key]-old)*(held||rolling?0:blend(attack?33:42));
      }
    }
    this.combat=weight?m:undefined;
    this.last=b; this.stamp=ms; this.lastPhase=b.phase; this.lastAction=a;
    this.position={...b.player};
    this.lastParts=this.bind({ms,origin:b.player,yaw:this.heading,look:this.looking,
      turning,camera,facingOffset,rollBank:this.rollBank,
      roll:elapsed,pivot,pace:this.pace,stance,pressure,weight,high:this.raised,combat:m,fallen:b.phase==='lost'});
    return this.lastParts;
  }

  // Deterministic in-place clips for rig export and inspection. The campaign
  // samples the same keys by elapsed time and events, never locks input for 2 s.
  study(ms:number, clip:'steps'|'roll'|'glide') {
    if(ms<=(this.history[0]?.ms??-1)) this.history.length=0;
    if(clip==='glide') {
      const pace=ease(ms/165)*(1-ease((ms-930)/320));
      return this.bind({ms,origin:{x:0,z:0},yaw:0,look:0,stance:glidePose(ms,-1,true),
        weight:0,high:0,pressure:0,pivot:Infinity,roll:Infinity,pace});
    }
    const roll=clip==='roll', f=ms*24/1000;
    const stance=roll?sampleKeys(rollMotion,ms):sampleKeys(steps,f);
    const yaw=roll?0:PI*ease((f-17)/7);
    return this.bind({ms,origin:{x:0,z:0},yaw,look:0,studyPhase:f/6,stance,weight:0,high:0,pressure:0,
      pivot:roll||f<17?Infinity:(f-17)*24,roll:roll?ms:Infinity,pace:roll?1:ease(f/10)*(1-ease((f-29)/8))});
  }

  private bind(frame:Motion) {
    const {ms,origin,yaw,stance:k,roll,pivot,pace,look,weight:w,combat:m,pressure,high}=frame;
    const mesh=this.meshes, parts:Part[]=[];
    const base=pose([origin.x,0,origin.z],turn(0,yaw/D));
    const world=(x:number,y:number,z:number)=>joint(base,[x,y,z]).p;
    const mix=(a:number,b:number)=>a+(b-a)*w;
    const tuck=ease((roll-30)/60)*(1-ease((roll-135)/35));
    const t=frame.turning;
    const whirl=t?t.swing*(t.pivot.step==='bank'?.14:t.pivot.step==='cross'?.36:1)
      :ease(pivot/60)*(1-ease((pivot-122)/175));
    const glide=frame.studyPhase===undefined;
    const phase=frame.studyPhase===undefined?ms*.0053:frame.studyPhase*PI;
    const run=pace*(1-.45*w)*ease((roll-rollMs)/96)*(1-whirl);
    const sway=run*Math.cos(phase-.34)*(glide?.12:1);
    const breath=.031*Math.sin(ms*.004)*(1-pace);
    // The hip remains part of the stride throughout a running strike.
    const brace=w*(1-.97*pace)*(1-.8*whirl);
    const h=k.pelvis[1]+breath;
    const y=frame.fallen?.34:h+(.77+(m?.lift??0)-h)*brace+(t?.lift??0);
    // A moving strike rotates the shoulders without pulling the body
    // upright. Keep the projected brim low throughout the glide.
    const air=glide?pace*(1-ease(roll/65)+ease((roll-198)/42)):0;
    const pitch=frame.fallen?-83:k.spine*(1-w*(1-.84*air))+
      w*(m?.tilt??0)/D*(1-.77*air);
    const twist=w*(m?.twist??0)/D*(1-.46*air)+look*9+(t?.twist??whirl*12)+9*sway+
      (frame.facingOffset??0)/D;
    const rollLean=(frame.rollBank??0)*ease(roll/42)*(1-ease((roll-61)/117));
    const bank=w*(m?.lean??0)/D*(1-.54*air)+this.turnLean*9+(t?.bank??0)+9*tuck+rollLean+(glide?1.4:5)*run*Math.sin(phase);
    const shift=.066*sway+(t?.side??0)+.045*brace*(m?.leg??0);
    const waist=joint(base,[shift,y,k.pelvis[0]],turn(0,-9*sway+(t?.bank??0)*.32));
    const torso=joint(waist,[0,0,0],turn(pitch,twist,bank));
    const socket=joint(torso,[0,.62,0]).p;
    const brim=frame.fallen?-72:mix(k.brim,k.brim*air+(1-air)*pitch*.46)+(glide?.48:2.9)*run*Math.sin(phase-.68)+breath*33;
    const head=pose(socket,joint(base,[0,0,0],turn(brim,look*18+twist*.19,bank*(1-.52*air)*.5+11*tuck)).q);
    // Tuck the chin and tip the hat sideways on the shoulder. Its low edge
    // grazes the ground while the collar still follows the upper spine.
    if(tuck) {
      const up=offset(joint(head,[0,1,0]).p,head.p);
      // A forward roll presents the shallower axis of the elliptic brim.
      // Use a smooth support curve as it rolls from the shoulder to the back.
      const clearance=.76*Math.sqrt(Math.max(.02,1-up[1]**2))-.49*up[1]+.015;
      const envelope=.5*(socket[1]+clearance+Math.hypot(socket[1]-clearance,.10));
      head.p=world(-.21*tuck,socket[1]+(envelope-socket[1])*tuck,
        k.pelvis[0]+.61*Math.sin(pitch*D)+.12*tuck);
    }
    parts.push(part(mesh.coat,torso),part(mesh.mask,head),part(mesh.hat,joint(head,[0,.08*(1-tuck),0])));
    for(const s of [-1,1]) {
      const wrap=roll<=rollMs ? ease((roll-55)/60)*(1-ease((roll-140)/41)) : 0;
      const flare=Math.max(5,k.flare)+wrap*72+(glide?3:11)*run*Math.sin(phase-.96+s*.71)+s*6*Math.sin(ms*.005);
      parts.push(part(mesh.hem,joint(waist,[s*(.124-.04*run),.132,-.064],
        turn(mix(flare,27+Math.abs(twist)*.19)+s*4,twist*.38+s*(10+31*whirl)-this.turnLean*28+sway*8,s*8),
        Math.min(1,y+.28)*(1-wrap*.28)*(1-.21*run))));
    }

    let grip:V=[0,0,0],tip:V=[0,0,0],sleeve:V=[0,0,0];
    const soles:V[]=[],limbs:TrailSample['limbs']=[];
    const prev=this.history[0];
    const cam=frame.camera??0, fx=Math.sin(cam),fz=Math.cos(cam);
    const depth=Math.sin(ELEVATION)/Math.sin(ELEVATION-25*D)-1;
    this.plumes.length=0;
    for(const s of [-1,1]) {
      const main=s<0, foot=main?k.front:k.rear;
      const hip=joint(waist,[s*.143,0,0]).p;
      const z=foot[0]*(1-brace)-s*(.21+.19*(m?.leg??0))*brace;
      const ankle=joint(base,[s*(.191+.058*brace+.045*tuck+.052*whirl)+.25*tuck,
        foot[1]*(1-brace)+.095*brace,z],turn(foot[2]*(1-brace),s*8,0));
      const leg=main?0:1;
      const ground=ankle.p[1]<.112 && roll>rollMs && !frame.fallen && frame.camera!==undefined;
      if(ankle.p[1]>.19 || roll<=rollMs || frame.fallen) this.plants[leg]=undefined;
      else if(ground || this.plants[leg]) {
        // Undo the display scale and the 25 degree view correction while
        // anchoring the ankle so that camera depth and lateral steps agree.
        const plant=this.plants[leg]??={x:origin.x,z:origin.z,at:ms,yaw,anchor:[...ankle.p],lock:1};
        if(plant.at<ms) {
          const anchor=plant.anchor;
          const dx=origin.x-plant.x,dz=origin.z-plant.z;
          const along=(dx*fx+dz*fz)*depth;
          const x=anchor[0]+dx-(dx+along*fx)/figureScale;
          const z=anchor[2]+dz-(dz+along*fz)/figureScale;
          const reach=Math.hypot(x-hip[0],z-hip[2]);
          // Ease out before the leg is fully stretched. Once released, a
          // second change of direction cannot pull it back to the old mark.
          const lock=plant.lock=Math.min(plant.lock,1-ease((reach-.38)/.49),
            1-ease((Math.abs(shortest(yaw-plant.yaw))-.21)/.94),
            1-ease((ms-plant.at-25)/76),1-ease((ankle.p[1]-.112)/.078));
          ankle.p[0]+=(x-ankle.p[0])*lock;
          ankle.p[2]+=(z-ankle.p[2])*lock;
          ankle.q=turn(foot[2]*(1-brace), (yaw+shortest(plant.yaw-yaw)*lock)/D+s*8);
        }
      }
      const kneeDir=(roll<=rollMs ? k.spine*.92*ease(roll/74):0)*D;
      const pole=offset(world(s*(.18+.16*whirl),-Math.sin(kneeDir),Math.cos(kneeDir)),base.p);
      const knee=hinge(hip,ankle.p,pole,.428);
      soles.push([ankle.p[0],0,ankle.p[2]]);
      const free=ease((ankle.p[1]-.10)/.28);
      // The pigmented core tapers from hip to heel. A soft brush stroke
      // below the rig completes the airborne leg in the battlefield view.
      const mist=glide?ease((-foot[0]-.28)/.52)*ease((foot[1]-.12)/.185)*
        (1-ease(roll/50)*(1-ease((roll-205)/68))):0;
      const width=1-.32*free+.06*(1-free);
      const veil=pose(hip,turn(3*Math.sin(phase-.8),yaw/D+s*6,s*4));
      veil.s=[mist+.001,mist+.001,.001+mist*(1+.065*Math.sin(phase))];
      this.plumes.push(part(this.pigment,veil));
      ankle.s=mul([1-.27*free,1-.20*free,1-.23*free],1-.975*mist);
      parts.push(part(mesh.thigh,between(hip,knee,(1-.16*free)*(1-.41*mist))),
        part(mesh.shin,between(knee,ankle.p,width*(1-.94*mist))),part(mesh.foot,ankle));

      const shoulder=joint(torso,[s*.273,.497,0]).p;
      const target=main?k.grip:k.palm;
      const lean=main?-(m?.arm??0):-(m?.left??0);
      const angle=main ? -1.23+(m?.yaw??0) : .99+lean*.41;
      const reach=.28+clamp(lean,0,1.6)*.16;
      const wrist=(13-24*lean)*(1-high)-48*high;
      const active=joint(torso,[s*.29+Math.sin(angle)*reach,.048+lean*(.34+.14*high),
        reach*Math.cos(angle)+.1]);
      const side=s*(.295+.23*whirl+.16*tuck);
      const follow=main && t?.pivot.step==='carry'?t.swing*(t.pivot.hit?.28:.41):0;
      const swing=pace*ease((roll-200)/40)*(1-whirl)*(glide?.23:1);
      const rest=world(side-(t?.pivot.sign??0)*follow,frame.fallen?.18:Math.max(.08,target[1]-(main?0:.26*swing)),
        target[0]+(main?-.045:.095)*swing);
      const handWeight=w*(1-.55*follow);
      const restAngle=-147-18*pace+12*sway;
      const followYaw=angle/D+twist-restAngle;
      let handYaw=restAngle+(followYaw-(this.side<0?360:0))*handWeight;
      if(main && frame.camera!==undefined) {
        // Limit local angular velocity on a change of attack side.
        if(prev && (roll>rollMs || roll<100) && this.handAngle!==undefined) {
          const dt=ms-prev.ms;
          const delta=shortest((handYaw-this.handAngle)*D)/D;
          handYaw=this.handAngle+clamp(delta*(1-Math.exp(-dt/32)),-dt*1.38,dt*1.38);
        }
        this.handAngle=handYaw;
      }
      let targetHand=add(rest,mul(offset(active.p,rest),handWeight));
      if(prev && frame.camera!==undefined && (roll>rollMs || roll<55)) {
        const old=prev.limbs[leg].arm[2];
        const start:V=[old[0]+origin.x-prev.origin.x,old[1],old[2]+origin.z-prev.origin.z];
        const lag=Math.exp(-(ms-prev.ms)/18)*(1-ease(roll/55)+ease((roll-rollMs)/70));
        targetHand=add(targetHand,mul(offset(start,targetHand),lag));
      }
      const hand=pose(targetHand,joint(base,[0,0,0],
        turn(mix(k.edge,wrist),main?handYaw:0)).q);
      const elbow=hinge(shoulder,hand.p,offset(world(s*.47,-.62,-.49),base.p),.36);
      const spread=.055*pace+.19*pressure+.14*whirl;
      limbs.push({arm:[shoulder,elbow,hand.p],leg:[hip,knee,ankle.p],free,mist});
      parts.push(part(mesh.sleeve,between(shoulder,elbow,1+spread)),part(mesh.cuff,between(elbow,hand.p,1-.42*spread)),
        part(main?mesh.fist:mesh.palm,hand));
      if(main) {
        parts.push(part(mesh.edge,hand));
        grip=hand.p; tip=joint(hand,[.16,0,1.42]).p; sleeve=elbow;
      }
    }
    const knot=joint(torso,[.12,.62,-.221]).p;
    const settled=frame.camera!==undefined && !this.moving && this.recovery &&
      ms>=this.stoppedAt+120 && prev && prev.ms<this.stoppedAt+120 && roll>rollMs;
    const stamp=settled || roll>=200 && roll<=rollMs && (!prev || prev.roll<200)
      || pivot>=243 && pivot<355 && (!prev || prev.pivot<243);
    const now:TrailSample={ms,origin:{...origin},knot,grip,tip,waist:waist.p,soles,sleeve,pressure,pace,roll,pivot,
      brim:joint(head,[0,.56,0]).p,back:joint(torso,[0,.41,-.19]).p,
      yaw:yaw+twist*D*.68,limbs,turn:t,contact:stamp?soles[(settled?this.lead===1:t?.pivot.support===-1)?1:0]:undefined,tails:[]};
    if(prev?.ms===ms) this.history.shift();
    this.history.unshift(now);
    while(ms-this.history[this.history.length-1].ms>360 || this.history.length>40) this.history.pop();
    now.tails=scarf(now,this.history,k.silk+pressure*.3);
    return parts;
  }
}
