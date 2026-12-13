import { clamp } from './field.ts';

// Poses in the sagittal plane of the character, in metres. The leading leg
// changes on alternate steps. Foot targets, palm and grip are independent of
// pelvis pitch, so a planted limb need not rotate through the ground.
type Foot = [forward:number, height:number, pitch:number];
type Pair = [forward:number, height:number];
function key(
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

export function sampleKeys(keys:Stance[],time:number) {
  const end=keys.findIndex(k=>k.at>=time);
  if(end<0) return {...keys[keys.length-1]};
  if(!end) return {...keys[0]};
  const a=keys[end-1], b=keys[end], u=(time-a.at)/(b.at-a.at);
  const stance=blend(a,b,u*(0.36+0.64*u*(3-2*u)));
  stance.at=time;
  return stance;
}

// Grounded phase follows the distance travelled. The rear foot leaves before
// the other foot reaches, with a brief flight phase between the two contacts.
const stride=[
  {...steps[4],at:0},
  {...steps[2],at:.29,front:[-.18,.095,0] as Foot, rear:[-.26,.47,58] as Foot},
  {...steps[2],at:.47,front:[-.62,.17,23] as Foot,rear:[.39,.41,36] as Foot},
  {...steps[3],at:.72,front:steps[3].rear,rear:steps[3].front},
  {...steps[4],at:1,front:steps[4].rear,rear:steps[4].front},
];
export function gait(distance:number) {
  const phase = distance/1.215;
  const pose=sampleKeys(stride,phase%1);
  if(Math.floor(phase)%2) [pose.front,pose.rear]=[pose.rear,pose.front];
  return pose;
}

export function footwork(distance:number, pace:number, start:number, pivot:number, stop:number) {
  const running = gait(distance);
  if(start<80) return sampleKeys(steps,6+4*clamp(start/80,0,1));
  if(pivot<410) {
    const motion=sampleKeys(steps,17+pivot/24);
    return blend(motion,running,clamp((pivot-305)/105,0,1));
  }
  const rest=sampleKeys(steps,stop<520 ? 33+stop/52 : 42);
  return blend(rest,running,pace);
}
