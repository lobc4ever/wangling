import type { Painting } from './overlay.ts';
import type { CourtyardRun } from './controls.ts';
import type { Point } from './field.ts';
import { clamp, METRE } from './field.ts';
import { tint } from './wash.ts';

// Subdivide by projected length and curvature. At 2x resolution even the
// outside rail of a full sweep deviates by less than a fraction of a pixel.
export function divisions(radius:number,sweep:number) {
  const r=Math.max(.1,radius*METRE);
  return clamp(Math.ceil(Math.abs(sweep)*Math.max(r/3,Math.sqrt(r/.54))),8,256);
}
const smooth=(x:number)=>{const t=clamp(x,0,1);return t*t*(3-2*t);};
const tau=2*Math.PI;
const soot='#0b141c', indigo='#162632', ash='#314248';

export function scroll(p:Painting,run:CourtyardRun,origin:Point,radius:number,
  start:number,sweep:number,width:number,age:number,seed:number,force:number) {
  if(!p.polygon || age>=1) return;
  const ring=Math.abs(sweep)>5;
  const t0=age*age*(ring?.36:.76);
  const n=divisions(radius,sweep*(1-t0));
  const fade=force*(1-age)**1.4;
  const bleed=1+.77*Math.sqrt(age);
  const center=run.camera.project(origin,.045);
  // Parameterise in the original, uncut stroke so pigment, dry islands
  // and fibres stay on the paper while the tail dissolves.
  const stations=Array.from({length:n+1},(_,i)=>{
    const s=i/n, u=t0+(1-t0)*s, a=start+sweep*u;
    const q=run.camera.project({x:origin.x+radius*Math.cos(a),z:origin.z+radius*Math.sin(a)},.045);
    const dx=center.x-q.x,dy=center.y-q.y, inv=1/Math.hypot(dx,dy);
    const wet=Math.sqrt(1-(1-clamp(s/(.022+age*.22),0,1))**2);
    const belly=ring
      ?.57+.47*Math.sin(5.08*u+.23)+.12*Math.cos(11*u)
      :.52+.54*Math.sin(Math.PI*u**.74)+.075*Math.sin(13*u);
    const lift=(1-smooth((u-(ring?.54:.43))/(ring?.46:.57)))**.59;
    const pressure=Math.max(.035,belly)*wet*lift;
    const grain=.056*Math.sin(u*27+seed)+.031*Math.cos(u*61-2*seed)+.011*Math.sin(134*u+seed);
    const drift=ring?.13+.15*Math.sin(tau*u):.05*Math.sin(10*u+seed);
    const core=width*(pressure*(.69+drift+.3*age)+.11*(1-u)+.06*grain);
    const w=width*pressure;
    const mist=.023*Math.sin(u*217+seed)+.012*Math.sin(u*421+seed*.73);
    return (v:number,tooth:number,phase:number)=>{
      const ridge=grain+mist+.038*Math.sin(u*41+phase)+.019*Math.sin(u*79+phase*.8);
      const d=(core+w*(v+ridge*tooth))*inv;
      return {x:q.x+dx*d,y:q.y+dy*d};
    };
  });
  // Never fill a polygon that wraps all the way round itself. The centre
  // stays clear and the pressure profile carries through the joins.
  function pass(lo:number,hi:number,alpha:number,tooth:number,phase:number,
                first=0,last=1,colour=indigo) {
    const opacity=alpha*fade;
    if(opacity<.003 || last<=t0) return;
    const i0=Math.max(0,Math.round(n*(first-t0)/(1-t0)));
    const i1=Math.min(n,Math.round(n*(last-t0)/(1-t0)));
    const length=Math.ceil(n/Math.max(1,Math.ceil(Math.abs(sweep)*(1-t0)/1.36)));
    const fill=tint(colour,opacity);
    const middle=(lo+hi)*.5;
    const rail=(j:number,offset:number,sign:number)=>{
      // Squeeze each load to a hair at its own endpoint. Abrupt limits
      // would read as radial cuts across the belly of a dark stroke.
      const enter=first===0?1:smooth((j-i0)/Math.max(2,n*.052));
      const lift=last===1?1:smooth((i1-j)/Math.max(2,n*(.11+.043*Math.sin(phase))));
      const f=enter*lift;
      return stations[j](middle+(offset-middle)*f,sign*tooth*f,phase+sign);
    };
    for(let i=i0;i<i1;i+=length) {
      const pts=[],end=Math.min(i1,i+length);
      for(let j=i;j<=end;j++) pts.push(rail(j,lo,-1));
      for(let j=end;j>=i;j--) pts.push(rail(j,hi,1));
      p.polygon!(pts,fill);
    }
  }
  // A transparent tide line, broken black core and exposed dry paper.
  for(let i=11;i>=0;i--) {
    const f=i/11;
    pass(-.31-.57*f*bleed,.36+1.37*f*bleed,.012+.092*(1-f)**1.35,.5+f*1.52,seed+i*1.07,0,1,ash);
  }
  pass(-.41,.39,.39,.61,seed,0,ring?.69:.83,soot);
  pass(-.51,.05,.51,.92,seed+1,0,ring?.49:.64,soot);
  pass(-.20,.32,.42,.59,seed+3,.035,ring?.55:.76,soot);
  pass(-.67,-.47,.32,.67,seed+.44,.016,.63);
  pass(.38,.72,.28,1.26,seed+2,.06,ring?.42:.57);
  // Fibres separate at different distances. No continuous white metal stripe.
  for(let i=0;i<21;i++) {
    const a=i*2.31+seed;
    const x=-.91+1.99*i/20+.038*Math.sin(a*3);
    const w=.014+.067*(.5+.5*Math.sin(a));
    const from=.015+.23*(.5+.5*Math.cos(a))+(i%3===0?.24:0);
    const to=i===8||i===14?1:.72+.26*Math.sin(.8*a);
    pass(x,x+w,.33+.25*Math.cos(a),.34,a,from,to,i%3?soot:ash);
  }
  for(let j=0;j<12;j++) {
    const offset=.88+.035*j+.13*Math.cos(4*j);
    const from=.17+.3*(.5+.5*Math.sin(j*2.42));
    pass(offset,offset+.014+.009*(j%3),.20+.11*(j%3),.22,seed+j,from,.61+.31*Math.sin(j*.92),soot);
  }
  pass(-.53,-.47,.56,.18,seed,.19,.52,'#fffcf0');
  pass(.18,.29,.39,.63,seed,.34,.81,'#f6f3e8');
  pass(.22,.24,.72,.1,seed,.43,.73,'#fffef3');
  pass(.63,.68,.53,.3,seed,.28,.68,'#fcf9ed');
}
