import { clamp } from './field.ts';
import type { Effect } from './battle.ts';
import { blend, sampleKeys, steps } from './footwork.ts';
import type { Stance } from './footwork.ts';

const smooth=(x:number)=>{const t=clamp(x,0,1);return t*t*(3-2*t);};
export const shortTurn=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a));
const tau=Math.PI*2;
const endings={auto:205,crescent:290,charge:330,execute:320,shock:470};
export function strokeAge(a:Effect|undefined,ms:number) {
  if(!a || !Object.prototype.hasOwnProperty.call(endings,a.kind)) return Infinity;
  const length=a.kind==='auto' && a.beat===2?265:endings[a.kind as keyof typeof endings];
  return Math.max(0,ms-a.at-(a.hold??0))/length;
}

type Step='bank'|'push'|'carry'|'cross';
interface Pivot {
  step:Step; at:number; duration:number; angle:number; yaw:number; sign:number;
  support:number; from:Stance; hit:boolean;
}
export interface Transfer {
  pivot:Pivot; u:number; load:number; swing:number; land:number;
  yaw:number; bank:number; twist:number; side:number; lift:number;
}

// Store the actual outgoing pose. A second tap can interrupt any part of
// the turn, including the first few frames of a successful strike.
export function pivotFrom(ms:number,heading:number,direction:number,change:number,
                          from:Stance,a:Effect|undefined,side:number):Pivot {
  const t=strokeAge(a,ms);
  const step:Step=Math.abs(change)<1.16?'bank':t<.44?'carry':t<1.13?'cross':'push';
  const support=from.front[1]<=from.rear[1]?-1:1;
  let angle=shortTurn(direction-heading);
  // Opposite headings have two equally short arcs. Use the loaded leg or
  // the direction of the outgoing arm instead of an unstable sign of pi.
  if(Math.abs(angle)>2.94 && Math.sign(angle)!==(t<1.13?side:-support)) angle-=Math.sign(angle)*tau;
  const hit=!!a?.contacts?.length;
  const duration=step==='bank'?132:step==='carry'?(hit?282:307):step==='cross'?186:254;
  return {step,at:ms,duration,angle,yaw:heading,sign:Math.sign(angle)||support,support,from,hit};
}
export type Turn = ReturnType<typeof pivotFrom>;

export function transfer(p:Pivot|undefined,ms:number):Transfer|undefined {
  if(!p || ms-p.at>=p.duration) return;
  const u=(ms-p.at)/p.duration, carry=p.step==='carry', cross=p.step==='cross', bank=p.step==='bank';
  const intensity=Math.min(1,Math.abs(p.angle)/1.65);
  const load=smooth(u/.20)*(1-smooth((u-.23)/.32));
  const swing=smooth(u/.38)*(1-smooth((u-.46)/.54));
  const land=smooth((u-.52)/.23)*(1-smooth((u-.75)/.25));
  const yaw=p.yaw+p.angle*smooth(u/(cross?.76:bank?.9:.83));
  return {pivot:p,u,load,swing,land,yaw,
    bank:p.sign*intensity*(bank?20:cross?10:carry?15:12)*swing,
    twist:-p.sign*intensity*((carry?55:cross?14:bank?9:30)*swing-12*land),
    side:p.support*((bank?.03:.115)*load-.066*land),
    lift:(bank?-.04*swing:cross?-.135*swing:carry?-.09*load+.025*swing:
      -.16*load+.125*swing-.085*land)};
}

export function turningStep(gait:Stance,t:Transfer):Stance {
  const {pivot:p,u,load,swing,land}=t;
  if(p.step==='bank') return gait;
  const carry=p.step==='carry', cross=p.step==='cross';
  // Planted foot travels behind the hip before leaving the ground. The
  // free foot opens out, takes the load, and feeds the next running step.
  const shift=smooth((u-.08)/.61), recovery=smooth((u-.50)/.46);
  const support:Stance['front']=[.19-.72*shift,.095+.31*recovery,36*recovery];
  const free:Stance['front']=[-.35+.86*shift,.095+(cross?.19:carry?.31:.48)*swing*(1-land),-14*swing];
  const k=sampleKeys(steps,carry?19+u*10:cross?30+u*3:17+u*12);
  k.front=p.support===-1?support:free;
  k.rear=p.support===1?support:free;
  k.pelvis=[-.06*load+.06*land,.76+.035*swing];
  k.spine=carry?23-12*swing+14*land:cross?37+8*load:34+7*load-23*swing+9*land;
  k.brim=k.spine*.29-9*swing;
  k.flare=33+(carry?48:cross?15:29)*swing;
  if(carry) {
    k.grip=[.54-.93*shift,1.04+.36*swing];
    k.palm=[-.38+.96*shift,.89+.22*land];
    k.edge=22-39*swing;
  } else if(cross) {
    k.grip=[-.14-.29*shift,.68+.23*land];
    k.palm=[.37+.2*land,.78+.19*swing];
    k.edge=34;
  } else {
    k.grip=[-.42-.25*swing,1+.45*swing];
    k.palm=[.71-.38*swing,1+.31*swing-.38*land];
    k.edge=19-24*swing;
  }
  const entered=blend(p.from,k,smooth(u/.26));
  return blend(entered,gait,smooth((u-.69)/.31));
}
