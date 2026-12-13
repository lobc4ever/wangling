import { clamp } from './field.ts';
import type { Effect } from './battle.ts';
import { blend } from './footwork.ts';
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
  support:number; from:Stance; hit:boolean; entrySpeed:number;
}
export interface Transfer {
  pivot:Pivot; u:number; load:number; swing:number; land:number;
  yaw:number; bank:number; twist:number; side:number; lift:number;
}

// Store the actual outgoing pose. A second tap can interrupt any part of
// the turn, including the first few frames of a successful strike.
export function pivotFrom(ms:number,heading:number,direction:number,change:number,
                          from:Stance,a:Effect|undefined,side:number,velocity=0):Pivot {
  const t=strokeAge(a,ms);
  const step:Step=Math.abs(change)<1.16?'bank':t<.44?'carry':t<1.13?'cross':'push';
  const support=from.front[1]<=from.rear[1]?-1:1;
  let angle=shortTurn(direction-heading);
  // Opposite headings have two equally short arcs. Use the loaded leg or
  // the direction of the outgoing arm instead of an unstable sign of pi.
  if(Math.abs(angle)>2.94 && Math.sign(angle)!==(t<1.13?side:-support)) angle-=Math.sign(angle)*tau;
  const hit=!!a?.contacts?.length;
  const duration=step==='bank'?172:step==='carry'?(hit?308:328):step==='cross'?254:294;
  // Inherit rotation on a second tap. Bound overshoot on an opposite command.
  const entrySpeed=clamp(velocity*duration,-4.2,4.2);
  return {step,at:ms,duration,angle,yaw:heading,sign:Math.sign(angle)||support,
    support,from,hit,entrySpeed};
}
export type Turn = ReturnType<typeof pivotFrom>;

export function transfer(p:Pivot|undefined,ms:number):Transfer|undefined {
  if(!p || ms-p.at>=p.duration) return;
  const u=clamp((ms-p.at)/p.duration,0,1);
  const carry=p.step==='carry', cross=p.step==='cross', bank=p.step==='bank';
  const intensity=Math.min(1,Math.abs(p.angle)/1.45);
  const load=smooth(u/.22)*(1-smooth((u-.23)/.34));
  const swing=smooth(u/.50)*(1-smooth((u-.50)/.50));
  const land=smooth((u-.39)/.29)*(1-smooth((u-.72)/.28));
  const yaw=p.yaw+p.angle*smooth(u)+p.entrySpeed*u*(1-u)**5;
  return {pivot:p,u,load,swing,land,yaw,
    bank:p.sign*intensity*(bank?12:cross?6:carry?10:8)*swing,
    twist:-p.sign*intensity*(carry?24:cross?6:bank?7:14)*swing,
    side:p.support*(bank?.03*swing:.056*load-.038*land),
    lift:-(bank?.014:cross?.068:carry?.026:.042)*swing};
}

export function turningStep(glide:Stance,t:Transfer):Stance {
  const {pivot:p,u,load,swing,land}=t;
  if(p.step==='bank') return blend(p.from,glide,smooth(u/.48));
  // Pivot on the old lead, gather the trailing leg, set it down, then
  // release it as the new lead. No intermediate reset to a running stride.
  const carry=p.step==='carry', cross=p.step==='cross';
  const enter=smooth(u/.28), exit=smooth((u-.72)/.28);
  const shift=smooth((u-.16)/.67);
  const old:Stance['front']=[.24-.97*shift,.095+.21*smooth((u-.27)/.50),42*shift];
  const next:Stance['front']=[-.65+1.00*shift,.095+.24*(1-smooth((u-.25)/.41)),-5*swing];
  const k:Stance={
    ...glide,front:p.support===-1?old:next,rear:p.support===1?old:next,
    pelvis:[.04-.055*load,.735+.011*swing],
    spine:cross?44:carry?37:41-5*swing,
    brim:7-2*swing,
    flare:42+(carry?14:7)*swing,
    silk:.82+.18*land,
    grip:carry?[.12-.58*shift,.97+.15*swing]:cross?[-.20-.12*shift,.79]:[-.47,.98+.09*swing],
    palm:carry?[.24+.39*shift,.84+.12*swing]:cross?[.51,.82]:[.69-.24*swing,.97],
    edge:cross?23:12-6*swing,
  };
  return blend(blend(p.from,k,enter),glide,exit);
}
