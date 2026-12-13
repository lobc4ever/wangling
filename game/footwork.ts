import { clamp } from './field.ts';

// Poses in the sagittal plane of the character, in metres. The leading leg
// changes on alternate steps. Foot targets, palm and grip are independent of
// pelvis pitch, so a planted limb need not rotate through the ground.
type Foot = [forward:number, height:number, pitch:number];
type Pair = [forward:number, height:number];
export function key(
  at:number, pelvis:Pair, spine:number, brim:number, front:Foot, rear:Foot,
  grip:Pair, palm:Pair, edge:number, flare:number, silk:number,
) {
  return {at,pelvis,spine,brim,front,rear,grip,palm,edge,flare,silk};
}
export type Stance = ReturnType<typeof key>;

// SJ-08, p.9. Frame numbers at 24 Hz describe the continuous study. In play,
// changes of direction, contact and release can interrupt it at any time.
export const steps = [
  key(0, [0,.89],  2,  0, [.12,.095,0], [-.12,.095,0], [-.25,.92],[.21,.94], 31,  5,  .24),
  key(6, [0,.66], 29,  7, [.46,.095,0], [-.47,.1,  3], [-.33,.85],[.68,1.08],17, 26,  .48),
  key(10,[0,.77], 39,  9, [.22,.095,0], [-.73,.27,42], [-.43,1.2],[.88,1.32],12, 53,  .78),
  key(13,[0,.97], 46, 10, [.79,.45,-18],[-.76,.43,47], [-.35,1.39],[.96,1.45],4, 66,  .85),
  key(17,[0,.65], 34,  9, [.51,.095,0], [-.53,.13,12], [-.44,1.02],[.87,1.09],19,39, 1.14),
  key(20,[0,.86],  9, -5, [.04,.095,0], [-.45,.47,47], [-.72,1.32],[.75,1.36], 5,59, 1.22),
  key(23,[0,1.15],-9,-12, [.31,.92,41], [-.35,.35,57], [-.73,1.76],[.68,1.58],-29,68,1.33),
  key(27,[0,1.06],17, -3, [.12,.33,56], [-.25,.29,52], [-.58,1.35],[.81,1.46], 9, 58,1.18),
  key(29,[0,.57], 39,  9, [.47,.095,0], [-.59,.15,22], [-.28,.79],[.72,.08], 27,43, 1.39),
  key(33,[0,.68], 14,  2, [.33,.095,0], [-.31,.095,0], [-.39,.93],[.54,1.05],31,35, .96),
  key(37,[0,.86],  4,  0, [.18,.095,0], [-.16,.095,0], [-.29,.91],[.26,.97], 32,19, .22),
  key(42,[0,.89],  2,  0, [.12,.095,0], [-.12,.095,0], [-.25,.92],[.21,.94], 31, 4,-.51),
];

// p.1/4. Keep pitch unwrapped through the shoulder-to-back transfer. The
// trailing wrist stays clear of the support palm while the boots pass over.
export const rollKeys = [
  key(0,  [-.12,.59],  54, 23, [.43,.095,0],[-.88,.15,15],[-.35,.91],[.74,.17],  7,51, .83),
  key(40, [-.28,.92], 108, 57, [.05,.11,5], [-.99,.27,43],[-.46,.94],[.58,.08],  2,22,1.13),
  key(70, [-.24,1.1], 128, 78, [-.7,.94,92],[-.98,1.18,89],[-.42,.79],[.33,.08],2,-9,1.46),
  key(105,[-.03,.93], 159,123, [-.28,1.58,153],[-.61,1.46,138],[-.51,.59],[.52,.29],-4,12,1.82),
  key(135,[.22,.55],  244,242, [.79,1.16,222],[.4,1.32,214],[-.89,.83],[.12,.69],-11,18,1.72),
  key(165,[-.21,.29], 327,330, [.68,.26,321],[.48,.17,345],[-.84,.71],[.37,.92], 13,11,.36),
  key(200,[-.04,.46], 383,361, [.26,.095,360],[-.19,.095,360],[-.46,.82],[.72,.97],12,22,1.25),
  key(240,[0,.77],    399,369, [.39,.41,396],[-.62,.17,383],[-.43,1.2],[.88,1.32],12,53,.77),
];
export const rollMs = rollKeys[rollKeys.length-1].at;

export function blend(a:Stance,b:Stance,u:number):Stance {
  const mix = (x:number,y:number) => x+(y-x)*u;
  const pair = (x:Pair,y:Pair):Pair => [mix(x[0],y[0]),mix(x[1],y[1])];
  const foot = (x:Foot,y:Foot):Foot => [mix(x[0],y[0]),mix(x[1],y[1]),mix(x[2],y[2])];
  return key(mix(a.at,b.at),pair(a.pelvis,b.pelvis),mix(a.spine,b.spine),mix(a.brim,b.brim),
    foot(a.front,b.front),foot(a.rear,b.rear),pair(a.grip,b.grip),pair(a.palm,b.palm),
    mix(a.edge,b.edge),mix(a.flare,b.flare),mix(a.silk,b.silk));
}

// Monotone cubic Hermite interpolation on non-uniform times. Tangents are
// shared at a mark; the feet cannot overshoot a support or dip underground.
function slope(l:number,r:number) {
  return l*r>0?2*l*r/(l+r):0;
}
export function sampleKeys(keys:Stance[],time:number) {
  const end=keys.findIndex(k=>k.at>=time);
  if(end<0) return {...keys[keys.length-1]};
  if(!end) return {...keys[0]};
  const a=keys[end-1],b=keys[end];
  const p=keys[end-2]??a;
  const c=keys[end+1]??b;
  const span=b.at-a.at,u=(time-a.at)/span;
  const spline=(pick:(k:Stance)=>number)=>{
    const x=pick(a),y=pick(b),m=(y-x)/span;
    const enter=slope((x-pick(p))/(a.at-p.at||1),m);
    const leave=slope(m,(pick(c)-y)/(c.at-b.at||1));
    return x+(y-x)*u*u*(3-2*u)+span*u*(1-u)*((1-u)*enter-u*leave);
  };
  const pair=(k:'pelvis'|'grip'|'palm'|'front'|'rear'):Pair=>[spline(v=>v[k][0]),spline(v=>v[k][1])];
  return key(time,pair('pelvis'),spline(v=>v.spine),spline(v=>v.brim),
    [...pair('front'),spline(v=>v.front[2])],[...pair('rear'),spline(v=>v.rear[2])],
    pair('grip'),pair('palm'),spline(v=>v.edge),spline(v=>v.flare),spline(v=>v.silk));
}

// Keep all storyboard marks. Articulate the load, push, tuck and landing
// between them; in particular the brim follows the shoulder by a few ms.
export const rollMotion=[
  rollKeys[0],
  key(20,[-.20,.70],72,30,[.22,.095,0],[-.97,.18,28],[-.43,.89],[.69,.093],7,44,.91),
  rollKeys[1],
  key(54,[-.29,1.05],118,64,[-.27,.39,49],[-1.04,.77,125],[-.53,.89],[.50,.08],-1,10,1.29),
  rollKeys[2],
  key(88,[-.13,1.09],142,94,[-.56,1.42,126],[-.91,1.31,143],[-.45,.69],[.45,.14],-2,-1,1.66),
  rollKeys[3],
  key(120,[.11,.73],202,181,[.32,1.54,191],[-.04,1.48,176],[-.78,.66],[.37,.51],-9,12,1.84),
  rollKeys[4],
  key(151,[.04,.37],293,301,[.89,.60,283],[.54,.44,294],[-.96,.69],[.13,.82],1,6,1.04),
  rollKeys[5],
  key(183,[-.18,.35],364,349,[.400,.11,354],[.091,.095,360],[-.65,.84],[.63,.9],17,12,.61),
  rollKeys[6],
  key(220,[-.016,.59],393,365,[.37,.178,373],[-.43,.101,372],[-.49,1.02],[.84,1.13],13,31,1.04),
  rollKeys[7],
];

// A single impulse launches the figure. The rear leg stays long until a
// turn or a landing; the head must not bounce with a hidden walk cycle.
// Timeline in ms. The middle span can be held for any travel distance.
export const glideKeys=[
  {...steps[0],at:0},
  key(  70,[ .01,.68],23, 4, [.33,.095, 0],[-.37,.095, 0],[-.28,.80],[.56, .86],24,18,.30),
  key( 150,[ .05,.66],41, 8, [.38,.193, 7],[-.64,.112,25],[-.44,.86],[.83, .99],11,44,.58),
  key( 280,[ .06,.75],46, 8, [.25,.32,12],[-.88,.392,57],[-.50,.96],[.84,1.09], 6,49,.78),
  key( 610,[ .06,.75],46, 8, [.25,.32,12],[-.88,.392,57],[-.50,.96],[.84,1.09], 6,49,.78),
  key( 930,[ .06,.75],46, 8, [.25,.32,12],[-.88,.392,57],[-.50,.96],[.84,1.09], 6,49,.78),
  key(1050,[ .02,.68],34, 7, [.41,.095, 0],[-.63,.173,22],[-.39,.80],[.72, .92],17,33,1.0),
  key(1150,[-.01,.64],20, 3, [.28,.095, 0],[-.33,.095, 0],[-.31,.84],[.48, .97],24,21,.68),
  {...steps[0],at:1400},
];
const smooth=(x:number)=>{const t=clamp(x,0,1);return t*t*(3-2*t);};
export const launchMs=glideKeys[3].at;
export const coastEnd=glideKeys[5].at;

// Small changes of drag in the air move the free hand, hem and silk.
// The body follows one long, shallow arc, independent of the attack beat.
export function glidePose(ms:number,lead=-1,study=false):Stance {
  const k=sampleKeys(glideKeys,study?ms:Math.min(ms,launchMs));
  if(ms<=0 || (study && ms>=glideKeys[glideKeys.length-1].at)) return k;
  const air=smooth((ms-150)/180)*(study?1-smooth((ms-coastEnd+100)/210):1);
  const wind=(ms-launchMs)*.0053;
  const lift=air*Math.sin(wind);
  k.pelvis[1]+=.012*lift;
  k.front[0]+=.052*lift;
  k.front[1]+=.024*air*Math.sin(wind+.7);
  k.rear[1]+=.059*air*Math.sin(wind-.65);
  k.palm[0]+=.041*lift;
  k.palm[1]+=.06*air*Math.sin(wind-.3);
  k.grip[1]+=.046*air*Math.cos(wind-.44);
  k.flare+=3.6*lift;
  k.silk+=.085*air*Math.sin(wind-1);
  if(lead>0) [k.front,k.rear]=[k.rear,k.front];
  return k;
}

export function settle(from:Stance,elapsed:number,lead:number) {
  // Touch down with the leading foot before recovering to the upright pose.
  const landing=glidePose(coastEnd+elapsed,lead,true);
  const rest=blend(landing,steps[0],smooth((elapsed-200)/220));
  return blend(from,rest,smooth(elapsed/128));
}
