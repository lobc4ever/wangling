import { add, mul, pose, joint, part, turn, between, D, cross, rotate, product } from '../enemy-atlas/assets/Atlas/Ink.ts';
import type { V, Part } from '../enemy-atlas/assets/Atlas/Ink.ts';
import type { CourtyardBattle } from './battle.ts';
import { clamp } from './field.ts';
import type { Point } from './field.ts';
import { heroPose } from './pose.ts';
import { bleedOf, cutCloth } from './wayfarer-mesh.ts';
import { blend as blendPose, footwork, rollMs, rollMotion, sampleKeys, steps, strideLength } from './footwork.ts';
import type { Stance } from './footwork.ts';

const PI = Math.PI;
const shortest = (a: number) => Math.atan2(Math.sin(a),Math.cos(a));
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
      const wave=now.ms*.009-u*8.4+side*1.08;
      const fall=clamp(-lift*1.6,0,1);
      // Integrate tangent vectors rather than chasing delayed positions. A
      // target behind the previous joint cannot flip a link through 180°.
      const sideWind=(side?.11:-.1)+.74*fall+.31*Math.sin(wave);
      const bend=yaw+sideWind;
      const prev=bones[i-1], lag=offset(anchor,now.knot);
      const rise=lift*(side?.28:.61)-side*.14-.34*fall+.63*Math.cos(wave)+.22*Math.sin(4*u);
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
  stride:number; stance:Stance; pressure:number; weight:number; high:number; combat?:Combat; fallen?:boolean;
}

export class Wayfarer {
  private meshes=cutCloth();
  private last?: CourtyardBattle;
  private lastAction?: CourtyardBattle['action'];
  private lastPhase?: CourtyardBattle['phase'];
  private lastParts:Part[]=[];
  private stamp=-1;
  private position:Point={x:0,z:0};
  private heading=0;
  private direction=0;
  private pace=0;
  private distance=0;
  private movedAt=-Infinity;
  private pivotAt=-Infinity;
  private stoppedAt=-Infinity;
  private rollAt=-Infinity;
  private moving=false;
  private combat?:Combat;
  private recovery?:Stance;
  private rollingFrom?:Stance;
  private lastStance?:Stance;
  private looking=0;
  private readiness=0;
  private raised=0;
  private turnLean=0;
  private rollHeading=0;
  readonly history:TrailSample[]=[];

  sample(b:CourtyardBattle, swipe?:Point) {
    const ms=b.ms, a=b.action;
    if(this.last===b && this.stamp===ms && this.lastAction===a && this.lastPhase===b.phase)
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
      this.distance=this.pace=this.looking=this.readiness=this.turnLean=this.raised=0;
      this.lastStance=this.rollingFrom=this.recovery=undefined;
      this.moving=false;
      this.heading=target;
      this.direction=direction;
      this.rollAt=this.pivotAt=this.stoppedAt=this.movedAt=-Infinity;
    }
    if(b.rollStart!==undefined) this.rollAt=b.rollStart;
    else if(a?.kind==='roll') this.rollAt=a.at;
    const elapsed=ms-this.rollAt;
    const rolling=elapsed<rollMs;
    const high=b.chargeAt!==null || !!swipe;
    const strike=a && a.kind!=='roll' && a.kind!=='hit';
    const pressure=strike ? 1-ease((age-(a.hold??0)-100)/110) : 0;
    const attack=!!strike && age<=(a.hold??0)+100;
    const contact=attack && this.lastAction!==a;
    const held=attack && !contact && age<(a.hold??0);
    const blend=(tau:number)=>1-Math.exp(-dt/tau);
    const diff=shortest(target-this.heading);
    if(rolling && (reset || this.history[0]?.roll>=rollMs)) {
      this.rollingFrom=reset?undefined:this.lastStance;
      this.rollHeading=this.heading;
    }
    if(rolling) this.heading=elapsed>=55?target:
      this.rollHeading+shortest(target-this.rollHeading)*ease(elapsed/55);
    else if(!held) this.heading+=diff*blend(attack||high ? 23:68);
    this.looking+=((rolling?0:clamp(diff,-1,1))-this.looking)*blend(38);
    this.turnLean+=(this.looking-this.turnLean)*blend(72);
    if(rolling) this.looking=this.turnLean=0;
    if(rolling || (elapsed===rollMs && !high && !attack)) {
      // Reset the leading leg at the push-off, including a skipped 240 ms frame.
      this.movedAt=this.pivotAt=-Infinity;
      this.moving=true;
      this.pace=1;
      this.distance=strideLength*1.65;
    } else {
      if(this.moving && b.walking && Math.abs(shortest(direction-this.direction))>1.28 && !attack)
        this.pivotAt=ms;
      if(b.walking && !this.moving) {
        this.movedAt=ms;
        this.distance=0;
      }
      if(!b.walking && this.moving) {
        this.stoppedAt=ms;
        this.recovery=this.lastStance;
      }
      this.moving=b.walking;
      if(b.walking && !reset) this.distance+=distance;
      this.pace+=((b.walking?1:0)-this.pace)*blend(b.walking?36:52);
    }
    this.direction=direction;
    const pivot=ms-this.pivotAt;
    let stance=footwork(this.distance,this.pace,ms-this.movedAt,pivot,ms-this.stoppedAt);
    if(rolling) {
      stance=sampleKeys(rollMotion,elapsed);
      if(this.rollingFrom && elapsed<40) stance=blendPose(this.rollingFrom,stance,ease(elapsed/40));
    } else if(elapsed<rollMs+84 && !attack && !high) {
      const push=rollMotion[rollMotion.length-1];
      // Continue in the landing revolution. Mixing 399° into 39° backwards
      // would spin the torso an extra turn in the first running step.
      stance=blendPose({...push,spine:push.spine-360,brim:push.brim-360,
        front:[push.front[0],push.front[1],push.front[2]-360],
        rear:[push.rear[0],push.rear[1],push.rear[2]-360]},stance,ease((elapsed-rollMs)/84));
    } else if(!b.walking && this.recovery && ms-this.stoppedAt<130) {
      stance=blendPose(this.recovery,stance,ease((ms-this.stoppedAt)/130));
    }
    this.lastStance=stance;
    const prep=b.windup;
    const targetWeight=rolling?0:high?1:Math.max(prep?.amount??0,
      a && a.kind!=='roll'?1-ease((age-(a.hold??0)-72)/(a.kind==='shock'?360:154)):0);
    // Only the displayed limbs ease into a strike. The arc and the reaction
    // still coincide with the simulation event on its first frame.
    if(rolling) this.readiness=0;
    else this.readiness+=(targetWeight-this.readiness)*blend(attack?19:34);
    this.raised=rolling?0:this.raised+((high?1:0)-this.raised)*blend(high?39:30);
    const weight=this.readiness<.003?0:this.readiness;
    if(this.combat && weight && !rolling) {
      for(const key of ['arm','left','yaw','twist','lean','tilt','lift','leg'] as const) {
        const old=this.combat[key];
        m[key]=old+shortest(m[key]-old)*(held?0:blend(attack?20:35));
      }
    }
    this.combat=weight?m:undefined;
    this.last=b; this.stamp=ms; this.lastPhase=b.phase; this.lastAction=a;
    this.position={...b.player};
    this.lastParts=this.bind({ms,origin:b.player,yaw:this.heading,look:this.looking,
      stride:this.distance/strideLength,
      roll:elapsed,pivot,pace:this.pace,stance,pressure,weight,high:this.raised,combat:m,fallen:b.phase==='lost'});
    return this.lastParts;
  }

  // Deterministic in-place clips for rig export and inspection. The campaign
  // samples the same keys by distance and events, never locks input for 2 s.
  study(ms:number, clip:'steps'|'roll') {
    if(ms<=(this.history[0]?.ms??-1)) this.history.length=0;
    const roll=clip==='roll', f=ms*24/1000;
    const stance=roll?sampleKeys(rollMotion,ms):sampleKeys(steps,f);
    const yaw=roll?0:PI*ease((f-17)/7);
    return this.bind({ms,origin:{x:0,z:0},yaw,look:0,stride:f/6,stance,weight:0,high:0,pressure:0,
      pivot:roll||f<17?Infinity:(f-17)*24,roll:roll?ms:Infinity,pace:roll?1:ease(f/10)*(1-ease((f-29)/8))});
  }

  private bind(frame:Motion) {
    const {ms,origin,yaw,stance:k,roll,pivot,pace,look,weight:w,combat:m,pressure,high}=frame;
    const mesh=this.meshes, parts:Part[]=[];
    const base=pose([origin.x,0,origin.z],turn(0,yaw/D));
    const world=(x:number,y:number,z:number)=>joint(base,[x,y,z]).p;
    const mix=(a:number,b:number)=>a+(b-a)*w;
    const tuck=ease((roll-30)/60)*(1-ease((roll-135)/35));
    const whirl=ease(pivot/60)*(1-ease((pivot-122)/175));
    const phase=frame.stride*PI;
    const run=pace*(1-w)*ease((roll-rollMs)/96)*(1-whirl)*(1-ease((pivot-60)/35)*(1-ease((pivot-292)/94)));
    const sway=run*Math.cos(phase-.34);
    const breath=.031*Math.sin(ms*.004)*(1-pace);
    const y=frame.fallen?.34:mix(k.pelvis[1]+breath,.83+(m?.lift??0));
    const pitch=frame.fallen?-83:mix(k.spine,(m?.tilt??0)/D);
    const twist=w*(m?.twist??0)/D+look*17+whirl*12+13*sway;
    const bank=w*(m?.lean??0)/D+this.turnLean*15+9*tuck+5.6*run*Math.sin(phase);
    const waist=joint(base,[.051*sway,y,k.pelvis[0]]);
    const torso=joint(waist,[0,0,0],turn(pitch,twist,bank));
    const socket=joint(torso,[0,.62,0]).p;
    const brim=frame.fallen?-72:mix(k.brim,pitch*.46)+2.9*run*Math.sin(phase-.68)+breath*33;
    const head=pose(socket,joint(base,[0,0,0],turn(brim,look*24+twist*.28,bank*.5+11*tuck)).q);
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
      const flare=Math.max(5,k.flare)+wrap*72+11*run*Math.sin(phase-.96+s*.71)+s*6*Math.sin(ms*.005);
      parts.push(part(mesh.hem,joint(waist,[s*.14,.115,-.044],
        turn(mix(flare,26+Math.abs(twist)*.23)+s*4,twist*.42+s*(13+61*whirl)-this.turnLean*36+sway*10,s*9),
        Math.min(1,y+.28)*(1-wrap*.28))));
    }

    let grip:V=[0,0,0],tip:V=[0,0,0],sleeve:V=[0,0,0];
    const soles:V[]=[];
    for(const s of [-1,1]) {
      const main=s<0, foot=main?k.front:k.rear;
      const hip=joint(waist,[s*.143,0,0]).p;
      const plant=w*(1-pace*.47);
      const z=foot[0]*(1-plant)-s*(.15+.47*(m?.leg??0))*plant;
      const ankle=joint(base,[s*(.17+.104*w+.045*tuck)+.25*tuck,foot[1]*(1-plant)+.095*plant,z],
        turn(mix(foot[2],0),s*8,0));
      const kneeDir=(roll<=rollMs ? k.spine*.92*ease(roll/74):0)*D;
      const pole=offset(world(s*.14,-Math.sin(kneeDir),Math.cos(kneeDir)),base.p);
      const knee=hinge(hip,ankle.p,pole,.428);
      soles.push(world(s*.17,0,z));
      parts.push(part(mesh.thigh,between(hip,knee)),part(mesh.shin,between(knee,ankle.p)),part(mesh.foot,ankle));

      const shoulder=joint(torso,[s*.273,.497,0]).p;
      const target=main?k.grip:k.palm;
      const lean=main?-(m?.arm??0):-(m?.left??0);
      const angle=main ? -1.23+(m?.yaw??0) : .99+lean*.41;
      const reach=.28+clamp(lean,0,1.6)*.16;
      const wrist=(13-24*lean)*(1-high)-48*high;
      const active=joint(torso,[s*.29+Math.sin(angle)*reach,.048+lean*(.34+.14*high),
        reach*Math.cos(angle)+.1]);
      const side=s*(.25+.16*whirl+.16*tuck);
      const swing=pace*ease((roll-200)/40)*(1-whirl);
      const rest=world(side,frame.fallen?.18:Math.max(.08,target[1]-(main?0:.26*swing)),
        target[0]+(main?-.045:.095)*swing);
      const hand=pose(add(rest,mul(offset(active.p,rest),w)),joint(base,[0,0,0],
        turn(mix(k.edge,wrist),main?mix(-147-18*pace+12*sway,angle/D+twist):0)).q);
      const elbow=hinge(shoulder,hand.p,offset(world(s*.47,-.62,-.49),base.p),.36);
      parts.push(part(mesh.sleeve,between(shoulder,elbow)),part(mesh.cuff,between(elbow,hand.p)),
        part(main?mesh.fist:mesh.palm,hand));
      if(main) {
        parts.push(part(mesh.edge,hand));
        grip=hand.p; tip=joint(hand,[.16,0,1.42]).p; sleeve=elbow;
      }
    }
    const knot=joint(torso,[.12,.62,-.221]).p;
    const prev=this.history[0];
    const stamp=roll>=200 && roll<=rollMs && (!prev || prev.roll<200)
      || pivot>=288 && pivot<410 && (!prev || prev.pivot<288);
    const now:TrailSample={ms,origin:{...origin},knot,grip,tip,waist:waist.p,soles,sleeve,pressure,pace,roll,pivot,
      brim:joint(head,[0,.56,0]).p,back:joint(torso,[0,.41,-.19]).p,
      yaw:yaw+twist*D*.68,contact:stamp?soles[0]:undefined,tails:[]};
    if(prev?.ms===ms) this.history.shift();
    this.history.unshift(now);
    while(ms-this.history[this.history.length-1].ms>360 || this.history.length>40) this.history.pop();
    now.tails=scarf(now,this.history,k.silk+pressure*.3);
    return parts;
  }
}
