import { StageMesh, Surface, sides, tau } from './stage-mesh.ts';
import type { XYZ } from './stage-mesh.ts';

// Broken vertical fluting and a pale crown give the peaks their ink-wash
// planes. Small boulders use the same profile with fewer ridges.
export function crag(m: StageMesh, x: number, y: number, z: number, w: number, h: number,
                     d: number, tone: number, peak = false) {
  const n = peak ? 14 : 7;
  const drift = m.between(-.28,.28), turn = m.between(0,1);
  const profile = Array.from({length:n},(_,i)=>{
    const a = tau*(i+turn)/n;
    const r = m.between(.78,1.14);
    return { u:Math.cos(a)*r, v:Math.sin(a)*r, light:m.between(.63,1.17) };
  });
  let last = -1;
  for (const [rise,radius] of (peak ? [[0,1],[.28,.78],[.72,.62],[.93,.42],[1,.22]] :
    [[0,.87],[.34,1],[.86,.71],[1,.45]])) {
    const first = m.positions.length/3;
    for (const {u,v,light} of profile) {
      const r = radius*m.between(.86,1.1);
      const shade = (.53+.51*rise-.25*u+.08*v)*light + (rise===1 ? .19 : 0);
      m.vertex(x+w*(u*r+rise*drift), y+h*rise*m.between(.94,1.04),
        z+d*v*r, tone*shade, Surface.cliff, rise);
    }
    if (last!==-1) m.join(last,first,n);
    else m.cap(first,n);
    last=first;
  }
  m.cap(last,n);
}

// Staggered islands all the way around the battlefield. Mist is evaluated
// from actual distance in the material. There is no camera-facing back wall.
export function peaks(m: StageMesh) {
  m.section('Mountain ranges');
  for (let i=0; i<44; i++) {
    const a = tau*i/44, r = m.between(39,55);
    const h = m.between(3,12);
    const x = r*Math.cos(a), z = r*Math.sin(a);
    crag(m,x,-2,z,m.between(4,9),h,m.between(5,9),m.between(.25,.5),true);
    crag(m,x+4,-2,z+3,5,h*.67,5,.33,true);
    if (i%2) crag(m,x*1.47,-2,z*1.47,12,h*1.55,9,.43,true);
  }
}

function needles(m: StageMesh, x: number, y: number, z: number, r: number, tone: number) {
  // Tapered dry-brush fans with gaps between the strokes. Keep each fan
  // attached to its twig, including when it is seen from the other bank.
  for (let j=0;j<5;j++) {
    const a=tau*(j+m.between(-.26,.26))/5, u=Math.cos(a),v=Math.sin(a);
    const k=m.vertex(x,y,z,tone*.6,Surface.leaf);
    const h=r*m.between(-.17,.23),length=r*m.between(.66,1.18);
    for (let i=0;i<9;i++) {
      const b=a+(i-4)*.183, len=length*(i%2?m.between(.59,.86):m.between(.19,.51));
      m.vertex(x+u*length*.35+Math.cos(b)*len,y+h+len*m.between(.04,.36),
        z+v*length*.34+Math.sin(b)*len,tone*m.between(.46,1.61),Surface.leaf);
      if (i) m.indices.push(k,k+i,k+i+1);
    }
  }
}

export function pine(m: StageMesh, x: number, y: number, z: number, size: number, sign = 1) {
  const at = (u: number, v: number, w: number): XYZ => [x+sign*u*size,y+v*size,z+w*size];
  let trunk = at(0,0,0);
  for (let i=1; i<=5; i++) {
    const next = at(i*.16+m.between(-.18,.18),i*.73,m.between(-.15,.15));
    m.beam(trunk,next,size*(.25-i*.036),size*(.21-i*.035),.17,6);
    if (i>1) {
      for (const s of sides) {
        const a = i*1.94 + (s<0 ? Math.PI : 0), reach = size*(6-i)*.41;
        const elbow: XYZ = [next[0]+Math.cos(a)*reach,next[1]+size*.27,next[2]+Math.sin(a)*reach];
        m.beam(next,elbow,size*.095,size*.045,.18);
        for (let j=0; j<4; j++) {
          const tip: XYZ = [elbow[0]+size*Math.cos(a+j*1.6)*.65,elbow[1]+size*m.between(.2,.65),
            elbow[2]+size*Math.sin(a+j*1.6)*.65];
          m.beam(elbow,tip,size*.044,size*.012,.19,3);
          needles(m,...tip,size*m.between(.62,1.16),m.between(.10,.27));
        }
      }
    }
    trunk=next;
  }
}

export function bamboo(m: StageMesh, x: number, z: number, h: number, lean: number, distant=false) {
  const tone=m.between(.13,.34);
  const point=(t: number): XYZ => [x+lean*t*t, -.71+h*t, z+.37*t];
  for (let i=0; i<8; i++) {
    const p=point(i/8), q=point((i+1)/8), r=.102-i*.006;
    m.beam(p,q,r,r*.9,tone,distant?3:5,Surface.leaf);
    if (!distant) m.beam(q,point((i+1)/8+.008),r*1.1,r*1.12,tone*2,5);
    if (i<3) continue;
    const a=i*2.4+h;
    const end: XYZ=[q[0]+1.04*Math.cos(a),q[1]+.61,q[2]+1.04*Math.sin(a)];
    m.beam(q,end,.04,.012,.18,3);
    for (let k=-4; k<=4; k+=distant?2:1) {
      const turn=a+k*.46, u=Math.cos(turn), v=Math.sin(turn), len=m.between(.43,1.24);
      const py=end[1]+m.between(-.25,.25), shade=m.between(.15,.4);
      const j=m.vertex(...end,shade,Surface.leaf);
      for (const side of sides) m.vertex(end[0]+u*len*.42+side*v*.09,py+side*.05,
        end[2]+v*len*.42-side*u*.09,shade*.84,Surface.leaf);
      m.vertex(end[0]+u*len,py-len*.56,end[2]+v*len,shade*1.42,Surface.leaf);
      m.quad(j,j+1,j+3,j+2);
    }
  }
}

export function reeds(m: StageMesh, x: number, z: number, y: number) {
  for (let i=0; i<13; i++) {
    const h=m.between(.28,.95), a=i*2.4, u=Math.sin(a), v=Math.cos(a);
    const tone=m.between(.18,.5);
    const j=m.vertex(x+u*.06,y,z+v*.06,tone*.38,Surface.leaf);
    m.vertex(x+u*.2-v*.045,y+h*.64,z+v*.2+u*.045,tone,Surface.leaf);
    m.vertex(x+u*.65,y+h,z+v*.65,tone*1.51,Surface.leaf);
    m.vertex(x+u*.2+v*.045,y+h*.64,z+v*.2-u*.045,tone,Surface.leaf);
    m.quad(j,j+1,j+2,j+3);
  }
}

export function waterfall(m: StageMesh, x: number, z: number, width: number, height: number) {
  // Flow over the lip, free fall and splash apron are connected strips.
  crag(m,x,-.88,z-1.28,width*.86,height+.82,1.65,.31,true);
  // Split the lip into flows of unequal weight. Each one fans out into
  // the pool instead of terminating on the same horizontal line.
  const steps = 36;
  for (let i=0; i<=steps; i++) {
    const u=i/steps-.5, px=x+u*width;
    const chute=Math.sin(11*u+x)+.5*Math.cos(23*u-x);
    const py=height*(.98-.44*u*u+.025*chute), pz=z+.28*Math.cos(u*7)+.13*chute;
    const tone=m.between(.52,.99)-.15*chute;
    const start=m.positions.length/3;
    for (const [y,d,light] of [[py,-1,.74],[py,0,1],[py-.18,.45,.95],
      [py*.68,1.2,.84],[py*.23,1.56,.98],[.28,2.1,1.15],[.05,3.64,1]]) {
      const runout=d>3 ? .34*chute : 0;
      const drift=-.17*d+.12*Math.sin(y*1.7+x)+.06*chute;
      m.vertex(px+u*d*.40+drift,y,pz+d+runout+m.between(-.08,.08),tone*light,Surface.cascade,u);
    }
    if (i) for (let j=start; j<start+6; j++) m.quad(j-7,j-6,j+1,j);
  }
  // Curved tongues of spray with narrow, broken edges around the foot.
  for (let i=0; i<58; i++) {
    const r=m.between(.14,.48), h=m.between(.11,.39);
    const px=x-.46+m.between(-.64,.64)*width, pz=z+m.between(1.8,3.8);
    const drift=m.between(-.56,.56);
    const start=m.positions.length/3;
    for (let j=0; j<=6; j++) {
      const t=j/6, widthAt=r*(1-.98*t), arc=h*4*t*(1-t);
      for (const s of [-1,0,1]) m.vertex(px+s*widthAt+drift*t,
        -.074+arc*(1-.47*s*s), pz+t*r*2.7, .8+.19*t-.12*s*s, Surface.foam);
      const k=start+j*3;
      if (j) for (let a=k; a<=k+1; a++) m.quad(a-3,a,a+1,a-2);
    }
    // Pinpricks of bright foam above the broken lip. Each has volume
    // when inspected from the opposite bank.
    if (i%2) {
      const p: XYZ=[px+drift*.5,h+m.between(.04,.39),pz+r];
      m.beam(p,[p[0]+.038,p[1]+.09,p[2]+.05],.045,.016,.94,4,Surface.foam);
    }
  }
}
