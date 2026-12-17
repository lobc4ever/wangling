import type { Stage } from './waves.ts';

// One sheet at a time. Origin (0,-2) in the same X/Z coordinates as collision.
// No per-frame raster work and no shared game RNG.
export const sheet = { width:40, height:56, z:-2, density:48, mist:'#375153' };
type Pair=[number,number];
const tau=Math.PI*2;
export function groundArt(canvas:HTMLCanvasElement,stage:Stage,density=sheet.density) {
  const {width,height,z:mid}=sheet;
  canvas.width=width*density; canvas.height=height*density;
  const g=canvas.getContext('2d')!;
  g.scale(density,density);
  g.translate(width/2,height/2-mid);
  g.lineJoin=g.lineCap='round';
  const {left:L,right:R,north:N,south:S}=stage.bounds;
  const id=Number(stage.model.slice(-1));
  let seed=719+id;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const signed=()=>rand()*2-1;
  const pick=(arr:string[])=>arr[Math.floor(rand()*arr.length)];
  const [floor,outside,shadow,light,accent]=[
    ['#d2d5bd','#376466','#36585a','#fff6cd','#b55a2c'],
    ['#d7b990','#345453','#674132','#fff2c6','#a63617'],
    ['#b8c7a0','#254536','#315541','#f8f7b5','#577333'],
    ['#8eb1b6','#1d4756','#244759','#d5fbf0','#f2e9ce'],
    ['#b6a69d','#443638','#463740','#ffdda6','#942913'],
  ][id-1];
  const box=(x:number,y:number,w:number,h:number,c:string)=>{
    g.fillStyle=c; g.fillRect(x,y,w,h);
  };
  function stroke(points:Pair[],c:string,w=0) {
    g.beginPath();
    for(const [x,y] of points) g.lineTo(x,y);
    if(w) { g.strokeStyle=c; g.lineWidth=w; g.stroke(); }
    else { g.closePath(); g.fillStyle=c; g.fill(); }
  }
  function wash(x:number,y:number,r:number,c:string,aspect=1) {
    g.save(); g.translate(x,y); g.scale(1,aspect);
    const grad=g.createRadialGradient(0,0,0,0,0,r);
    grad.addColorStop(0,c); grad.addColorStop(1,c.slice(0,7)+'00');
    g.fillStyle=grad; g.fillRect(-r,-r,r*2,r*2); g.restore();
  }
  function leaf(x:number,y:number,a:number,h:number,w:number,c:string) {
    const dx=Math.cos(a),dy=Math.sin(a);
    stroke([[x,y],[x+dx*h*0.28-dy*w,y+dy*h*0.28+dx*w],[x+dx*h*0.66-dy*w*0.7,y+dy*h*0.66+dx*w*0.7],
      [x+dx*h,y+dy*h],[x+dx*h*0.42+dy*w*0.55,y+dy*h*0.42-dx*w*0.55]],c);
  }
  function stone(x:number,y:number,w:number,h:number,c:string,shade=shadow) {
    const rim:Pair[]=[];
    for(let i=0;i<9;i++){
      const a=tau*i/9, r=0.75+rand()*0.29;
      rim.push([x+Math.cos(a)*w*r,y+Math.sin(a)*h*r]);
    }
    stroke(rim.map(([u,v])=>[u+0.04,v+h*0.27]),shade+'9c');
    stroke(rim,c);
    stroke(rim.slice(5,9),light+'9b',0.036);
    stroke([rim[3],[x-w*0.18,y+h*0.14],rim[1]],shade+'31');
  }
  function twig(x:number,y:number,a:number,h:number,w:number,color:string,bamboo=false) {
    const points:Pair[]=[];
    for(let j=0;j<8;j++){
      a+=signed()*0.33;
      x+=Math.cos(a)*h/8; y+=Math.sin(a)*h/8;
      points.push([x,y]);
      if(j) stroke(points.slice(-2),color,w*(1-j/8));
      if(j<2) continue;
      const sign=j%2?1:-1;
      const u=x+Math.cos(a+sign)*h*0.19,v=y+Math.sin(a+sign)*h*0.19;
      stroke([[x,y],[u,v]],color,w*0.18);
      for(let k=0;k<(bamboo?6:19);k++){
        const turn=bamboo ? a+sign*0.84+signed()*1.1 : rand()*tau;
        const r=h*(bamboo?0.21:0.109)*(0.3+rand());
        leaf(u,v,turn,r,bamboo?0.094:0.041,color);
      }
    }
  }
  function ripple(x:number,y:number,r:number,c:string) {
    const a=rand()*tau;
    for(let j=0;j<3;j++){
      const n=6+Math.floor(rand()*15);
      const pts:Pair[]=[];
      const radius=(1+0.115*j)*r;
      for(let i=0;i<n;i++){
        const angle=a+i*0.12+j*2.13;
        pts.push([x+radius*Math.cos(angle),y+radius*0.68*Math.sin(angle)]);
      }
      stroke(pts,c,j===1?0.046:0.024);
    }
  }
  const paved=id===2 || id===5;
  box(-20,-30,40,56,outside);
  for(let i=0;i<410;i++) wash(signed()*20,mid+signed()*28,0.6+rand()*5,pick([light+'24','#07191b55',shadow+'50']),0.23+rand());
  if(id!==3 && id!==5) for(let i=0;i<2400;i++) {
    const x=20*signed(),y=mid+28*signed();
    const r=rand()*1.6;
    stroke([[x,y],[x+0.51*r,y-0.06],[x+0.72*r,y],[x+r,y-0.04]],light+'42',0.014+rand()*0.026);
    if(i%20===0) ripple(x,y,r,light+'51');
  }
  // The lip is the movement limit. Chipped stones and broken foam extend outward only.
  if(paved) box(L-0.18,N-0.18,R-L+0.36,S-N+0.36,'#322a27c7');
  box(L,N,R-L,S-N,floor);
  g.save(); g.beginPath(); g.rect(L,N,R-L,S-N); g.clip();
  if(paved) {
    const tileW=id===2?2.96:2.36, tileH=id===2?1.38:2.36;
    for(let row=-18;row<=15;row++) for(let col=-6;col<=6;col++) {
      const x=(col+(id===2?(row&1)*0.5:0.5))*tileW,y=row*tileH;
      const chip=rand()*0.2;
      box(x,y,tileW,tileH,rand()>0.5?light+'36':shadow+'1a');
      stroke([[x,y+tileH],[x,y+chip],[x+chip,y],[x+tileW,y]],shadow+'b0',0.044);
      stroke([[x+0.04,y+tileH],[x+0.04,y+chip+0.03],[x+0.04+chip,y+0.052],[x+tileW,y+0.052]],light+'bf',0.044);
      if(rand()<0.47) stroke([[x,y+chip],[x+chip*3,y+0.16],[x+chip*2,y+0.23],[x+rand(),y+0.64]],shadow+'72',0.028);
      if(id===2 && Math.abs(x)>6) {
        box(x,y,tileW,tileH,'#9e4a2426');
        for(let k=0;k<4;k++) box(x,y+k*tileH/4,tileW,0.046,'#74462786');
      }
    }
  } else if (id===1 || id===3) {
    // A worn causeway set in sand, or stepping stones meandering through bamboo.
    for(let j=0;j<46;j++) {
      const y=N+j*0.94, x=Math.sin(y*0.39)*1.58+(id===1?1.1:-0.94);
      wash(x,y,4.4,light+'4a',0.9);
      if(id===1) {
        for(let i=-2;i<=2;i++) {
          if(rand()<0.27) continue;
          const u=x+i*1.66+signed()*0.17;
          const z=y+signed()*0.084;
          const edge:Pair[]=[[u-0.82,z-0.28],[u-0.48,z-0.46],[u+0.73,z-0.41],[u+0.83,z+0.19],
            [u+0.59,z+0.45],[u-0.78,z+0.39],[u-0.82,z-0.28]];
          stroke(edge,pick(['#82999748','#b5aa874e','#70878836']));
          stroke(edge.slice(2),shadow+'60',0.039); stroke(edge.slice(0,3),light+'c4',0.044);
          if(rand()>0.4)stroke([[u-0.43,z-0.42],[u-0.29,z-0.1],[u-0.17,z-0.13],[u+0.05,z+0.04]],shadow+'72',0.028);
        }
      } else {
        for(let k=-1;k<=1;k++)stone(x+1.64*k+0.36*signed(),y+0.13*signed(),0.7+0.4*rand(),0.48,pick(['#94a388','#bcc1a7','#d1ceaa']));
      }
    }
  } else {
    for(let i=0;i<310;i++){
      const x=signed()*12,y=signed()*20;
      stone(x,y,rand()*1.42,rand()*0.76,pick(['#83a7ab','#8da8a6','#a4b6b7']),'#4d7985');
    }
    box(L,N,R-L,S-N,'#78aab49a');
    for(let i=0;i<520;i++){
      const x=signed()*12,y=signed()*20;
      const line:Pair[]=[];
      for(let j=0;j<8;j++)line.push([x+j*0.23,y+0.09*Math.sin(j*0.8+x)]);
      stroke(line,pick(['#f4ffeb7a','#40647e42']),0.013+rand()*0.042);
      if(i%5===0)ripple(x,y,0.24+rand(),light+'a3');
    }
  }
  for(let i=0;i<390;i++) {
    const x=L+rand()*(R-L),y=N+rand()*(S-N);
    wash(x,y,0.6+rand()*3.8,pick([light+'4d',shadow+'2e',light+'37']),0.5+rand());
  }
  if(id===5) {
    g.save();g.translate(0,-8.6);
    for(const r of [2.84,3.14,3.38,4.18,4.24]){
      g.beginPath();g.arc(0,0,r,0,tau);g.strokeStyle=r===3.14?'#975a35aa':'#674e47a6';g.lineWidth=r===3.14?0.17:0.05;g.stroke();
    }
    for(let i=0;i<24;i++){
      g.rotate(tau/24);
      stroke([[-0.45,3.83],[0,3.44],[0.45,3.83],[0,4.1]],i%2?'#9261348a':'#f6cd8794');
    }
    for(let i=0;i<2;i++) {
      g.rotate(Math.PI);
      stroke([[-2.43,0.29],[-1.34,-0.19],[-0.46,0.04],[0.49,-1.62],[1.66,-1.84],[1,-1.45],[0.45,-0.4],
        [1.58,-0.77],[1.99,-0.63],[0.08,0.26],[-1.24,0.09]],'#6145388f');
    }
    g.restore();
  }
  for(let side=0;side<4;side++){
    const vert=side<2, start=side%2===0, x=side===1?R:L,y=side===3?S:N, sign=start?1:-1;
    const inset=vert?5:4;
    const gradient=g.createLinearGradient(x,y,x+(vert?sign*inset:0),y+(vert?0:sign*inset));
    gradient.addColorStop(0,shadow+'c4');gradient.addColorStop(1,shadow+'00');
    g.fillStyle=gradient;g.fillRect(x,y,vert?sign*inset:R-L,vert?S-N:sign*inset);
    if(id===2 || id===5) {
      for(const w of [0.2,0.34,1.13,1.18]) {
        box(x+(vert?sign*w:0),y+(vert?0:sign*w),vert?0.054:R-L,vert?S-N:0.054,light+'bb');
      }
    }
  }
  if(id===1 || id===3 || id===4) for(const s of [-1,1]) {
    const edge=s<0?L:R;
    for(let i=0;i<8;i++) {
      const h=4.42+rand()*4;
      twig(edge,N+i*5.3,s===1?2.58:0.43,h,0.3,shadow+'40',id===3);
      if(id===1) {
        const x=edge-signed()*0.62, y=N+i*4.8;
        twig(x,y,s>0?3.4:-0.29,4.5,0.36,'#213e427a');
        twig(x,y,s>0?3.04:-0.08,3.1,0.24,'#25414188');
      }
      if(id===3) {
        const x=edge-s*rand()*8;
        stroke([[x,N],[x+0.36*(S-N),S]],'#24463221',0.25+rand()*0.42);
        twig(x,N+4.9*i,1+signed(),5,0.14,'#3153324b',true);
      }
    }
  }
  if(id===2) for(let i=0;i<12;i++){
    wash((i%2?1:-1)*5.9,N+2+i*3.2,4,'#ff8e206e');
  }
  // Granulation, dry scuffs and flecks of gold leaf at the native sheet resolution.
  for(let i=0;i<12500;i++) {
    const x=L+rand()*(R-L),y=N+rand()*(S-N);
    const w=0.013+rand()**4*0.11;
    const c=pick([shadow+'49',light+'a1',shadow+'39']);
    if(i%10)box(x,y,w,rand()*0.045+0.012,c);
    else leaf(x,y,signed()*0.34,w*3,w*0.26,c);
    if(i%59===0) {
      const r=rand()*0.46+0.12;
      const a=rand()*tau;
      leaf(x,y,a,r,r*0.2,accent+'ba');
      if(id===5) for(let j=-2;j<=2;j++)leaf(x,y,a+j*0.53,r*(1-Math.abs(j)*0.21),r*0.16,accent+'c1');
    }
  }
  g.restore();
  // Banks are seeded from the very same four sides, with irregular rocks beyond the lip.
  for(let side=0;side<4;side++) {
    const vertical=side<2, sign=side%2===0?-1:1;
    const edge=(t:number,d:number):Pair=>vertical?[(sign<0?L:R)+sign*d,N+t]:[L+t,(sign<0?N:S)+sign*d];
    const len=vertical?S-N:R-L;
    for(let t=0;t<len;) {
      const d=Math.min(len-t,0.36+rand()*1.17);
      if(paved) {
        stroke([edge(t,0),edge(t+d-0.04,0),edge(t+d-0.045,0.28),edge(t,0.28)],pick(['#6b6153','#574e43','#807765']));
        stroke([edge(t+0.03,0.05),edge(t+d-0.07,0.05)],'#cec7a9',0.04);
      } else {
        const c = id===3 ? '#476444' : id===4 ? '#83ccd4' : '#9eb6a1';
        stroke([edge(t,0),edge(t+d*0.46,-0.18*rand()),edge(t+d,0),edge(t+d,0.12),
          edge(t+0.63*d,0.06+rand()*0.21),edge(t,0.22)],c+'a4');
        for(let j=0;j<7;j++){
          const [x,y]=edge(t+rand()*d,0.14+signed()*0.27);
          stone(x,y,0.032+rand()*0.12,0.03+rand()*0.08,pick([c,shadow,light]));
        }
      }
      t+=d;
    }
    for(let k=0;k<3;k++) {
      const foam:Pair[]=[];
      for(let j=0;j<110;j++)foam.push(edge(j*len/109,0.18+k*0.29+rand()*0.12+0.12*Math.sin(j*0.3)));
      stroke(foam,light+'65',0.025+k*0.01);
    }
    for(let t=0;t<len;t+=0.21+rand()*0.4){
      const w=0.22+rand()*0.64;
      const [x,y]=edge(t,w*0.82+rand()*0.48);
      if(id===1 && rand()<0.46) continue;
      stone(x,y,w,w*0.84,pick([shadow,'#56645c','#65726b','#384f4d']));
      if(id===3 || rand()<0.25) for(let j=0;j<12;j++) {
        leaf(x,y,rand()*tau,rand()*1.03+0.26,0.087,pick(['#304335','#234239','#7a8856','#b7b46f']));
      }
    }
    if(id===3 || id===5) for(let t=0;t<len;t+=1.75){
      const [x,y]=edge(t,1.3+rand());
      twig(x,y,rand()*tau,3+rand()*2,0.19,rand()<0.5?'#142e29bf':id===3?'#62804bb9':'#984024be',id===3);
    }
  }
  // Reflections break up the water beyond the ford. Strong pigments stay off the playable path.
  if(id===1 || id===4) {
    for(const s of [-1,1]) {
      const x=s<0?L:R;
      for(let i=0;i<9;i++) {
        const y=N+4.6*i;
        twig(x+s*5.3,y,s<0?-0.35:3.57,4.25,0.26,'#102e32a1');
        twig(x+s*3.8,y+0.85,s<0?0.84:2.9,3.3,0.17,'#172f35c9');
        for(let j=0;j<17;j++) {
          const u=x+s*(0.53+rand()*4.14),v=y+rand()*2;
          leaf(u,v,signed()*0.05,0.43*s,0.036,light+'85');
        }
      }
    }
  }
  if(id===4) {
    for(let i=0;i<300;i++) {
      const x=signed()*10.6;
      const h=rand()*0.94;
      const y=N-0.58-h;
      stroke([[x*0.91,y-6],[x,y],[x+signed()*0.38,y+0.54]],pick(['#c5f9ec47','#9fd7df50','#20496054']),0.02+rand()*0.16);
      wash(x,y,0.66,light+'5e',0.62);
    }
  }
  for(const b of stage.obstacles) {
    const w=b.right-b.left, h=b.south-b.north, x=b.left, y=b.north;
    box(x,y,w,h,'#1a2523');
    box(x+0.06,y+0.06,w-0.12,h-0.19,'#8f8065');
    box(x+0.13,y+0.13,w-0.26,h-0.39,'#403a2f');
    const u=x+w/2,v=y+h/2;
    wash(u,v,1.4,'#ff9c16e0');
    box(u-0.27,v-0.39,0.54,0.51,'#ffdd89');
    stroke([[x,v-0.33],[u,v-0.84],[x+w,v-0.33],[u,v-0.11]],'#342d29');
    stroke([[x,v-0.33],[u,v-0.11],[x+w,v-0.33]],light,0.044);
  }
  for(let side=0;side<4;side++) {
    const x=side===1?20:-20,y=side===3?26:-30,sign=side%2?-1:1;
    const gradient=g.createLinearGradient(x,y,x+(side<2?sign*6:0),y+(side<2?0:sign*6));
    gradient.addColorStop(0,sheet.mist);gradient.addColorStop(1,sheet.mist+'00');
    g.fillStyle=gradient;g.fillRect(x,y,side<2?sign*6:40,side<2?56:sign*6);
  }
}
