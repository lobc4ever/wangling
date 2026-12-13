import { blend, key, sampleKeys } from './footwork.ts';
import type { Stance } from './footwork.ts';
import { body } from './wayfarer-mesh.ts';
import { ease, FLASH, LEAD } from './stride.ts';
import type { Step } from './stride.ts';
import { clamp } from './field.ts';
const A=body.ankle;
// Pivot height, torso/brim pitch, ankle targets (z,y,pitch), two wrist targets,
// edge pitch, coat sweep and wind. All keys use the combat clock in ms.
export const neutral=key(0,[0,body.pelvis],0,0,[0,A,0],[0,A,0],[.05,.91],[.07,.91],31,9,.03);
export const rest=key(0,[0,.899],8,6,[.17,A,0],[-.17,A,0],[-.116,.934],[.195,.966],29,13,.04);
export const dart=[
  rest,
  key( 23,[-.04,.766],26,14,[.277,.115,4],[-.305,A,0],[-.23,.876],[.387,.936],19,22,.13),
  key( 40,[-.03,.65],42,18,[.363,.174,9],[-.545,.102,9],[-.235,.799],[.461,.796],11,41,.28),
  key( 75,[.016,.626],58,10,[.298,.288,26],[-.701,.235,41],[-.128,.758],[.731,.822],-1,73,.88),
  key(115,[.05,.628],58,10,[.239,.314,31],[-.709,.276,52],[-.101,.779],[.811,.876],-6,81,1),
  key(170,[.064,.628],58,10,[.383,.236,12],[-.689,.29,53],[-.102,.797],[.809,.833],-8,80,1),
  key(200,[.029,.67],46,11,[.572,.126,-6],[-.57,.176,30],[-.174,.858],[.658,.878],5,73,.97),
  key(220,[.016,.636],34,13,[LEAD,A,0],[-.48,.107,11],[-.181,.78],[.531,.759],12,63,.86),
  key(240,[.036,.61],25,10,[.145,A,0],[-.44,A,0],[-.183,.737],[.481,.81],19,51,.74),
  key(280,[.025,.719],16,6,[.145,A,0],[-.401,A,0],[-.145,.797],[.38,.915],25,22,.39),
  key(346,[0,.845],9,4,[.162,A,0],[-.24,A,0],[-.101,.929],[.236,.974],31,6,.08),
  {...rest,at:435}
];
const press=key(0,[-.025,.731],29,12,[.17,A,0],[-.26,A,0],[-.151,.825],[.348,.868],19,32,.28);
const stride=1.975;
// First 95 ms are loaded, then toe-off and free flexion. Phase comes from
// actual distance, so a wall never makes the legs run in place.
function ankle(d:number):Stance['front'] {
  if(d<.48) return [.24-d,A,0];
  if(d<1.05) {
    const u=ease((d-.48)/.57);
    return [-.24-.287*u,A+.341*u,52*u];
  }
  const u=ease((d-1.05)/(stride-1.05));
  return [-.527+.767*u,.423-(.423-A)*u,52*(1-u)-16*Math.sin(Math.PI*u)];
}
function run(k:Step) {
  const f=k.phase%stride, a=f/stride*2*Math.PI;
  const swing=Math.cos(a-.34),bounce=.0048*Math.sin(a*2);
  return key(0,[.012,.789+bounce],30+.36*Math.sin(a*2),8,
    ankle(f),ankle((f+stride/2)%stride),[-.077-.128*swing,1.018+.087*swing],
    [.261+.30*swing,1.082+.111*swing],9+6*swing,56+4*Math.sin(a),.61+.06*swing);
}
export function gait(k:Step,ms:number,walking:boolean,depart?:Stance):Stance {
  const breathe=.008*Math.sin(.0036*ms);
  const idle={...rest,pelvis:[0,.899+breathe] as [number,number],spine:8+104*breathe,brim:6+77*breathe};
  const age=k.age;
  if(k.move==='idle')return idle;
  if(k.move==='flash') {
    const pose=sampleKeys(dart,age);
    if(age<40 && depart)return blend(depart,pose,ease(age/34));
    if(age>FLASH && walking)return blend(pose,run(k),ease((age-FLASH)/112));
    return pose;
  }
  const start=depart??rest;
  if(k.move==='stop') {
    const land={...press,spine:25,brim:8,flare:46};
    return age<70?blend(start,land,ease(age/70)):blend(land,idle,ease((age-70)/246));
  }
  const timing=k.move==='turn'?60:40;
  const step=run(k);
  if(age>timing+98)return step;
  const load={...press,front:[.24,A,0] as Stance['front'],rear:[-.36,.185,21] as Stance['rear']};
  if(age<timing)return blend(start,load,ease(age/timing));
  const pose=blend(load,step,ease((age-timing)/98));
  pose.front=step.front;
  return pose;
}
// In-place, hand-authored editing tracks. Gameplay takes these same phases
// from the live Stride journal and contact events.
export const clips=[
  {name:'Rest',title:'听风',end:1600,times:[0,400,800,1200,1600],labels:'站姿 吸气 悬停 呼气 归位'},
  {name:'Run_Brake',title:'疾行急停',end:1380,times:[0,40,180,430,640,840,1010,1140,1380],labels:'待机 蹬地 起步 换脚 收膝 送胯 落脚 收肩 归位'},
  {name:'Reverse',title:'换步回身',end:900,times:[0,190,250,303,390,540,650,900],labels:'疾行 换向 支撑 转腰 送肩 再行 刹住 归位'},
  {name:'Three_Beats',title:'三式连斩',end:1070,times:[0,120,164,325,410,620,740,820,1070],labels:'引势 初式 顿住 换肩 反式 蓄势 末式 停顿 收锋'},
  {name:'Low_Flash',title:'低身斜掠',end:450,times:[0,40,75,115,170,220,240,310,450],labels:'承势 蹬地 切肩 掠行 探足 落脚 受力 余势 归位'},
  {name:'Recoil',title:'受击',end:360,times:[0,45,110,230,360],labels:'静立 受击 后仰 卸力 归位'},
] as const;
export interface Combat {
  kind:string; age:number; beat:number; hold:number; pull:number; aim:number;
}
export function beat(c:Combat) {
  const {kind,age,hold,beat,pull}=c;
  const end=kind==='shock'?470:kind==='execute'||kind==='charge'?332:kind==='crescent'||beat===2?266:202;
  const t=clamp((age-hold)/end,0,1);
  const snap=ease((age+36)/63);
  const press=1-ease((t-.32)/.68);
  const contact=kind!=='hit' && kind!=='roll' && age>=0 && age<end+hold;
  const recoil=kind==='hit'?ease(age/45)*(1-ease((age-60)/235)):0;
  const reach=contact?snap*press:0;
  const reverse=beat===1?-1:1;
  const high=kind==='charge'||kind==='execute';
  const arc=(kind==='crescent'||kind==='shock'||beat===2)?1.28:1;
  const strike=reverse*arc*(.21+ease(t/.52)*.79)*reach;
  return {recoil,reach,reverse,high,strike,load:pull*(1-reach),pressure:contact?press:0};
}
