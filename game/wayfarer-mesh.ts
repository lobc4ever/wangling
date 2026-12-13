import { Ink } from '../enemy-atlas/assets/Atlas/Ink.ts';
import type { V } from '../enemy-atlas/assets/Atlas/Ink.ts';

// Metres, +Z forward. The crown and the straw canopy are separate landmarks.
export const body = { crown: 1.80, chin: 1.56, collar: 1.51, shoulder: 1.465,
  pelvis: .936, ankle: .082, leg: .437, upper: .316, lower: .281 };
export const tie:V=[.035,.576,-.138];
export const point:V=[0,0,1.085];
const tau=Math.PI*2;
const layers=new WeakMap<Ink,Ink>();
export const bleedOf=(m:Ink)=>layers.get(m);
const grain=(x:number)=>.5+.5*Math.sin(137.7*x+2*Math.sin(x*37.6));
function pigment(m:Ink,p:V,k:number,alpha=1,red=false) {
  m.positions.push(...p);
  if(red) m.colors.push(k,.006*k,.013*k,alpha);
  else m.colors.push(k*.952,k*.99,k,alpha);
  return m.positions.length/3-1;
}
function join(m:Ink,j:number,w:number) {
  m.indices.push(j-w-1,j-w,j,j,j-1,j-w-1);
}
function ribbon(m:Ink,steps:number,path:(u:number,v:number)=>V,tone:number,red=false,alpha=1) {
  for(let i=0;i<=steps;i++) for(let j=0;j<=2;j++){
    const u=i/steps, k=pigment(m,path(u,j-1),tone*(.81+.17*grain(u)+.02*j),
      alpha===1?1:alpha*(j===1?1:0),red);
    if(i && j)join(m,k,3);
  }
}
type Section=[y:number,x:number,z:number,offsetZ?:number,offsetX?:number];
function cloth(m:Ink,rows:Section[],tone:number,n=24,fold=.045,red=false) {
  for(const [r,[y,w,d,z=0,x=0]] of rows.entries())for(let j=0;j<=n;j++){
    const a=(j%n)*tau/n, pleat=Math.sin(9*a+y*3)+.44*Math.cos(5*a-y*4);
    const size=1+fold*pleat, dye=.68-.31*Math.sin(a)+.22*Math.cos(2*a)+.24*pleat;
    const k=pigment(m,[x+Math.sin(a)*w*size,y,z+Math.cos(a)*d*size],
      tone*Math.max(.14,Math.min(1.46,dye*(.82+.27*grain(a+y)))),1,red);
    if(r && j)join(m,k,n+1);
  }
}
function haze(m:Ink) {
  const wet=new Ink(); layers.set(m,wet);return wet;
}
function canopy() {
  const m=new Ink(), wet=haze(m);
  // Broken reed binding, brush bloom and a dry crescent. All grain travels
  // with the local dome. Three tears eat into both sides of the brim.
  const edge=(a:number)=>.512+.006*Math.sin(a*23)+.005*Math.cos(a*31)-
    .073*Math.max(0,1-Math.abs(a-1.09)*14)-.044*Math.max(0,1-Math.abs(a-4.32)*22)-
    .039*Math.max(0,1-Math.abs(a-4.61)*27);
  const surface=(a:number,u:number,h=0):V=>{
    const r=u*(.512+(edge(a)-.512)*u**5);
    return [Math.sin(a)*r,.396-.191*u**.84+.022*u*u*Math.sin(2*a+.6)+.007*u*Math.cos(5*a)+h,Math.cos(a)*r*.96-.02];
  };
  const N=144;
  for(let i=0;i<=18;i++)for(let j=0;j<=N;j++) {
    const a=tau*(j%N)/N, u=i/18, rain=grain(a*3.3+u*.34);
    const wash=.52*Math.cos(a+.83)+.85*u+.22*rain+.065*Math.sin(9*a+u*6);
    const ink=wash>1.08?.011:wash>.92?.055+.11*rain:wash>.78?.28+.33*rain:.73+.23*rain;
    const k=pigment(m,surface(a,u),i===18?.007:ink*(j%6===0?.82:1));
    if(i&&j)join(m,k,N+1);
  }
  for(let j=0;j<N;j++){
    const a=tau*j/N,b=tau*(j+1)/N;
    m.tri(surface(a,1,-.012),surface(b,1,-.012),[0,.36,-.02],9);
    m.quad(surface(a,1),surface(b,1),surface(b,1,-.013),surface(a,1,-.013),7);
    if(j%3===0) {
      const end=.62+.36*grain(j),start=.07+.4*grain(j*.7);
      ribbon(m,9,(u,v)=>surface(a+.006*v+.016*Math.sin(3*u),start+(end-start)*u,.003),
        j%2?.047:.79);
    }
  }
  for(const [a,l,u,w,t] of [[.42,2.5,.91,.038,.965],[3.24,1.64,.82,.034,.017],
    [3.59,1.23,.75,.011,.033],[4.86,1.1,.92,.024,.64],[2.84,1.22,.95,.01,.063]]) {
    ribbon(m,53,(s,v)=>surface(a+s*l,u+.027*Math.sin(5*s)+v*w*Math.sin(Math.PI*s),.005),t);
  }
  for(let j=0;j<7;j++) ribbon(wet,32,(u,v)=>surface(3.5+u*1.95,
    .95+.07*grain(j+u*.3)+v*.09*Math.sin(u*Math.PI),.006),.026,false,.26);
  cloth(m,[[.357,.108,.108,-.02],[.402,.057,.057,-.02],[.403,0,0,-.02]],.043);
  cloth(m,[[.367,.099,.099,-.02],[.381,.081,.081,-.02]],.5,28,.03,true);
  return m;
}
function jacket(){
  const m=new Ink(),wet=haze(m);
  cloth(m,[[-.105,.13,.108],[.008,.185,.129],[.131,.134,.102],[.221,.141,.104],
    [.34,.181,.131,.012],[.437,.201,.123],[.493,.219,.104,-.016],[.552,.14,.097],[.59,.079,.074]],.074,40,.059);
  // Folded travelling coat. The two lapels cross at different heights.
  for(const s of [-1,1]) {
    const lapel=(u:number,v:number):V=>[s*(.102-.208*u)+v*.033*(1-.42*u),
      .555-u*(s<0?.389:.258),.11+.049*Math.sin(u*3.21)+(s<0?.009:0)];
    ribbon(m,22,lapel,s<0?.39:.19);
    ribbon(m,24,(u,v)=>lapel(u,-.71+.14*v).map((v,i)=>i===2?v+.003:v) as V,.76);
    for(let j=0;j<6;j++){
      const start=.51-j*.019, sign=s*(.145-.016*j);
      ribbon(m,10,(u,v)=>[sign*(1-u*.56)+.011*v*Math.sin(Math.PI*u),start-(.25+.05*grain(j))*u,
          -.114-.026*Math.sin(u*Math.PI)],j%2?.011:.119);
    }
    ribbon(wet,16,(u,v)=>[s*(.16+v*.054+.051*u),.46-.38*u,-.01-.14*u],.04,false,.5);
  }
  cloth(m,[[.03,.175,.138],[.085,.153,.127],[.145,.154,.117]],.015,32);
  for(let i=0;i<3;i++) ribbon(m,44,(u,v)=>[.169*Math.sin(tau*u),.063+.023*i+
    .023*Math.sin(tau*u+i)+.005*v,.14*Math.cos(tau*u)],i===1?.31:.113);
  // Frayed belt tag and patinated fastener.
  // Short, torn rain cape over one shoulder. Broken chalk marks follow
  // the folds rather than crossing the silhouette with a uniform border.
  const cape=(u:number,v:number):V=>{
    const a=-.76+v*2.02;
    const rag=.107*grain(v*4)+.073*Math.sin(v*12);
    return [-.087-(.084+.15*u)*Math.cos(a),.563-u*(.238+rag)+.024*Math.sin(Math.PI*u),
      .04+(.123+.022*u)*Math.sin(a)+.009*Math.cos(v*24)];
  };
  for(let j=0;j<=12;j++)for(let i=0;i<=42;i++){
    const v=i/21-1,u=j/12;
    const k=pigment(m,cape(u,v),(.062+.16*grain(v*.32))*(.63+.31*Math.cos(v*23+u*2))*(1-u*.79));
    if(i&&j)join(m,k,43);
  }
  for(let i=0;i<19;i++)ribbon(m,13,(t,v)=>{
    const p=cape(.16+t*(.61+.35*grain(i)),.97-i*.106+v*.016*Math.sin(t*3.14));
    p[0]-=.009;return p;
  },i%5===0?.46:i%2?.12:.008);
  for(let i=0;i<4;i++){
    const s=.12+i*.017;
    ribbon(m,10,(u,v)=>[-s-.032*u+.007*v,.46-.38*u,.121+.045*Math.sin(u*Math.PI)],i%2?.061:.22);
  }
  m.diamond(-.091,.092,.128,.041,.034,104);
  m.diamond(-.091,.092,.135,.024,.018,22);
  for(let i=0;i<3;i++) ribbon(m,8,(u,v)=>[-.126-.061*u-.015*i+v*.01,
    .074-u*(.231-.046*i),.124+.037*u],i?.124:.39);
  cloth(m,[[.49,.105,.121],[.534,.158,.142],[.585,.146,.126],[.637,.104,.094]],.54,36,.083,true);
  for(let j=0;j<3;j++) ribbon(m,30,(u,v)=>[.154*Math.sin(tau*u),.541+.022*j+.017*Math.cos(tau*u+j)+.011*v,
    .142*Math.cos(tau*u)],j===1?.29:.81,true);
  return m;
}
function face(){
  const m=new Ink();
  for(let i=0;i<14;i++) {
    const side=i%2?1:-1;
    ribbon(m,9,(u,v)=>[side*(.063+.011*Math.sin(3*u+.7*i)+.02*u+.005*v),
      .188-u*(.236+.052*grain(i)),.087-.011*i+.014*u*u],i%3?.009:.064);
  }
  for(let i=0;i<4;i++)ribbon(m,8,(u,v)=>[(u-.5)*.124,.017+i*.013+u*.024+v*.009,
    .119-.026*(2*u-1)**2],i%2?.026:.049);
  cloth(m,[[0,.046,.062,.04],[.042,.064,.086,.02],[.103,.078,.103,.013],
    [.181,.09,.091],[.222,.071,.071],[.24,.022,.031],[.24,0,0]],.007,24,.015);
  // No features. Faded edge of a hood and loose fibres below the ears.
  for(const s of [-1,1])for(let i=0;i<3;i++)
    ribbon(m,9,(u,v)=>[s*(.066+.009*i+.016*Math.sin(4*u))+.013*v*(1-u),
      .206-u*(.257+.036*i),.066-.038*i-.074*u*u],i?.018:.092);
  return m;
}
// Three overlapping bands per half. The last edge is cut on the bias.
function skirt(side:number,level:number){
  const m=new Ink(),wet=haze(m);
  const sheet=(t:number,u:number):V=>{
    const v=(level+t)/3, f=(1+side*u)*.5;
    const tear=level===2?t**4*(.081*grain(8*f)+.043*Math.sin(f*18+side)+.088*Math.max(0,1-Math.abs(.65-f)*26)):0;
    return [side*(.013+.083*v)+u*(.119+.066*v),
      -.261*t+tear-.048*t*f+.039*Number(level===0)*(1-t),.071*f-.101*Math.sin(f*2.8)+.027*Math.cos(14*f+v*1.45)-.029*v];
  };
  for(let j=0;j<=8;j++)for(let i=0;i<=32;i++){
    const t=j/8,u=i/16-1;
    const shade=.012+.066*(.5+.5*Math.cos(u*7+t*.4+level*.4))**2;
    const k=pigment(m,sheet(t,u),shade*(.54+grain(u+t*.026))*(1+.59*level*t));
    if(i&&j)join(m,k,33);
  }
  for(let i=0;i<7;i++)ribbon(m,12,(t,v)=>{
    const p=sheet(t,(.962-i*.068+.012*v)*side);
    p[2]-=.004;return p;
  },i===1?.41:i%2?.066:.012);
  for(let i=0;i<6;i++)ribbon(wet,12,(u,v)=>{
    const p=sheet(u,-1+i*.38+.21*v);
    p[1]-=u*u*(level===2?.124:.038);p[2]-=.012; return p;
  },.024+i*.014,false,.41);
  return m;
}
function limb(leg:boolean,proximal:boolean) {
  const m=new Ink(),wet=haze(m);
  const r=leg?(proximal?.107:.076):(proximal?.099:.068);
  const profile=leg?(proximal?[.81,1,1,.88,.74,.63]:[.86,1,.95,.72,.56,.62]):
    (proximal?[.72,1,.92,.99,1.19,1.37]:[1,.93,.84,.68,.58,.73]);
  cloth(m,profile.map((v,i)=>[i*.226-.069,r*v,r*v*(leg?1.08:1)]),leg?.038:.066,28,.077);
  m.oval([0,.025,0],r*.84,.169,r*.81,leg?8:18,14);
  if(proximal&&!leg){
    cloth(m,[[.914,.13,.13],[1.058,.143,.143],[1.06,.076,.076]],.017,32);
    cloth(m,[[.882,.135,.135],[.925,.139,.139]],.31,32,.04);
  }else if(!proximal){
    for(let i=0;i<7;i++) {
      const y=.14+.111*i, w=r*(1.09-i*.068);
      ribbon(m,25,(t,v)=>[Math.sin(t*tau)*w,y+.074*v+.095*Math.sin(t*tau+i*.7),Math.cos(t*tau)*w*1.12],
        i%3===0?.073:leg?.142:.245);
    }
    cloth(m,[[.82,r*.72,r*.76],[.95,r*.77,r*.79]],.013,22);
  }
  for(let j=0;j<6;j++)ribbon(wet,10,(u,v)=>{
    const a=j*tau/6+u*.5,w=r*(profile[Math.round(u*5)]+.39*v);
    return [Math.cos(a)*w,u*1.07,Math.sin(a)*w];
  },.05,false,.38);
  return m;
}
function boot(){
  const m=new Ink();
  cloth(m,[[-.082,.06,.123,.056],[-.055,.064,.138,.068],[-.017,.059,.123,.054],[.041,.051,.063],[.1,.058,.054]],.02,24,.02);
  cloth(m,[[-.078,.063,.132,.063],[-.064,.065,.136,.063]],.084,24,.012);
  return m;
}
function glove(){
  const m=new Ink();
  m.oval([0,-.032,.002],.043,.078,.047,10);
  for(let i=0;i<4;i++)m.oval([-.017+i*.011,-.061,.038],.012,.034,.019,18,8);
  m.oval([.032,-.023,.022],.022,.038,.028,43,8);
  return m;
}
function edge(){
  const m=new Ink();
  for(const s of [-1,1]) {
    const p=(u:number,v:number):V=>[v*.045*(1-u**6),s*.018*(1-u)*(.92-Math.abs(v)),.112+u*.973];
    for(let i=0;i<16;i++) for(let j=0;j<=4;j++){
      const v=[-1,-.84,-.17,.58,.83,1],t=[.004,.072,.92,.21,.014];
      m.quad(p(i/16,v[j]),p((i+1)/16,v[j]),p((i+1)/16,v[j+1]),p(i/16,v[j+1]),t[j]*255);
    }
  }
  m.stroke([[0,0,-.188],[0,0,.13]],.019,16);
  m.stroke([[-.104,0,.104],[0,0,.09],[.104,0,.104]],[.009,.025,.009],54);
  return m;
}
export function cutCloth(){
  return {coat:jacket(),mask:face(),hat:canopy(),thigh:limb(true,true),shin:limb(true,false),
    sleeve:limb(false,true),cuff:limb(false,false),hand:glove(),foot:boot(),edge:edge(),
    hems:[-1,1].map(s=>[0,1,2].map(i=>skirt(s,i)))};
}
