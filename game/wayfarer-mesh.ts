import { Ink } from '../enemy-atlas/assets/Atlas/Ink.ts';
import type { V } from '../enemy-atlas/assets/Atlas/Ink.ts';

const tau = Math.PI * 2;

// Preserve the shared topology helpers, replace the atlas' shaded vertex wash.
// All vertices of each triangle get one and the same, opaque, unlit colour.
function paint(mesh: Ink, colour: 'black' | 'white' | 'red', draw: () => void) {
  const start = mesh.colors.length;
  draw();
  for (let i = start; i < mesh.colors.length; i += 4) {
    mesh.colors[i] = colour === 'black' ? 0 : 1;
    mesh.colors[i+1] = mesh.colors[i+2] = colour === 'white' ? 1 : 0;
  }
}

function crown() {
  const m = new Ink();
  // Upright neck socket to brim = .57 m, diameter 1.84 m at 2.49 m tall.
  const point = (a: number, r: number, lift = 0): V => [
    0.92 * r * Math.sin(a), 0.49 + 0.41 * (1-r) + lift, 0.88 * r * Math.cos(a),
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
  return m;
}

export function cutCloth() {
  const hat = crown(), mask = new Ink(), coat = new Ink(), hem = new Ink();
  const sleeve = new Ink(), cuff = new Ink(), fist = new Ink(), palm = new Ink();
  const thigh = new Ink(), shin = new Ink(), foot = new Ink(), edge = new Ink();

  paint(mask,'black',()=>mask.oval([0,0.29,0],0.337,0.35,0.326,0,24));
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
  // Each independently swung half of the skirt fans out into split bristles.
  paint(hem,'black',()=>{
    for(let i=0;i<12;i++){
      const x = (i-5.5)*0.039;
      const d = 0.74 + 0.17*Math.cos(1.8*i) + 0.09*Math.sin(3.8*i);
      const p = (u:number, w:number):V => [x*(0.9+0.3*u)+w, -u*d, -0.1-0.69*u-0.112*Math.sin(4*u+x*4)];
      mStrip(hem, p, i%3===1 ? 0.048 : 0.096);
    }
  });
  function mStrip(m: Ink, p:(t:number,w:number)=>V, width:number) {
    for (let j=0;j<6;j++) {
      const t=j/6, u=(j+1)/6;
      m.quad(p(t,-width*(1-t)),p(t,width*(1-t)),p(u,width*(1-u)),p(u,-width*(1-u)),0);
    }
  }
  paint(sleeve,'black',()=>{
    sleeve.loft([[-0.16,0,0],[0,0.144,0.147],[0.35,0.171,0.152],[0.96,0.152,0.141],[1.14,0.094,0.091]],0,14);
    for(let i=0; i<9; i++){
      const a = i*tau/9;
      const p=(t:number,w:number):V=>[Math.cos(a)*w,t,Math.sin(a)*w];
      sleeve.tri(p(0,0.117),p(0.67,0.186),p(1.4+0.28*Math.sin(i*11),0.153+0.078*Math.cos(i*8)),0);
    }
  });
  paint(cuff,'black',()=>cuff.loft([[-0.12,0.135,0.122],[0.45,0.123,0.1],[1,0.075,0.08]],0,14));
  paint(fist,'black',()=>fist.oval([0,0,0],0.11,0.113,0.116,0));
  paint(palm,'black',()=>{
    palm.oval([0,0,0],0.09,0.078,0.105,0);
    for(let i=-2;i<3;i++) palm.stroke([[i*0.027,0,0.05],[i*0.071,-0.02,0.22-0.02*i*i]],[0.031,0.016],0,6);
  });
  paint(thigh,'black',()=>thigh.loft([[-0.08,0.116,0.1],[0.38,0.167,0.15],[0.78,0.16,0.157],
    [1.04,0.134,0.137],[1.22,0,0]],0,16));
  paint(shin,'black',()=>shin.loft([[-0.1,0.114,0.12],[0.23,0.137,0.138],[0.63,0.1,0.105],[1,0.078,0.081]],0,14));
  paint(shin,'white',()=>shin.loft([[0.62,0.108,0.112],[0.68,0.106,0.108]],255,14));
  paint(foot,'black',()=>foot.loft([[-0.095,0.118,0.191,0,0.074],[-0.056,0.127,0.216,0,0.09],
    [0.01,0.119,0.204,0,0.076],[0.1,0.094,0.105],[0.16,0,0]],0,14));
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
  return {coat,mask,hat,hem,sleeve,cuff,fist,palm,thigh,shin,foot,edge};
}
