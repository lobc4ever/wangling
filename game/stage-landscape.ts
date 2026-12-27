import type { Stage } from './waves.ts';
import { StageMesh, Surface, sides, tau } from './stage-mesh.ts';
import { banner, beacon, bridge, garland, gate, pagoda, pavilion, pier, skiff } from './stage-buildings.ts';
import { bamboo, crag, peaks, pine, reeds, waterfall } from './stage-garden.ts';

// The combat datum stays at Y=0. Recess the joints and the stream bed,
// never the soles, hit tests or telegraphs. Each slab has six bevels.
function slab(m: StageMesh, x: number, z: number, w: number, d: number, tone: number, rough: boolean) {
  const chip = rough ? m.between(.29,.69) : m.between(.03,.17);
  const outline = [[-1,-1+chip],[-1+chip,-1],[1,-1],[1,1-chip],[1-chip,1],[-1,1]];
  const start=m.positions.length/3;
  for (const [y,r] of [[-.16,1],[-.023,1],[0,rough?.92:.965]]) {
    for (const [u,v] of outline) m.vertex(x+u*w*r*.5,y,z+v*d*r*.5,
      tone*(y===0?1:y<-.1?.45:.77-.21*u+.09*v),Surface.paving);
  }
  m.join(start,start+6,6);
  m.join(start+6,start+12,6);
  m.cap(start+12,6);
  m.cap(start,6);
}

function floor(m: StageMesh, stage: Stage, id: number) {
  const {left:l,right:r,north:n,south:s}=stage.bounds;
  const paved=id===2 || id===5;
  m.section('River and shallows');
  // A continuous bed runs below the islands. Extend it beyond the furthest
  // top-row ray for all four corners and all eight bearings.
  const water = id===4;
  const y=water ? -.045 : -.54;
  m.face([-145,y,-145],[145,y,-145],[145,y,145],[-145,y,145],.48,Surface.water);

  m.section('Shore');
  const nx=Math.ceil((r-l)*2), nz=Math.ceil((s-n)*2);
  for (let j=0; j<=nz; j++) for (let i=0; i<=nx; i++) {
    const x=l+(r-l)*i/nx, z=n+(s-n)*j/nz;
    const side=Math.min(x-l,r-x,z-n,s-z);
    const occlusion=Math.min(1,side*.42);
    const shoal=water ? .059*Math.sin(1.3*x+.41*z)*Math.sin(z*2.43) : 0;
    const light=(paved?.44:.76)+m.between(-.055,.047)+shoal;
    // Keep all high points below the warning plane and the feet.
    const height=water ? -.026+shoal*.27 : -.032-.032*(1-occlusion);
    const k=m.vertex(x,height,z,light*(.58+occlusion*.42),water?Surface.water:Surface.earth);
    if (i && j) m.quad(k-nx-2,k-nx-1,k,k-1);
  }
  for (const edge of [0,1,2,3]) {
    const length=edge<2?s-n:r-l, count=Math.ceil(length/1.25), sign=edge%2 ? 1 : -1;
    const along=(u: number,off: number)=>edge<2 ?
      [sign<0?l-off:r+off,n+u*length] : [l+u*length,sign<0?n-off:s+off];
    let previous = -1;
    for (let j=0; j<=count; j++) {
      const [x,z]=along(j/count,0), [px,pz]=along(j/count,paved?.03:m.between(.15,1.05));
      const k=m.vertex(x,water?-.05:-.064,z,.42,Surface.solid);
      m.vertex(px,-.94,pz,.12,Surface.solid);
      if (j) m.quad(previous,k,k+1,previous+1);
      previous=k;
      if (j===count) continue;
      const [bx,bz]=along((j+.5)/count,paved?.17:.82);
      if (paved) {
        const w=length/count-.018;
        m.box(bx,-.84,bz,edge<2?.34:w,.94,edge<2?w:.34,m.between(.41,.61));
      } else {
        // The cove and the falls need a continuous waterline at the mouth.
        // Sink small groups into the bank, leaving irregular gaps for reeds.
        if (edge===2 && Math.abs(bx)<(id===3?2.2:6.8)) continue;
        if (m.between(0,1)<.4) continue;
        const size=m.between(.27,.91);
        const [ax,az]=along((j+m.between(.12,.92))/count,size+m.between(.05,.54));
        crag(m,ax,-.75,az,size,.35+size*m.between(.62,1.29),size*.84,m.between(.26,.51));
        if (m.between(0,1)>.52) reeds(m,bx,bz,water?0:-.21);
      }
    }
  }
  if (water) {
    m.section('Broken crests');
    for (let i=0; i<270; i++) {
      const x=m.between(l,r), z=m.between(n,s), w=m.between(.11,.87);
      m.face([x-w,-.006,z],[x,-.006,z-.043],[x+w,-.006,z+.04],[x,-.006,z+.012],
        m.between(.73,.92),Surface.foam);
    }
    return;
  }
  m.section(paved?'Paving':'Stepping stones');
  if (paved) {
    const cols=id===2 ? 10 : 12, rows=id===2 ? 27 : 18;
    const w=(r-l)/cols, d=(s-n)/rows;
    for (let j=0; j<rows; j++) for (let i=0; i<cols; i++) {
      const shade=(i===0 || i===cols-1 || j===0 || j===rows-1) ? .8 : 1;
      slab(m,l+(i+.5)*w,n+(j+.5)*d,w-.016,d-.016,m.between(.68,.79)*shade,false);
    }
  } else {
    for (let j=0; j<(s-n)-1; j++) {
      const z=n+.56+j, centre=Math.sin(z*.38)*(id===1?1.46:-1.23);
      const radius = 1;
      for (let i=-radius; i<=radius; i++) {
        if (m.between(0,1)<(id===1?.83:.58)) continue;
        slab(m,centre+i*1.44+m.between(-.18,.18),z+m.between(-.14,.14),
          m.between(.52,1.12),m.between(.36,.72),m.between(.51,.69),true);
      }
    }
  }
}

function ferry(m: StageMesh, b: Stage['bounds']) {
  m.section('Jetty and junks');
  if (m.place('bank',-.88,-.07,b.north-4.1,.49,.65,.51)) {
    // The front edge of the imported decking runs diagonally. Step up
    // from the shoreline and support the planks along their actual axis.
    for (let i=0; i<4; i++) {
      m.box(3.17+.094*i,-.63,b.north-.18-i*.365,2.42-.09*i,.71+.108*i,.39,.52-.051*i);
    }
    for (let i=0; i<4; i++) for (const s of sides) {
      const x=3.38+i*.78+s*.79, z=b.north-1.32-1.55*i+s*.39;
      m.beam([x,-.81,z],[x,.39,z],.15,.13,.18,7);
    }
  } else pier(m,4.62,b.north-.2,17);
  pier(m,-3.6,b.south+5.6,13);
  skiff(m,1,b.north-8.6,.89);
  skiff(m,b.left-5,-7,.66);
  skiff(m,3.4,b.south+8,.78);
  skiff(m,b.right+5,1,.84);
  m.section('Pine islands');
  for (const s of sides) {
    const x=s<0 ? b.left : b.right;
    for (let j=0; j<5; j++) {
      const z=b.north+3+j*7;
      crag(m,x+s*2.2,-1,z,1.6,2.4,2,.34);
      if (j%2===0) pine(m,x+s*2.2,.62,z,m.between(.7,1.63),-s);
    }
  }
  crag(m,-5.88,-1,b.north-2.79,2.53,2.27,2.07,.25);
  if (!m.place('tree',-6.33,.78,b.north-2.8,.67,.64,.71)) pine(m,-5,.74,b.north-2.6,1.36);
  crag(m,-4.61,-.79,b.north-1.74,1.33,1.55,1.13,.34);
  crag(m,-6.53,-.67,b.north-1.09,1.32,1.04,1.26,.26);
  crag(m,-3.48,-.82,b.north-1.23,.92,1.13,.89,.39);
  for (const [x,z] of [[-9,b.south+4],[14,b.north-5],[-5,b.north-18]]) {
    crag(m,x,-1,z,5,4,4,.37,true);
    pine(m,x,2,z,1.44);
  }
  for (const side of sides) {
    const x=side<0?b.left:b.right;
    for (let j=0; j<10; j++) {
      const z=b.north+1+j*3.36;
      m.beam([x+side*.21,-.65,z],[x+side*.21,.8,z],.14,.11,.22,7);
      m.beam([x+side*.21,.49,z],[x+side*.21,.64,z],.13,.13,.67,7);
    }
  }
}

function town(m: StageMesh, b: Stage['bounds']) {
  m.section('Twin pavilions');
  const quay=m.place('bank',0,0,b.north-3.32,.49,.55,.51);
  if (quay) {
    for (const s of sides) m.box(5.54*s,-.79,b.north-2.23,5.05,.79,4.36,.38);
  } else {
    for (const s of sides) pavilion(m,4.91*s,0,b.north-2,5.42);
  }
  m.section('Canal bridge');
  bridge(m,0,b.north-8);
  garland(m,b.north-5.8);
  m.section('Pagoda and waterside houses');
  pagoda(m,3.67,b.north-14,4);
  for (const side of sides) {
    const x=side<0?b.left:b.right;
    // A continuous timber quay ties the houses to the bridge landings.
    const edge=x+side*5.7;
    m.box(edge,-.87,-4,3.5,.89,53,.35);
    m.box((edge+side*9)*.5,-.88,b.north-8,Math.abs(edge)-9,.96,2.68,.34);
    for (let i=0; i<27; i++) {
      const postX=edge-side*1.62, z=b.north-7.8+i*1.96;
      m.beam([postX,-.8,z],[postX,.65,z],.087,.082,.27);
      if (i && i!==1) m.beam([postX,.51,z],[postX,.51,z-1.96],.049,.054,.24,4);
    }
    pavilion(m,side*5,0,b.south+2.6,6.6);
    for (let i=0; i<6; i++) {
      const z=b.north+3.4+i*6.51;
      pavilion(m,x+side*m.between(6.8,8),m.between(.04,.56),z,6.7,true);
      if (i%2===0) {
        m.box(x+side*.72,-.87,z,1.04,.87,1.04,.36);
        beacon(m,x+side*.72,z);
      }
    }
  }
  if (quay) {
    // The sculpted stairs begin at ground level 2.38 m beyond the edge.
    // A stone landing joins the pavilions without a drop behind the lip.
    for (let j=0; j<4; j++) for (let i=-2; i<=2; i++) {
      m.box(i*1.23,-.72,b.north-.3-j*.6,1.22,.715,.59,m.between(.48,.61));
    }
    for (const s of sides) {
      for (const x of [2,2.76,3.52]) {
        m.box(s*x,-.75,b.north-2.31,.14,1.52,.14,.28);
        m.box(s*x,.77,b.north-2.31,.19,.1,.19,.45);
      }
      for (const y of [.28,.59]) m.box(s*2.76,y,b.north-2.31,1.54,.074,.09,.29);
    }
  } else {
    for (let j=0; j<5; j++) m.box(0,-.7,b.north-.22-j*.42,5.26,.8+.12*j,.42,.58);
  }
}

function grove(m: StageMesh, b: Stage['bounds']) {
  m.section('Scattered bamboo leaves');
  for (let i=0; i<460; i++) {
    const z=m.between(b.north+.3,b.south-.3);
    const x=(i%2?1:-1)*m.between(2.94,b.right-.22);
    const a=m.between(-1.3,.48), w=m.between(.075,.24), u=w*Math.cos(a), v=w*Math.sin(a);
    m.face([x-u,.001,z-v],[x+v*.31,.011,z-u*.31],[x+u,.001,z+v],
      [x-v*.16,.018,z+u*.16],m.between(.43,.71),Surface.leaf);
  }
  m.section('Bamboo and fences');
  for (const side of sides) {
    const x=side<0?b.left:b.right;
    for (let i=0; i<11; i++) {
      const z=b.north+1+i*3.72;
      bamboo(m,x+side*m.between(1.35,2.71),z,m.between(6.3,11),-side*m.between(0,2.53));
      crag(m,x+side*1.32,-.83,z,1.18,2.12,2.52,.36);
    }
    if (!m.place('rail',x+side*.35,0,-1.8,side,1,1.11)) {
      for (let z=b.north; z<b.south; z+=1.95) {
        m.beam([x+side*.3,-.58,z],[x+side*.3,1.3,z],.092,.084,.26);
        for (const y of [.4,.96]) m.beam([x+side*.3,y,z],[x+side*.3,y,z+1.95],.059,.059,.37);
      }
    }
    const z=side<0 ? b.north : b.south;
    for (let i=-6; i<=6; i++) {
      if (side<0 && Math.abs(i)<=1) continue;
      const x=i*1.27;
      bamboo(m,x,z+side*m.between(1.42,5.2),m.between(5.34,10.3),m.between(-2,2));
      crag(m,x,-.85,z+side*2,1.33,m.between(1.21,2.15),1.52,.42);
    }
    for (const s of sides) m.place('cane',s*4.72,-.46,z+side*7,s*.91,.97,.9);
  }
  m.section('Forest shrine');
  for (let i=0; i<10; i++) m.box(.45,-.77,b.north-.24-.48*i,3.6,.79+i*.067,.47,i%2?.49:.54);
  for (const s of sides) {
    const x=.45+s*1.66;
    for (let i=0; i<=4; i++) {
      const z=b.north-.31-i*1.36, y=.81+i*.19;
      m.beam([x,-.21,z],[x,y,z],.081,.081,.22);
      if (i) m.beam([x,y-.13,z],[x,y-.32,z+1.36],.057,.057,.27);
    }
  }
  m.box(.45,-.75,b.north-5.58,4.43,1.44,1.56,.32);
  pavilion(m,.45,.42,b.north-7.95,5.79);
  m.section('Bamboo hills');
  // Root the rear grove in raised ground. Leave the entrance to the shrine clear.
  for (const side of sides) {
    const x=side<0?b.left:b.right;
    m.box(x+side*4.1,-.85,(b.north+b.south)/2,7.6,.86,b.south-b.north+2,.31,Surface.leaf);
    for (let i=0; i<9; i++) {
      const z=b.north+i*4.88;
      bamboo(m,x+side*m.between(4.9,7.2),z,m.between(6.4,11.4),m.between(-1,1),true);
      crag(m,x+side*6.35,-1,z,3.7,m.between(1.8,4.2),4.7,.32);
    }
    const z=side<0?b.north:b.south;
    m.box(0,-.91,z+side*5.5,27,.92,10.65,.32,Surface.leaf);
    for (let i=-6;i<=6;i++) {
      if (side<0 && Math.abs(i)<=1) continue;
      bamboo(m,i*1.93,z+side*m.between(6.3,9.3),m.between(5.1,12.2),m.between(-1,1),true);
      crag(m,i*2.64,-.82,z+side*9.48,3.25,m.between(1.83,4.25),4.38,.32);
    }
  }
}

function pool(m: StageMesh, b: Stage['bounds']) {
  m.section('Gorge');
  for (const s of sides) {
    const x=s<0?b.left:b.right;
    for (let j=0; j<8; j++) {
      const z=b.north+j*5;
      crag(m,x+s*4.25,-1,z,3.35,m.between(3.4,9.5),4,.35,true);
      crag(m,x+s*2,-1,z,1.77,m.between(1.26,3),3,.41);
      if (j%3===0) pine(m,x+s*2,.34,z,1.33,-s);
    }
    for (let j=-4; j<=4; j++) {
      const z=s<0 ? b.north-8 : b.south+5;
      crag(m,j*3.36,-1,z,4,m.between(s<0?7.7:2,10.42),4,.29,true);
    }
  }
  if (!m.place('tree',6,.6,b.north-2.2,-.72,.68,.7)) pine(m,6,.6,b.north-2.2,1.62,-1);
  // Set the pine into the near bank. None of these boulders extend onto
  // the combat plane, even with the random drift of the upper rings.
  crag(m,6,-.73,b.north-2.28,1.59,1.57,1.38,.26);
  crag(m,7.29,-.61,b.north-2.04,1.02,1.86,1.1,.37);
  crag(m,5.23,-.52,b.north-1.51,.86,.93,.91,.34);
  m.place('bank',0,-.2,b.north-1.56,.67,.65,.73);
  m.section('Three cascades');
  waterfall(m,-3.7,b.north-6.18,3.76,6.13);
  waterfall(m,.04,b.north-5.71,3.31,4.61);
  waterfall(m,4.82,b.north-6.31,1.51,6.72);
}

function pass(m: StageMesh, b: Stage['bounds']) {
  m.section('Pass and watchtowers');
  if (!m.place('bank',0,0,b.north-2.65,.56,.56,.55)) gate(m,0,b.north-3.31);
  m.place('tower',0,-.1,b.north-3.61,.82,.72,.86);
  for (const side of sides) {
    const x=side<0?b.left:b.right, z=side<0?b.north:b.south;
    m.box(0,-.84,z+side*2.47,20,.84,4.95,.34);
    m.box(x+side*1.82,-.83,(b.north+b.south)/2,2.15,3.61,b.south-b.north+7,.32);
    for (let row=0; row<5; row++) {
      const block=(b.south-b.north+4)/17;
      for (let i=0;i<17;i++) {
        const centre=b.north-2+(i+.5+.5*(row%2))*block;
        m.box(x+side*.71,row*.55,centre,.16,.53,block-.032,m.between(.28,.42));
      }
    }
    m.box(x+side*1.82,2.58,(b.north+b.south)/2,2.49,.21,b.south-b.north+6,.52);
    for (let i=-10; i<=10; i++) {
      m.box(x+side*1.82,2.77,i*2,2.15,.77,1.21,.44);
      if (i%5===0) banner(m,x+side*1.55,2.77,i*1.76,-side);
    }
    for (const t of sides) {
      m.box(9*t,-.75,z+side*3.15,8.52,3.31,3.66,.35);
      pavilion(m,t*9,2.58,z+side*3.15,6.57,true);
      banner(m,4.12*t,0,z+side*.42,t);
    }
  }
  gate(m,0,b.south+3.18);
  m.section('Twin geese inlay');
  const z=-8.6;
  for (const r of [3.12,3.25,3.81]) {
    for (let i=0; i<=80; i++) {
      const angle=i*tau/80;
      const k=m.positions.length/3;
      for (const d of [r,r+(r===3.25?.105:.042)]) {
        m.vertex(d*Math.cos(angle),.009,z+d*Math.sin(angle),i%10?.42:.7,Surface.solid);
      }
      if (i) m.quad(k-2,k,k+1,k-1);
    }
  }
  if (!m.place('seal',0,.021,z,.51,.21,.51)) {
    for (const s of sides) for (const t of sides) {
      m.face([s*.32,.02,z+s],[s*(.32+t*.87),.02,z+.32*s],[s*(.32+t*1.72),.02,z+1.26*s],
        [s*(.32+t*.87),.02,z+.81*s],.29);
    }
  }
}

export function buildLandscape(stage: Stage, library?: ArrayBuffer) {
  const id=Number(stage.model.slice(-1));
  if (!/^Stage0[1-5]$/.test(stage.model)) throw Error('Unknown landscape '+stage.model);
  const m=new StageMesh(7301+id,library);
  floor(m,stage,id);
  peaks(m);
  [ferry,town,grove,pool,pass][id-1](m,stage.bounds);
  for (const [i,box] of stage.obstacles.entries()) {
    const w=box.right-box.left, d=box.south-box.north;
    const x=box.left+w/2, z=box.north+d/2;
    m.section('Obstacle '+(i+1));
    m.box(x,-.14,z,w,.31,d,.47);
    m.box(x,.17,z,w*.91,.11,d*.91,.67);
    if (id===2) banner(m,x,.28,z,x>0?1:-1);
    else if (!m.place('lamp',x,.28,z,.83,.89,.79)) beacon(m,x,z);
  }
  return m;
}
