import type {Painting} from './overlay.ts';
import type {ScreenPoint as XY} from './field.ts';
import {clamp} from './field.ts';

// Quantise coverage so the Creator material colour cache stays bounded.
// Use the same direction and pressure for a sleeve, a hem and a sweep.
const ink='#17202a', soot='#0c1119', paper='#fcfcf5';
export function tint(rgb:string,alpha:number) {
  return rgb+Math.round(255*clamp(alpha,0,1)).toString(16).padStart(2,'0');
}
// Rounded joins for short tracks, especially where a wrist, heel or
// cloth tip changes direction between two successive simulation samples.
export function flowing(points:XY[]) {
  if(points.length<3) return points;
  const path:XY[]=[points[0]];
  for(let i=0;i<points.length-1;i++){
    const a=points[i-1]??points[i],b=points[i],c=points[i+1],d=points[i+2]??c;
    const span=Math.hypot(c.x-b.x,c.y-b.y);
    const count=Math.min(12,Math.max(2,Math.ceil(span/1.55)));
    const k0=span/(span+Math.hypot(b.x-a.x,b.y-a.y)||1);
    const k1=span/(span+Math.hypot(d.x-c.x,d.y-c.y)||1);
    for(let j=1;j<=count;j++) {
      const u=j/count,v=1-u;
      const coord=(key:'x'|'y')=>b[key]+(c[key]-b[key])*u*u*(3-2*u)
          +v*u*(v*k0*(c[key]-a[key])-u*k1*(d[key]-b[key]));
      path.push({x:coord('x'),y:coord('y')});
    }
  }
  return path;
}
export function wetStroke(p:Painting,line:XY[],width:number,life:number,seed:number,strength=1) {
  if(!p.polygon || width<.3 || line.length<3 || life>=1) return;
  if(line.length<=12) line=flowing(line);
  const n=line.length-1, fade=(1-life)**1.24*strength;
  const spread=1+.81*Math.sqrt(life);
  // Index variation by distance along the same mark. No per-frame noise.
  const edge=line.map((v,i)=>{
    const t=i/n, a=line[Math.max(0,i-1)],b=line[Math.min(n,i+1)];
    const x=b.y-a.y,y=a.x-b.x,d=Math.hypot(x,y)||1;
    const brush=Math.sin(Math.PI*t)**.62*(1.43-.98*t);
    const tooth=.09*Math.sin(9*t+seed)+.076*Math.sin(31*t+seed*3)+.064*Math.cos(75*t+seed);
    const weight=width*(.012+brush);
    return (offset:number,grain:number)=>{
      const shift=weight*(offset+tooth*(grain+.13*offset)+.065*Math.sin(11*t+seed*2))/d;
      return {x:v.x+x*shift,y:v.y+y*shift};
    };
  });
  // Short sections prevent a folded ribbon from self-intersecting.
  function pass(lo:number,hi:number,opacity:number,rough:number,colour=ink,from=0,to=1){
    const end=Math.round(to*n), c=tint(colour,opacity*fade);
    if(opacity*fade<.004) return;
    for(let a=Math.round(from*n);a<end;a+=12) {
      const part=edge.slice(a,Math.min(end,a+12)+1);
      p.polygon!([...part.map(f=>f(lo,-rough)),...part.reverse().map(f=>f(hi,rough))],c);
    }
  }
  // Capillary fringe, irregular tide line, loaded core and dry channels.
  const levels=width>6?12:6;
  for(let i=levels;i>=0;i--){
    const f=i/levels;
    const r=(.36+1.53*f)*spread;
    pass(-.84*r,1.23*r,(.022+.87*(1-f)**1.8)/levels*2.35,.43+1.14*f);
  }
  pass(-.63*spread,-.57*spread,.26,.33,soot,.08,.76);
  pass(-.44,.37,.43,.43,soot);
  pass(-.43,-.28,.49,.1,soot,.02,.9);
  pass(.48,.56,.24,.09,ink,.18,.86);
  pass(.08,.18,.54,.18,paper,.16,.69);
  pass(-.17,-.14,.75,.035,paper,.29,.94);
  pass(.72,.77,.32,.05,paper,.19,.6);
}

// A moving tide line around a stable contact. Every pigment lobe grows
// from the same centre and gradually loses opacity as the water spreads.
export function soak(p:Painting,q:XY,r:number,age:number,seed:number,power=1,ratio=.68) {
  if(!p.polygon || age>=1 || r<.4) return;
  const fade=(1-age)**1.32*power,wet=.69+.66*Math.sqrt(age);
  const shape=Array.from({length:26},(_,i)=>{
    const a=i*Math.PI/13;
    const rag=.103*Math.sin(3*a+seed)+.077*Math.cos(7*a+seed*.32)+.061*Math.sin(11*a+.57*seed);
    return {x:Math.cos(a),y:Math.sin(a)*ratio,rag};
  });
  const levels=r>28?18:7;
  for(let i=levels;i>=0;i--){
    const t=i/levels;
    const size=r*wet*(.15+1.065*t);
    const points=shape.map(({x,y,rag})=>({x:q.x+x*size*(1+rag),y:q.y+y*size*(1+rag)}));
    p.polygon(points,tint(ink,fade*(.11+1.1*(1-t))/levels));
  }
}
