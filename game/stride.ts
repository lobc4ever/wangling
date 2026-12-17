import { clamp } from './field.ts';
import type { Point } from './field.ts';
import type { CourtyardBattle } from './battle.ts';

export const ease=(u:number)=>{u=clamp(u,0,1);return u*u*(3-2*u);};
export const wrap=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a));
export const angle=(p:Point)=>Math.atan2(p.x,p.z);
export const FLASH=240;
export const LAND=220;
export const LEAD=.395;
export const STANCE=.151;
type Move='idle'|'push'|'turn'|'stop'|'flash';
export function entry(){
  return { at:0,x:0,z:0,angle:0,yaw:0,spin:0,speed:0,move:'idle' as Move,foot:1,
    id:0,age:0,plant:false,down:false,stroke:false,phase:0 };
}
export type Step=ReturnType<typeof entry>;

// Presentation journal on the combat clock. No callbacks, renderer references
// or saved state. A frame may cover several contacts; a camera cut covers none.
export class Stride {
  private samples=Array.from({length:64},entry);
  private cursor=0;
  count=0;
  private start=0;
  private serial=0;
  private initial=0;
  private bend=0;
  private travel=0;
  private foot=1;
  private move:Move='idle';
  private heading=0;
  private fixed=0;
  private moving=false;
  private pivotTime=110;
  private dash=-Infinity;
  ago(i=0){return this.samples[(this.cursor-i+64)%64];}
  clear(){this.count=0;this.cursor=0;this.serial=0;this.dash=-Infinity;this.moving=false;this.move='idle';this.foot=1;this.travel=0;}
  private begin(kind:Move,at:number,target:number,prior:number) {
    this.serial++;
    this.start=at;
    this.move=kind;
    this.initial=prior;
    this.bend=wrap(target-prior);
    this.heading=target;
    this.foot=kind==='flash'?-1:-this.foot;
    this.travel=0;
    this.pivotTime=kind==='flash'?76:kind==='turn'?113:143;
  }
  tick(b:CourtyardBattle,prev:Point,roll:number|undefined) {
    const now=b.ms, x=b.player.x,z=b.player.z;
    const dx=x-prev.x,dz=z-prev.z,ds=Math.hypot(dx,dz);
    const yaw=this.count?this.ago().yaw:angle(b.facing);
    const target=ds>.00001?Math.atan2(dx,dz):angle(b.heading);
    this.cursor=(this.cursor+1)%64;
    this.count=Math.min(64,this.count+1);
    const k=this.ago();
    if(roll!==undefined){
      if(this.dash!==roll) {
        this.begin('flash',roll,angle(b.facing),yaw);
        this.dash=roll;
      }
      this.moving=false;
    }else if(now-this.dash<=FLASH+10){
      this.moving=b.walking;
      if(b.walking && Math.abs(wrap(target-this.heading))>.35) this.begin('turn',now-10,target,yaw);
    }else if(b.walking){
      if(!this.moving) this.begin('push',now-10,target,yaw);
      else if(Math.abs(wrap(target-this.heading))>.35) this.begin('turn',now-10,target,yaw);
      this.moving=true;
    }else if(this.moving){
      this.begin('stop',now-10,this.heading,yaw);
      this.moving=false;
    }else if(this.move==='idle')this.initial=this.heading=yaw;
    const age=now-this.start;
    this.travel+=ds;
    const flash=this.move==='flash', stop=this.move==='stop', turn=this.move==='turn';
    const u=ease(age/this.pivotTime);
    const anchor=flash?LAND:stop?70:turn?60:40;
    k.at=now;k.x=x;k.z=z;k.move=this.move;k.id=this.serial;k.age=age;k.foot=this.foot;
    k.angle=this.heading;k.yaw=this.initial+this.bend*u;
    k.spin=Math.sin(Math.PI*u)*clamp(this.bend/Math.PI,-1,1);
    k.phase=Math.max(0,this.travel-(flash?3:turn?.3:.2));
    k.speed=ds*100;
    k.down=this.move!=='idle' && age===anchor;
    k.plant=this.move!=='idle' && age>=anchor && age<=anchor+40;
    k.stroke=ds>.00001 && (flash && age<=FLASH ? age>=40 && age<=170:age>=anchor);
    if(k.down)this.fixed=now;
  }
  get latestPlant(){
    const i=(this.ago().at-this.fixed)/10;
    return i>=0 && i<this.count && this.ago(i).down?this.ago(i):undefined;
  }
}
