import { Ink } from '../enemy-atlas/assets/Atlas/Ink.ts';
import type { V } from '../enemy-atlas/assets/Atlas/Ink.ts';

const tau = Math.PI * 2;

// Linear vertex pigments. Tie the grain to the surface so the wash cannot
// shimmer when a character turns. The mask stays dark and featureless.
function paint(mesh: Ink, colour: 'black' | 'white' | 'red', draw: () => void,
  depth=.064) {
  const start = mesh.colors.length;
  draw();
  for (let i = start; i < mesh.colors.length; i += 4) {
    const n=i*3/4, x=mesh.positions[n],y=mesh.positions[n+1],z=mesh.positions[n+2];
    const grain=.5+.27*Math.sin(17*x+4*y-7*z)+.14*Math.cos(27*z-8*x+y)+.09*Math.sin(46*x+73*z);
    const ink=.003+depth*grain**2;
    const dye=colour==='white'?.61+.33*grain:colour==='red'?.53+.30*grain:ink;
    mesh.colors[i]=dye;
    mesh.colors[i+1]=colour==='red'?.006:dye*1.022;
    mesh.colors[i+2]=colour==='red'?.008:dye*1.045;
  }
}

// Translucent fibres form a separate, depth-tested surface. These belong
// to the model (and to the exported skin), even when trail effects are off.
const bleeds=new WeakMap<Ink,Ink>();
export function bleedOf(mesh:Ink){return bleeds.get(mesh);}
function fibre(surface:Ink,count:number,curve:(t:number,s:number)=>V,density:number,
  tone:number,at:(t:number)=>number=t=>Math.sin(Math.PI*t)**.56) {
  const side=[-1,-.45,0,.45,1];
  const base=surface.positions.length/3;
  for(let i=0;i<=count;i++) {
    const t=i/count;
    for(let j=0;j<side.length;j++){
      const s=side[j], p=curve(t,s);
      const d=density*at(t)*(1-Math.abs(s))**1.65;
      const v=tone*(1+.18*Math.sin(i*2.7+s));
      surface.positions.push(...p);
      surface.colors.push(v,v*1.04,v*1.09,d);
      const k=base+5*i+j;
      if(i && j) surface.indices.push(k-6,k-5,k,k,k-1,k-6);
    }
  }
}
function shadeCloth(mesh:Ink,kind:'hem'|'coat'){
  const surface=new Ink();
  bleeds.set(mesh,surface);
  if(kind==='hem'){
    for(let j=0;j<5;j++){
      const x=.19*Math.sin(j*1.49), fall=.59+.24*Math.cos(j*1.74);
      fibre(surface,16,(u,s)=>{
        const r=Math.sin(Math.PI*u)**.68;
        const edge=s*r*(.26+.033*Math.cos(13*u+4*j)+.016*Math.sin(32*u));
        return [x*(1+.63*u)+edge*.75,-fall*Math.sin(u*2.1)+edge,
          -.04-(1.23+.27*Math.sin(j*2.22))*u+.09*Math.sin(6*u+j)+.08*s];
      },.6-j*.052,.025+j*.021);
    }
    return;
  }
  for(let j=0;j<7;j++){
    const a=tau*j/7;
    fibre(surface,10,(t,s)=>{
      const spread=.75+.24*Math.sin(3*t+j)+.09*Math.cos(14*t-j);
      const r=.29*(.97+s*.84*spread+.18*(1-t));
      return [Math.cos(a+.58*t)*r,t*.86-.28,Math.sin(a+.58*t)*r-.24*t*t];
    },.42,.046+.052*(j%3));
  }
}

// The core is narrow and softens into the next link. Offset veils continue
// past the joint. They follow both length and girth of the animated limb.
function limbInk(core:Ink,upper:boolean,leg:boolean) {
  const wet=new Ink();
  bleeds.set(core,wet);
  const r=upper?(leg?.145:.164):(leg?.107:.098);
  const profile=(t:number)=>r*(.67+.32*Math.sin(Math.PI*Math.min(1,t+.1))-.21*t);
  paint(core,'black',()=>{
    const rings:Parameters<Ink['loft']>[0]=[];
    for(let i=0;i<=10;i++) {
      const t=i/10, cap=i===0 || i===10?.04:i===1||i===9?.79:1;
      const width=profile(t)*cap*(upper?.89:.76);
      rings.push([-.17+1.34*t,width,width*.94,.017*Math.sin(4*t),-.017*Math.sin(3*t)]);
    }
    core.loft(rings,0,16);
  },.028);
  // Asymmetric washes and dry filaments. The cross section fades on both
  // edges so an elbow or knee never gets an opaque cuff as it folds.
  for(let j=0;j<11;j++) {
    const a=tau*j/11+(upper?0:.37);
    const start=-.19-.14*Math.cos(2.4*j);
    const length=1.54+.18*Math.cos(4.21*j);
    fibre(wet,15,(t,s)=>{
      const y=start+length*t;
      const w=profile(Math.min(1,Math.max(0,y)));
      const drift=.19*Math.sin(5*t+j*1.37)+.13*Math.sin(t*11+j*2);
      const angle=a+.42*t+.22*s;
      const reach=w*(.78+drift+s*1.27+(upper?.35:0)*t);
      return [reach*Math.cos(angle),y,reach*Math.sin(angle)-.055*t*t];
    },.64-.15*(j%3),.018+.019*(j%4),t=>Math.sin(Math.PI*t)**.81*(1.31-.46*t));
  }
  for(let j=0;j<5;j++) {
    const a=tau*j/5+.21;
    fibre(wet,11,(t,s)=>{
      const w=r*(.74+.48*Math.sin(t*2.87+j*.83)+.22*s);
      return [Math.cos(a+.64*t)*w,-.05+1.38*t,Math.sin(a+.64*t)*w-.07*t];
    },.48,.019);
  }
}

// Dilute the rear calf into a bundle of wet, tapering strokes. The bundle
// is a mesh, visible from either side even when screen effects are reduced.
export function glideWash() {
  const wet=new Ink();
  for(let j=0;j<17;j++){
    const a=j*2.4, thin=j>=12;
    const length=1.78+.32*Math.cos(a*1.72)+(thin?.37:0);
    fibre(wet,24,(u,s)=>{
      const breadth=Math.sin(Math.PI*u)**.69;
      const t=length*u;
      const fan=((thin?.27:.14)*Math.cos(a)+s*(thin?.038:.22))*breadth;
      const bend=.105*Math.sin(4.8*t+a)*u;
      return [(.12*Math.sin(a)+.18*s)*breadth+.21*u*u,
        -.44*Math.sin(t*1.34)-.095*Math.sin(4.5*t)+fan+bend,-t];
    },thin?.69:.20,.035+.023*(j%4),u=>Math.sin(Math.PI*u)**.62*(1.38-1.16*u));
  }
  return wet;
}

function crown() {
  const m = new Ink();
  // Upright neck socket to brim = .57 m, diameter 1.84 m at 2.49 m tall.
  const point = (a: number, r: number, lift = 0): V => [
    0.92 * r * Math.sin(a), 0.49 + 0.41 * (1-r) + lift, 0.76 * r * Math.cos(a),
  ];
  const rim = (a: number) => 1 + 0.012*Math.sin(7*a) + 0.009*Math.cos(19*a);
  paint(m, 'black', () => {
    for (let i=0; i<80; i++) {
      const a = tau*i/80, b = tau*(i+1)/80;
      const u = rim(a), v = rim(b);
      m.tri([0,0.56,0], point(a,u,-0.032), point(b,v,-0.032), 0);
      m.quad(point(a,u,-0.032),point(b,v,-0.032),point(b,v),point(a,u),0);
      m.quad(point(a,u),point(b,v),point(b,0.89),point(a,0.89),0);
    }
  });
  paint(m, 'white', () => {
    const edge = (a: number) => rim(a) - 0.039 - 0.017*Math.sin(11*a);
    for (let i=0; i<80; i++) {
      const a = tau*i/80, b = tau*(i+1)/80;
      m.tri(point(0,0,0.006),point(a,edge(a),0.006),point(b,edge(b),0.006),255);
    }
  });
  // A broad, dry crescent laid onto the actual conical surface. Staggered fine
  // strokes break the outside contour and leave tapering channels of paper.
  paint(m, 'black', () => {
    const stroke = (from: number, to: number, inside: number, outside: number, bias: number) => {
      const edge = (i: number, sign: number) => {
        const t = i/36, a = from + (to-from)*t;
        const w = Math.sin(t*Math.PI)**0.76;
        const r = outside + (inside-outside)*w*(1 + 0.065*Math.sin(19*a))*(sign ? 1 : 0)
          + bias*(t-0.5) + 0.008*Math.sin(23*a);
        return point(a,r,0.016);
      };
      for (let i=0; i<36; i++)
        m.quad(edge(i,0),edge(i+1,0),edge(i+1,1),edge(i,1),0);
    };
    stroke(1.32,4.76,0.52,0.96,-0.04);
    stroke(1.4,2.82,0.59,0.63,0.33);
    stroke(2.6,3.78,0.41,0.47,-0.34);
    stroke(1.04,2.77,0.69,0.95,0.17);
    stroke(3.13,4.76,0.49,0.81,-0.27);
    stroke(1.65,3.22,0.21,0.82,-0.44);
    stroke(2.45,3.5,0.15,0.81,-0.67);
    stroke(3.04,4.36,0.25,0.79,-0.28);
    stroke(1.08,2.26,0.87,0.98,-0.09);
    stroke(3.9,5.09,0.9,1.03,-0.15);
    stroke(2.95,4.03,1.009,1.055,-0.06);
    stroke(4.15,4.57,1.025,1.044,-0.02);
    stroke(-0.7,0.11,0.95,1.06,0.08);
    stroke(0.38,0.86,0.96,1.025,-0.12);
    stroke(1.88,3.10,0.14,0.43,0.19);
    stroke(3.25,4.50,0.29,0.61,-0.53);
    stroke(3.11,4.94,0.57,0.96,-0.45);
    m.stroke([[-0.155,0.85,0.012],[-0.025,0.887,0.034],[0.11,0.84,0.107],[0.19,0.814,0.14]],
      [0.001,0.068,0.044,0.001],0);
    m.stroke([[-0.16,0.846,0.055],[0.018,0.88,0.105],[0.128,0.83,0.152]],[0.001,0.028,0.001],0);
  });
  const damp=new Ink();
  bleeds.set(m,damp);
  // Radial bloom on the ragged rim, with a dark-to-clear feathering.
  fibre(damp,96,(t,s)=>{
    const a=t*tau;
    const reach=.16+.06*Math.sin(6*a)+.039*Math.sin(21*a+.9)+.018*Math.cos(35*a);
    return point(a,rim(a)-.025+s*reach,.005);
  },.56,.032,()=>1);
  for(let j=0;j<8;j++) {
    fibre(damp,24,(t,s)=>{
      const a=1.0+2.98*t+j*.17;
      const r=.25+.084*j+.18*Math.sin(a*1.8+j*.53)+s*(.29+.05*Math.cos(a*11));
      return point(a,Math.max(.01,r),.026+j*.001);
    },.36,.025+.039*j);
  }
  return m;
}

export function cutCloth() {
  const hat = crown(), mask = new Ink(), coat = new Ink(), hem = new Ink();
  const sleeve = new Ink(), cuff = new Ink(), fist = new Ink(), palm = new Ink();
  const thigh = new Ink(), shin = new Ink(), foot = new Ink(), edge = new Ink();

  paint(mask,'black',()=>mask.oval([0,0.29,0],0.337,0.35,0.326,0,24),.009);
  paint(coat,'black',()=>coat.loft([[-0.21,0.39,0.27],[0,0.312,0.218],[0.16,0.252,0.18],
    [0.46,0.34,0.235],[0.54,0.3,0.19],[0.62,0.165,0.14]],0));
  paint(coat,'white',()=>{
    for (const s of [-1,1]) {
      coat.stroke([[s*0.195,0.548,s*0.172],[s*0.095,0.438,s*0.227],
        [-s*0.07,0.26,s*0.197],[-s*0.24,0.086,s*0.125]],[0.046,0.045,0.029,0.001],255);
      coat.tri([s*0.12,0.42,s*0.231],[-s*0.086,0.22,s*0.206],[s*0.046,0.36,s*0.21],255);
      coat.stroke([[s*.12,.53,s*.21],[s*.274,.37,s*.125],[s*.274,.21,-s*.045],[s*.24,.08,-s*.16]],
        [.018,.036,.026,.001],255);
    }
  });
  paint(coat,'red',()=>{
    coat.loft([[0.529,0.243,0.228],[0.574,0.341,0.276],[0.646,0.297,0.278],[0.68,0.25,0.21]],0);
    coat.oval([0.12,0.62,-0.221],0.142,0.117,0.12,0);
    coat.stroke([[-0.32,0.61,0],[0,0.53,0.243],[0.31,0.629,0.05]],[0.039,0.062,0.03],0);
  });
  // Pull each hem as an S stroke. Split only at the tip; each fibre fades
  // into a grey wash along its length instead of ending as a black spike.
  paint(hem,'black',()=>{
    for(let i=0;i<12;i++){
      const x = (i-5.5)*0.039;
      const d=.66+.12*Math.cos(1.8*i)+.065*Math.sin(3.8*i);
      const p=(u:number,w:number):V=>{
        const t=u*(.76+.27*Math.cos(i*2.21));
        const curl=.165*Math.sin(6.3*t+.9*x)*Math.sin(Math.PI*t);
        return [x*(.92+.41*t)+w, -t*d-curl, -.08-1.17*t+curl*.53];
      };
      mStrip(hem,p,i%3===1?.041:.132);
    }
  });
  for(let i=0;i<hem.positions.length;i+=3){
    const t=Math.max(0,(-hem.positions[i+2]-.55)/.78);
    const dilution=t*t*(.17+.094*Math.sin(hem.positions[i]*31));
    for(let k=0;k<3;k++) hem.colors[i/3*4+k]+=dilution;
  }
  function mStrip(m: Ink, p:(t:number,w:number)=>V, width:number) {
    for (let j=0;j<12;j++) {
      const t=j/12, u=(j+1)/12;
      const w=(v:number)=>width*(1-v)**.76;
      const at=(v:number,r:number):V=>{
        const [x,y,z]=p(v,r*.45);
        return [x,y+r*.81,z-r*.7];
      };
      m.quad(at(t,-w(t)),at(t,w(t)),at(u,w(u)),at(u,-w(u)),0);
    }
  }
  limbInk(sleeve,true,false);
  limbInk(cuff,false,false);
  limbInk(thigh,true,true);
  limbInk(shin,false,true);
  // A single comma at each extremity instead of fingers and boot seams.
  paint(fist,'black',()=>fist.oval([0,0,0],.086,.082,.116,0),.019);
  paint(palm,'black',()=>palm.stroke([[0,0,-.07],[0,0,.035],[.012,-.02,.128],[.025,-.055,.235]],
    [.046,.085,.062,.003],0,12),.027);
  paint(foot,'black',()=>foot.loft([[-.095,0,0,0,.045],[-.081,.086,.147,0,.065],
    [-.048,.092,.178,0,.079],[.008,.084,.124,0,.032],[.085,.061,.067,0,0],[.135,0,0]],0,17),.024);
  for(const shape of [foot,palm,fist]) {
    const wet=new Ink();
    bleeds.set(shape,wet);
    for(let j=0;j<7;j++) {
      const a=tau*j/7;
      fibre(wet,12,(t,s)=>{
        const w=(shape===foot?.091:.075)*(.67+.83*s)*Math.sin(Math.PI*t)**.63;
        return [w*Math.cos(a),w*Math.sin(a)+(shape===foot?-.021:0),
          (shape===foot?-.20:-.134)+t*((shape===foot?.50:.32)+.04*Math.cos(j*4))];
      },.59,.034);
    }
  }
  paint(edge,'black',()=>{
    edge.stroke([[0,0,-0.24],[0,0,0.14]],0.038,0);
    edge.oval([0,0,0.147],0.144,0.077,0.042,0);
    edge.stroke([[0,0,0.14],[0.023,0,0.72],[0.073,0,1.144],[0.16,0,1.42]],[0.057,0.048,0.032,0.002],0);
  });
  paint(edge,'white',()=>{
    edge.stroke([[0,0,0.19],[0.023,0,0.72],[0.073,0,1.144],[0.16,0,1.42]],[0.035,0.028,0.014,0.001],255);
    for(const s of [-1,1]) edge.quad([-0.027,s*0.056,0.19],[0.018,s*0.056,0.19],
      [0.073,s*0.033,1.144],[0.015,s*0.048,0.72],255);
  });
  shadeCloth(hem,'hem');
  shadeCloth(coat,'coat');
  return {coat,mask,hat,hem,sleeve,cuff,fist,palm,thigh,shin,foot,edge};
}
