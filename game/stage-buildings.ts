import { sides, StageMesh, Surface } from './stage-mesh.ts';
import type { XYZ } from './stage-mesh.ts';

// Hipped roof with upturned corners. The ribs and eaves follow the same
// profile as the tiles, including the swept ends of the ridge.
function roof(m: StageMesh, x: number, y: number, z: number, w: number, d: number, h: number) {
  const half=w/2, depth=d/2;
  const sample = (u: number, v: number, t: number): XYZ => {
    const rise = (1-t)**2 + (.27*u*u*v*v+.045)*t + .12*u**6;
    return [x+u*half*(.62+.38*t),y+h*rise,z+v*depth*t];
  };
  for (const s of sides) {
    // Spar vertices are interleaved with the rows of tiles. Remember the
    // previous row explicitly so the next face never reaches into a beam.
    let previous = -1;
    for (let i=-7; i<=7; i++) {
      const u=i/7, base=m.positions.length/3;
      for (const t of [0,.36,.72,1]) {
        const p=sample(u,s,t);
        m.vertex(...p,(.29-.064*s)*(1-.27*t)+.055*(i%2),Surface.solid);
      }
      if (i!==-7) for (let j=0; j<3; j++) m.quad(previous+j,previous+j+1,base+j+1,base+j);
      previous=base;
      if (i!==-7) m.beam(sample((i-1)/7,s,1),sample(u,s,1),.081,.081,.13,4);
      if (i%2===0) {
        m.beam(sample(u,s,.36),sample(u,s,.72),.025,.034,.49,4);
        m.beam(sample(u,s,.72),sample(u,s,1),.034,.028,.49,4);
      }
    }
    for (let i=-3; i<=3; i++) {
      const v=i/3, base=m.positions.length/3;
      for (const t of [.36,.72,1]) m.vertex(...sample(s,v,t),.19+i%2*.024,Surface.solid);
      if (i!==-3) {
        const tip=m.vertex(...sample(s,0,0),.32,Surface.solid);
        m.indices.push(tip,previous,base);
        m.quad(previous,previous+1,base+1,base);
        m.quad(previous+1,previous+2,base+2,base+1);
        m.beam(sample(s,(i-1)/3,1),sample(s,v,1),.075,.075,.12,4);
      }
      previous=base;
    }
    const corner=sample(s,1,1);
    m.beam([x+s*half*.47,y+h,z],[x+s*half*.76,y+h*1.23,z],.105,.045,.14);
    for (const v of sides) {
      for (const t of [0,.36,.72]) {
        m.beam(sample(s,v,t),sample(s,v,Math.min(t+.36,1)),.075,.065,.42);
      }
      m.beam(sample(s,v,1),[corner[0]+s*.16,corner[1]+.25,z+v*(depth+.08)],.086,.02,.14);
    }
  }
  m.beam([x-half*.57,y+h,z],[x+half*.57,y+h,z],.112,.112,.24);
  m.box(x,y-.11,z,w*.76,.18,d*.72,.13);
}

function lantern(m: StageMesh, x: number, y: number, z: number) {
  m.beam([x,y,z],[x,y-.36,z],.024,.024,.14);
  m.beam([x,y-.38,z],[x,y-.88,z],.205,.21,.95,8,Surface.glow);
  for (const dy of [.38,.87]) m.beam([x,y-dy,z],[x,y-dy-.07,z],.18,.18,.14,8);
  m.beam([x,y-.93,z],[x,y-1.18,z],.027,.056,.59,4,Surface.glow);
}

// A sagging cord hanging between the two bridge posts.
export function garland(m: StageMesh, z: number) {
  const knot = (i: number): XYZ => [i*.79, 2.78+.028*i*i, z];
  for (const s of sides) m.beam([s*6.32,-.7,z],knot(8*s),.106,.086,.17);
  for (let i=-7; i<=8; i++) {
    m.beam(knot(i-1),knot(i),.026,.026,.18,4);
    if (i%2===0 && i!==8) lantern(m,...knot(i));
  }
}

export function pavilion(m: StageMesh, x: number, y: number, z: number, width: number, house = false) {
  const w=width*.31, d=width*.23;
  const footing=y>0 && y<1 ? y : 0;
  m.box(x,y-.75-footing,z,width*.78,.88+footing,width*.58,.41);
  m.box(x,y+.12,z,width*.8,.15,width*.59,.68);
  if (house) {
    m.box(x,y+.24,z,w*2,2.1,d*2,.84);
    for (const s of sides) {
      m.box(x,y+.71,z+s*d,w*1.76,1.18,.1,.15);
      for (let j=-2; j<=2; j++) m.box(x+j*w*.32,y+.84,z+s*(d+.06),w*.22,.91,.04,.54);
    }
  }
  for (const s of sides) {
    m.box(x,y+2.32,z+s*d,w*2+.84,.23,.24,.26);
    m.box(x+w*s,y+2.12,z,.24,.19,2*d+.72,.22);
    for (const t of sides) {
      const px=x+s*w, pz=z+t*d;
      m.box(px,y+.25,pz,.45,.25,.45,.49);
      m.beam([px,y+.45,pz],[px,y+2.37,pz],.152,.122,.19,8);
      m.beam([px,y+1.7,pz],[px-s*.52,y+2.29,pz],.087,.087,.27);
      m.box(px,y+2.26,pz,.62,.16,.48,.24);
    }
    if (!house) lantern(m,x+s*(w-.46),y+2.24,z+d);
  }
  roof(m,x,y+2.45,z,width,width*.76,width*.184);
}

export function pagoda(m: StageMesh, x: number, z: number, storeys: number) {
  for (let j=0; j<storeys; j++) {
    const width=6-j*.66, y=j*1.36;
    m.box(x,y-.55,z,width*.59,1.8,width*.51,.59);
    m.box(x,y+.42,z,width*.61,.5,width*.54,.18);
    roof(m,x,y+1.1,z,width,width*.87,1);
  }
  m.beam([x,storeys*1.36,z],[x,storeys*1.36+2,z],.18,.015,.15,7);
}

export function bridge(m: StageMesh, x: number, z: number) {
  const arch=(i: number,s: number,dy: number): XYZ =>
    [x+i*.59,2.46-.016*i*i+dy,z+s*1.02];
  for (const s of sides) {
    m.box(x+8.72*s,-.87,z,3.54,1.026,3.42,.39);
    m.beam(arch(12,s,0),arch(12,s,.86),.115,.09,.29,4);
  }
  for (let i=-12; i<12; i++) {
    m.face(arch(i,-1,0),arch(i,1,0),arch(i+1,1,0),arch(i+1,-1,0),.52);
    m.face(arch(i,-1,-.48),arch(i,1,-.48),arch(i+1,1,-.48),arch(i+1,-1,-.48),.11);
    for (const s of sides) {
      m.face(arch(i,s,0),arch(i+1,s,0),arch(i+1,s,-.48),arch(i,s,-.48),m.between(.28,.47));
      if (i%2===0) {
        m.beam(arch(i,s,0),arch(i,s,.86),.115,.09,.29,4);
        m.beam(arch(i,s,.62),arch(i+2,s,.62),.074,.074,.21,4);
      }
    }
  }
}

export function banner(m: StageMesh, x: number, y: number, z: number, sign: number) {
  m.beam([x,y,z],[x,y+4.55,z],.081,.049,.15);
  m.beam([x,y+4.55,z],[x,y+4.94,z],.103,.01,.86,5,Surface.glow);
  m.beam([x-.22*sign,y+4.27,z],[x+1.43*sign,y+4.27,z],.044,.044,.21);
  for (let i=0; i<=8; i++) {
    const t=i/8, px=x+sign*(.09+1.22*t), pz=z+Math.sin(t*8)*.11;
    const first=m.positions.length/3;
    for (const [v,tone] of [[0,.64],[.04,.18],[.33,.18],[.45,.79],[.55,.76],[.58,.19],[1,.17]]) {
      const tip=v===1 ? Math.abs(t-.5)*.81+(i%2)*.18 : 0;
      m.vertex(px,y+4.25-2.43*v+.6*Math.abs(t-.5)*v-tip,pz,tone,Surface.flag,v);
    }
    if (i) for (let j=first; j<first+6; j++) m.quad(j-7,j,j+1,j-6);
  }
}

export function beacon(m: StageMesh, x: number, z: number) {
  m.box(x,0,z,.83,.28,.83,.48);
  m.beam([x,.27,z],[x,1.04,z],.29,.22,.39,6);
  m.box(x,1,z,.84,.15,.84,.31);
  m.box(x,1.15,z,.56,.52,.56,.97,Surface.glow);
  for (const s of sides) for (const t of sides) m.box(x+s*.28,1.14,z+t*.28,.06,.55,.06,.16);
  m.box(x,1.65,z,.91,.12,.91,.19);
  m.beam([x,1.74,z],[x,2.12,z],.64,.09,.26,4);
}

export function gate(m: StageMesh, x: number, z: number) {
  m.box(x,-.75,z,11,4.38,3.6,.37);
  m.box(x,.34,z+1.83,4.52,3.28,.18,.14);
  for (const s of sides) {
    m.box(x+s*1.05,.68,z+1.95,2.06,2.69,.15,.24);
    m.box(x+s*2.32,.5,z+2,.35,3.22,.4,.17);
    for (let j=0; j<4; j++) {
      m.box(x+s*1.05,.92+j*.68,z+2.06,2.08,.081,.1,.12);
      for (let k=0; k<5; k++) m.box(x+s*(.26+k*.39),.94+j*.68,z+2.13,.061,.061,.06,.72);
    }
    lantern(m,x+s*2.9,3.43,z+2);
  }
  roof(m,x,3.6,z,10.6,5,1.68);
  pavilion(m,x,4.29,z,6.15,true);
}

export function pier(m: StageMesh, x: number, z: number, length: number) {
  for (let i=0; i<length; i++) {
    m.box(x,-.26,z-i*.44,2.28+m.between(-.09,.09),.24,.416,m.between(.36,.55));
    if (i%4===0) for (const side of sides) {
      const px=x+side*.98, pz=z-i*.44;
      m.beam([px,-.9,pz],[px,.79,pz],.114,.115,.22,7);
      m.beam([px,.56,pz],[px,.7,pz],.13,.13,.68,7);
      if (i) m.beam([px,.48,pz],[px,.48,pz+1.76],.026,.026,.17);
    }
  }
}

export function skiff(m: StageMesh, x: number, z: number, scale: number) {
  const at=(u: number,y: number,v: number): XYZ => [x+u*scale,-.53+y*scale,z+scale*(v+.26*u)];
  for (let i=-6; i<=6; i++) {
    const t=i/6, w=.85-.72*t*t, rise=.56+.52*t**4, k=m.positions.length/3;
    for (const s of sides) {
      m.vertex(...at(3*t,rise,s*w),.18,Surface.solid);
      m.vertex(...at(3*t,-.18,s*w*.61),.09,Surface.solid);
    }
    if (i>-6) {
      m.quad(k-4,k-3,k+1,k);
      m.quad(k-2,k-1,k+3,k+2);
      m.quad(k-4,k-2,k+2,k);
      m.quad(k-3,k-1,k+3,k+1);
    }
    if (Math.abs(i)===6) m.quad(k,k+1,k+3,k+2);
  }
  m.beam(at(0,.46,0),at(0,5.7,0),scale*.063,scale*.048,.15);
  for (let i=0; i<7; i++) {
    const t=i/7;
    const sail=(u: number,v: number)=>at(u*(1-.34*v)+v*.71,1.32+3.81*v+u*.27,.37*Math.sin(v*Math.PI));
    m.face(sail(-1.9,t),sail(.71,t),sail(.71,t+1/7),sail(-1.9,t+1/7),.78-.046*(i%2));
    m.beam(sail(-1.94,t),sail(.76,t),.026*scale,.026*scale,.24,4);
  }
  for (const s of sides) m.beam(at(0,5.54,0),at(2.82*s,.89,0),.016*scale,.016*scale,.2,3);
  const tip = at(2.24,2.03,0);
  m.beam(at(2.24,.69,0),tip,.037,.037,.16);
  lantern(m,...tip);
}
