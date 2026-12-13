import { clamp } from './field.ts';
import { ease, FLASH, LEAD, STANCE } from './stride.ts';
import type { Step, Stride } from './stride.ts';
import type { CourtyardRun } from './controls.ts';
import type { Painting } from './overlay.ts';
import { soak, tint } from './wash.ts';

const edges=[-1.38,-.83,-.52,-.24,-.13,.17,.25,.64,.89,1.52];
const density=[0,.17,.67,.93,.05,.04,.83,.59,.26,0];
const columns=edges.length, capacity=64;

const knot=(a:Step,b:Step)=>Math.max(.001,Math.sqrt(Math.hypot(a.x-b.x,a.z-b.z)));
function curve(a:number,b:number,c:number,d:number,ab:number,bc:number,cd:number,t:number) {
  const left=bc*((b-a)/ab-(c-a)/(ab+bc)+(c-b)/bc);
  const right=bc*((c-b)/bc-(d-b)/(bc+cd)+(d-c)/cd);
  return b+(c-b)*ease(t)+t*(1-t)*(left*(1-t)-right*t);
}
// Same vertex and index buffers in Three and Creator. Each stroke is isolated
// in the index stream. World-space centres stay fixed after the foot leaves.
export class Wake {
  readonly positions=new Float32Array(capacity*columns*3);
  readonly colors=new Float32Array(capacity*columns*4);
  readonly indices16=new Uint16Array((capacity-1)*(columns-1)*6);
  readonly minPos={x:0,y:0,z:0};
  readonly maxPos={x:0,y:.32,z:0};
  private readonly views=Array.from({length:capacity},(_,i)=>this.indices16.subarray(0,i*(columns-1)*6));
  private rows=0;
  private joins=0;
  get indices(){return this.views[this.joins];}
  private at(log:Stride,old:number,i:number) {return log.ago(old-i);}
  private write(log:Stride,old:number,end:number,amount:number,now:number,life:number) {
    const n=old-end;
    if(!n)return;
    for(let j=0;j<=amount;j++) {
      const at=n*j/amount,i=Math.min(n-1,Math.floor(at)),u=at-i;
      const a=this.at(log,old,Math.max(0,i-1)),b=this.at(log,old,i),c=this.at(log,old,i+1),d=this.at(log,old,Math.min(n,i+2));
      const ab=knot(a,b),bc=knot(b,c),cd=knot(c,d);
      const atMs=b.at+10*u;
      const age=clamp((now-atMs)/life,0,1);
      const flash=b.move==='flash'&&b.age<FLASH;
      const dx=c.x-b.x,dz=c.z-b.z,l=Math.hypot(dx,dz)||1;
      const vx=dx/l,vz=dz/l;
      const phase=(atMs-b.at+b.age)*.011+b.id*4;
      const force=flash?1.14:.76+.21*Math.sin(phase);
      const curl=(flash?.295:.127)*Math.sin(phase*1.54)+.086*b.foot;
      const back=.42;
      const x=curve(a.x,b.x,c.x,d.x,ab,bc,cd,u)-back*vx+curl*vz;
      const z=curve(a.z,b.z,c.z,d.z,ab,bc,cd,u)-back*vz-curl*vx;
      const load=ease((atMs-this.at(log,old,0).at)/70);
      const alpha=(1-age**1.8)*(.36+.64*load)*(j===0?0:1);
      const radius=(.022+.166*load)*force*(1+.64*age)*(.92+.08*Math.cos(phase*9));
      this.minPos.x=Math.min(this.minPos.x,x-.55);this.maxPos.x=Math.max(this.maxPos.x,x+.55);
      this.minPos.z=Math.min(this.minPos.z,z-.55);this.maxPos.z=Math.max(this.maxPos.z,z+.55);
      for(let k=0;k<columns;k++){
        const tooth=Math.sin(phase*8.4+k*13)*.052;
        const gap=(k===4||k===5);
        const shift=(edges[k]+tooth+(gap?.13*Math.sin(phase*4):0))*radius;
        const v=this.rows*columns+k;
        this.positions[3*v]=x+shift*vz;
        this.positions[3*v+1]=.064+force*.121+.048*Math.sin(phase*1.43+k*.08);
        this.positions[3*v+2]=z-shift*vx;
        const tone=gap?.89:.009+.021*Math.sin(phase*2.1)**2;
        this.colors[v*4]=tone;this.colors[v*4+1]=tone+.004;this.colors[v*4+2]=tone+.009;
        this.colors[v*4+3]=alpha*(gap?.15+.42*Math.sin(phase*2.8)**2:density[k]);
        if(j&&k) {
          const p=(this.joins*(columns-1)+k-1)*6;
          this.indices16[p]=v-columns-1;this.indices16[p+1]=v-columns;this.indices16[p+2]=v;
          this.indices16[p+3]=v;this.indices16[p+4]=v-1;this.indices16[p+5]=v-columns-1;
        }
      }
      this.rows++;
      if(j)this.joins++;
    }
  }
  update(run:CourtyardRun){
    const b=run.battle,log=b.stride,low=run.reducedEffects;
    this.rows=this.joins=0;
    this.minPos.x=this.maxPos.x=b.player.x;this.minPos.z=this.maxPos.z=b.player.z;
    if(run.ink==='off')return;
    const life=low?165:250,limit=low?6:run.ink==='mid'?12:24;
    let i=0;
    while(i<log.count && b.ms-log.ago(i).at<life){
      const last=log.ago(i);
      if(!last.stroke){i++;continue;}
      const newest=i;
      while(i+1<log.count){
        const next=log.ago(i+1);
        if(next.id!==last.id||!next.stroke||b.ms-next.at>life)break;
        i++;
      }
      const n=i-newest;
      if(n>0)this.write(log,i,newest,Math.min(limit,2*n),b.ms,life);
      i++;
    }
  }
}
// Repaint each buffered event at its true age, even if a render frame skipped
// over its contact. Tint sits below both the depth-tested hero and warnings.
export function stamps(p:Painting,run:CourtyardRun){
  const {battle:b,camera}=run;
  if(run.ink==='off')return;
  const log=b.stride,low=run.reducedEffects;
  for(let i=0;i<log.count;i++) {
    const k=log.ago(i),age=(b.ms-k.at)/250;
    if(age>=1)break;
    const flash=k.move==='flash', start=flash && k.age===10;
    if(!k.down&&!start)continue;
    const f=start?-.25:flash?LEAD:k.move==='stop'?.17:.24;
    const side=(start?-1:1)*k.foot*STANCE;
    const x=Math.sin(k.angle),z=Math.cos(k.angle);
    const q=camera.project({x:k.x+f*x+side*z,z:k.z+f*z-side*x});
    if(low){
      p.rect({x:q.x-2.5,y:q.y-1,w:5,h:2},tint('#18212a',.49*(1-age)),1);
    } else {
      const light=!start&&(flash||k.move==='stop');
      soak(p,q,light?5.4:4.1,age,k.id,light?.8:1.8,.54);
    }
  }
}
