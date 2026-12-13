import { Ink, add, mul, pose, joint, part, turn, between, D } from '../enemy-atlas/assets/Atlas/Ink.ts';
import type { V, Part } from '../enemy-atlas/assets/Atlas/Ink.ts';
import type { CourtyardBattle } from './battle.ts';
import { clamp } from './field.ts';
import type { Point } from './field.ts';
import { heroPose } from './pose.ts';

const PI = Math.PI;
const shortest = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (n: number) => { const t = clamp(n,0,1); return t*t*(3-2*t); };
const bearing = (f: Point) => Math.atan2(f.x, f.z);

// Colours live in the vertex stream, so cloth, bamboo and lacquer share one unlit material.
function dye(m: Ink, rgb: number, paint: () => void) {
  const first = m.colors.length;
  paint();
  for (let i=first; i<m.colors.length; i+=4) {
    m.colors[i] *= (rgb >> 16) / 255;
    m.colors[i+1] *= ((rgb >> 8) & 255) / 255;
    m.colors[i+2] *= (rgb & 255) / 255;
  }
}

function tailoring() {
  const hat = new Ink(), robe = new Ink(), sash = new Ink(), sleeve = new Ink();
  const cuff = new Ink(), thigh = new Ink(), shin = new Ink(), foot = new Ink(), blade = new Ink();
  const rice = 0xfff3d2, gold = 0xffb950, red = 0xff2c18, indigo = 0x617989;
  // Straw ribs are laid on the crown, with two split reeds at the rim.
  hat.oval([0,0.14,0],0.205,0.25,0.19,29);
  dye(hat,rice,()=>hat.oval([0,0.14,0.11],0.16,0.16,0.12,214));
  hat.loft([[0.03,0.19,0.23],[0.16,0.18,0.24],[0.2,0.18,0.22]],24);
  hat.loft([[0.27,0,0],[0.3,0.54,0.53],[0.335,0.54,0.53],[0.59,0,0]],16,48);
  dye(hat,0xffd579,()=>{
    hat.loft([[0.33,0.525,0.518],[0.41,0.4,0.39],[0.584,0.06,0.06]],165,48,0.08);
    for(let i=0;i<32;i++) {
      const a = i*PI/16, x=Math.cos(a), z=Math.sin(a);
      hat.stroke([[0.05*x,0.59,0.05*z],[0.38*x,0.423,0.38*z],[0.516*x,0.34,0.51*z]],
        [0.005,0.011,0.003],i%4===0 ? 255:98,4);
    }
    hat.loft([[0.32,0.541,0.532],[0.334,0.541,0.532]],228,48);
  });
  hat.loft([[0.55,0.15,0.15],[0.6,0.086,0.086],[0.625,0,0]],23);
  dye(hat,red,()=>hat.loft([[0.527,0.182,0.182],[0.558,0.14,0.14]],230));
  dye(robe,indigo,()=>robe.loft([[-0.33,0.41,0.33],[-0.05,0.26,0.22],[0.15,0.22,0.18],
    [0.48,0.34,0.215],[0.57,0.31,0.18],[0.63,0.15,0.14]],83,26,0.17));
  dye(robe,rice,()=>{
    for(const s of [-1,1]) {
      robe.stroke([[s*0.11,0.63,0.12],[s*0.13,0.52,0.2],[-s*0.12,0.25,0.2]],
        [0.065,0.045,0.017],238);
      robe.quad([s*0.125,0.56,-0.176],[s*0.26,0.54,-0.12],[s*0.05,0.21,-0.2],[0,0.18,-0.203],229,144);
    }
  });
  robe.loft([[0.045,0.27,0.235],[0.16,0.252,0.21]],14);
  dye(robe,gold,()=>robe.loft([[0.105,0.269,0.236],[0.131,0.26,0.23]],237));
  dye(robe,red,()=>{
    robe.loft([[0.544,0.25,0.22],[0.65,0.28,0.24],[0.716,0.18,0.2]],255);
    robe.oval([0.12,0.61,-0.21],0.17,0.14,0.13,250);
  });
  // A separately hinged split coat. Alternating hems expose the planted foot.
  dye(sash,indigo,()=>{
    for(let i=0;i<11;i++) {
      const a=(i-5)*0.29;
      const panel=(t:number,r:number,h:number):V=>[Math.sin(t)*r,h,-Math.cos(t)*r];
      const h=-0.64-0.12*Math.cos(a*4)-0.12*(i%2);
      sash.quad(panel(a-0.17,0.235,0),panel(a+0.17,0.235,0),
        panel(a+0.14,0.59,h+0.08),panel(a-0.13,0.65,h),i%2?100:66,25);
      sash.stroke([panel(a,0.24,0),panel(a,0.46,-0.42),panel(a,0.63,h)],[0.012,0.018,0.002],170,4);
    }
  });
  dye(sleeve,rice,()=>sleeve.loft([[0,0.115,0.1],[0.24,0.185,0.18],[0.83,0.148,0.16],[1,0.13,0.118]],232,14,0.08));
  sleeve.loft([[0,0.14,0.13],[0.22,0.17,0.17]],30,14);
  cuff.loft([[0,0.145,0.135],[0.45,0.115,0.109],[0.83,0.08,0.08],[1,0.098,0.09]],43,12);
  dye(cuff,gold,()=>cuff.loft([[0.64,0.103,0.1],[0.72,0.102,0.098]],232,12));
  thigh.loft([[0,0.15,0.14],[0.74,0.16,0.144],[1,0.105,0.106]],35,14);
  shin.loft([[0,0.116,0.117],[0.39,0.129,0.128],[1,0.08,0.084]],55,12);
  dye(shin,rice,()=>shin.loft([[0.6,0.12,0.12],[0.84,0.101,0.1]],185,12));
  foot.oval([0,0,0.07],0.12,0.105,0.21,18);
  blade.stroke([[0,0,-0.28],[0,0,0.16]],0.045,20);
  dye(blade,gold,()=>blade.oval([0,0,0.13],0.162,0.085,0.052,255));
  // Folded edge with a dark spine and a bright bevel, still readable edge-on.
  for(const s of [-1,1]) {
    blade.quad([-0.068,0,0.16],[0,s*0.04,0.16],[0.046,s*0.026,1.18],[0.16,0,1.42],25,45);
    blade.quad([0,s*0.04,0.16],[0.077,0,0.16],[0.151,0,1.15],[0.16,0,1.42],255,226);
  }
  blade.stroke([[-0.064,0,0.16],[-0.028,0,1.02],[0.16,0,1.42]],[0.03,0.036,0.003],10);
  return {hat,robe,sash,sleeve,cuff,thigh,shin,foot,blade};
}

export interface TrailSample { ms:number; knot:V; grip:V; tip:V; yaw:number; pressure:number }
export class Wayfarer {
  private meshes = tailoring();
  private last?: CourtyardBattle;
  private lastAction?: CourtyardBattle['action'];
  private lastPhase?: CourtyardBattle['phase'];
  private lastParts: Part[] = [];
  private stamp = -1;
  private position: Point = {x:0,z:0};
  private heading = 0;
  private pace = 0;
  private stride = 0;
  private pose?: ReturnType<typeof heroPose>;
  readonly history: TrailSample[] = [];

  sample(b: CourtyardBattle, swipe?: Point) {
    // Repaint on pause or camera turns without integrating the joints twice.
    if(this.last===b && this.stamp===b.ms && this.lastAction===b.action && this.lastPhase===b.phase)
      return this.lastParts;
    const m = heroPose(b,swipe), a=b.action, ms=b.ms;
    const age = a ? ms-a.at : Infinity;
    const dt=ms-this.stamp;
    const step=Math.hypot(b.player.x-this.position.x,b.player.z-this.position.z);
    const reset=b!==this.last || dt<0 || dt>160 || step>2.1;
    const rolling = a?.kind==='roll' && age<240;
    const attack = a && !['roll','hit'].includes(a.kind) && age<=(a.hold??0)+100;
    if(reset) {
      this.history.length=0;
      this.pose=undefined;
      this.stride=this.pace=0;
      this.heading=bearing(m.facing);
    }
    const contact=attack && a!==this.lastAction;
    const held=attack && !contact && age<(a.hold??0);
    const diff=shortest(bearing(m.facing)-this.heading);
    // Head leads, hips follow the shortest turn. Retain the hit clock even on a reversal.
    const blend=(tau:number)=>1-Math.exp(-Math.max(contact?20:0,dt)/tau);
    if(!held) this.heading+=diff*(contact?0.84:blend(attack || swipe ? 31:66));
    this.pace+=((b.walking?1:0)-this.pace)*blend(54);
    if(!reset && b.walking) this.stride+=step*3.42;
    const gait=Math.sin(this.stride)*this.pace;
    if(this.pose && !rolling && b.phase!=='lost') {
      for(const key of ['tilt','lean','leg','left','arm','yaw','twist','lift','cloth'] as const) {
        const old=this.pose[key];
        const weight=held ? 0 : contact ? 0.94 : blend(attack?18:key==='cloth'?88:42);
        m[key]=shortest(old+shortest(m[key]-old)*weight);
      }
    }
    this.lastAction=a; this.lastPhase=b.phase;
    this.last=b; this.stamp=ms; this.position={...b.player}; this.pose=m;
    const out:Part[]=[], mesh=this.meshes;
    const t=ms*0.001;
    const turnLean=clamp(diff,-1,1)*(attack?0.02:0.16);
    const dip=rolling ? 0 : 0.036*Math.abs(gait)+0.018*Math.sin(3.6*t);
    const root=pose([b.player.x,0.93+(rolling?0.36:1)*m.lift+dip,b.player.z],
      turn(rolling || b.phase==='lost'?m.tilt/D:0,this.heading/D,0));
    const torso=joint(root,[0,0,0],turn(rolling || b.phase==='lost'?0:m.tilt/D,m.twist/D,(m.lean+turnLean)/D));
    const head=joint(torso,[0,0.65,0],turn(rolling ? 12 : -m.tilt*19+4,clamp(diff,-1,1)*29-m.twist*33,-m.lean*23));
    out.push(part(mesh.robe,torso),part(mesh.hat,head),
      part(mesh.sash,joint(root,[0,0.092,0],turn(13+27*this.pace+13*m.cloth,m.twist*27,-14*turnLean))));
    let grip:V=[0,0,0], tip:V=[0,0,0];
    for(const s of [-1,1]) {
      const fold=rolling?Math.sin(PI*age/240):0;
      const swing=gait*s, rise=Math.max(0,Math.cos(this.stride)*s)*this.pace;
      const hip=joint(root,[s*0.147,0,0]);
      const heel=joint(root,[s*(0.19+0.084*Math.abs(m.lean)), -0.831-dip-(rolling?0:m.lift)+0.26*rise+0.5*fold,
        0.13*s-0.43*swing-0.18*s*m.leg-0.13*fold],turn(-rise*32,s*11));
      const knee=joint(root,[s*0.202,-0.4+rise*0.16+fold*0.28,0.135-0.22*swing+0.16*rise+0.26*fold]);
      out.push(part(mesh.thigh,between(hip.p,knee.p)),part(mesh.shin,between(knee.p,heel.p)),part(mesh.foot,heel));
      const main=s<0;
      const shoulder=joint(torso,[s*0.279,0.51,0]);
      const reach=main?-m.arm:-m.left;
      const angle=main ? -1.23+m.yaw : 0.99-m.left*0.41;
      const across=Math.sin(angle), forward=Math.cos(angle);
      const extension=0.28+clamp(reach,0,1.6)*0.16;
      const high=b.chargeAt!==null || !!swipe;
      const hand=joint(torso,[s*0.29+across*extension,0.048+reach*(high?0.48:0.34)+fold*0.18,
        extension*forward+0.1+0.2*s*gait],turn(main?(high?-48:13+17*this.pace-24*reach):0,angle/D,0));
      const mid=mul(add(shoulder.p,hand.p),0.5);
      const elbow=add(mid,mul(add(joint(torso,[s*0.146,-0.117,-0.156]).p,mul(torso.p,-1)),1-fold*0.48));
      out.push(part(mesh.sleeve,between(shoulder.p,elbow)),part(mesh.cuff,between(elbow,hand.p)));
      if(main) {
        out.push(part(mesh.blade,hand));
        grip=hand.p; tip=joint(hand,[0.16,0,1.42]).p;
      }
    }
    const knot=joint(torso,[0.12,0.62,-0.221]).p;
    const pressure=a && a.kind!=='hit' && a.kind!=='roll'?1-ease((age-(a.hold??0)-100)/110):0;
    if(this.history[0]?.ms===ms) this.history.shift();
    this.history.unshift({ms,knot,tip,grip,yaw:this.heading+m.twist*0.68,pressure});
    while(ms-this.history[this.history.length-1].ms>360 || this.history.length>40) this.history.pop();
    this.lastParts=out;
    return out;
  }
}
