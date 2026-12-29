// Compare emitted geometry, including the authored SJ08 wash and birth seams.
// node tools/integration/compare-water.mjs <rc.2 Source> <Creator/assets/VFX/RigData.ts> [report.json] [--flow]
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {readFile,writeFile} from 'node:fs/promises';
const [base, rig, output] = process.argv.slice(2).filter(arg=>arg!=='--flow');
const flow=process.argv.includes('--flow');
const source=resolve(import.meta.dirname,'../..');
async function load(src) {
  const {outputFiles} = await build({
    stdin:{contents:"export * from './System';export * from './Water';",resolveDir:resolve(src,'creator/VFX')},
    bundle:true,format:'esm',write:false,
    plugins:[{name:'rig',setup(api){api.onResolve({filter:/^\.\/RigData$/},()=>({path:resolve(rig)}));}}],
  });
  const {InkSystem,HeroPose}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
  const system=new InkSystem(), pose=new HeroPose();
  system.view.angle(0.12,38*Math.PI/180);
  function frame(i,quality) {
    const ms=(i<128?i:i*2-128)*1000/60, t=ms/1000, yaw=1.5*Math.sin(t*5);
    const x=1.4*Math.cos(3*t), z=1.3*Math.sin(5*t);
    pose.root.set(x,0,z,yaw);
    pose.edge.set(x,0.84,z+0.25,yaw+0.8);
    for(let j=0;j<pose.joints.length;j++) pose.joints[j].set(x+0.12*Math.cos(j+t),0.7+0.3*Math.sin(j+2*t),z,yaw);
    pose.washCount=pose.wash.length;
    for(let j=0;j<pose.wash.length;j++) pose.wash[j].set(x,0.85,z,yaw+0.06*j);
    const hero={clip:['Three_Beats','Recoil','Roll','Run_Attack','Run_Long_Attack'][Math.floor(t)%5],
      speed:i%80<35?6:0, elapsedMs:ms%1000, pose};
    system.quality=quality;
    const before=performance.now();
    system.draw({ms,hero,chargeAt:flow && i>=72 && i<116 ? 1200 : null});
    return performance.now()-before;
  }
  return {system,frame};
}
const a=await load(base), b=await load(source);
const quality=['high','medium','low','off'];
const report={comparedBytes:0,bench:{}};
// The rc.2 field contains ten body streams, 98 emission sites, two
// blade strands, then any attack splashes. Only connected water can
// change shape. Verify each free quad, including every fourth body
// particle and the separate outer lane of both blade strands.
function compareShape(q,i,key,src,dst) {
  const [steps,perSite,edge,lanes]={
    high:[252,4,100,4],medium:[144,2,60,4],low:[48,1,24,2],
  }[q];
  const stride=4*3*Float32Array.BYTES_PER_ELEMENT;
  function same(first,end,label) {
    const a=first*stride, b=end*stride;
    assert.ok(b<=src.length && src.subarray(a,b).equals(dst.subarray(a,b)),
      q+' '+i+' '+label+' '+first+' '+key);
    report.comparedBytes+=b-a;
  }
  for(let at=3;at<8*steps;at+=4) same(at,at+1,'free drop');
  const blade=10*steps+98*perSite;
  same(8*steps,blade,'brim and body drops');
  const end=blade+2*lanes*edge;
  if(lanes===4) {
    same(blade+3*edge,blade+4*edge,'inner blade spray');
    same(blade+7*edge,end,'outer blade spray');
  }
  same(end,src.length/stride,'slash');
  if(key==='positions') {
    const waistAndChest=4*steps*stride;
    assert.ok(!dst.subarray(0,waistAndChest).equals(src.subarray(0,waistAndChest)),q+' '+i+' missing current');
    report.reshapedFrames++;
  }
}
if(flow){
  const shader=async dir=>(await readFile(resolve(dir,'creator/VFX/Ink.effect'),'utf8')).replaceAll('\r\n','\n');
  assert.equal(await shader(source),await shader(base),'Original ink, field and low-quality dye shaders');
  report.particleFrames=0;
  report.reshapedFrames=0;
  report.shaderMatched=true;
}else report.equalFrames=0;
for (const q of quality) {
  for (let i=0;i<240;i++) {
    a.frame(i,q); b.frame(i,q);
    assert.equal(b.system.water.count,a.system.water.count);
    assert.equal(b.system.water.mistCount,a.system.water.mistCount);
    for(const batch of ['geometry','field']) {
      const expected=a.system[batch], actual=b.system[batch];
      assert.equal(actual.vertices,expected.vertices);
      assert.equal(actual.elements,expected.elements);
      for(const [key,n] of Object.entries({positions:3,normals:3,uvs:2,colors:4,indices16:0})) {
        const length=n?actual.vertices*n:actual.elements;
        const view=data=>Buffer.from(data.buffer,data.byteOffset,length*data.BYTES_PER_ELEMENT);
        // Check all pigment, density, highlight, age, UV and index buffers,
        // as well as the entire mist / combat batch, without exceptions.
        if(flow && q!=='off' && batch==='field' && (key==='positions'||key==='normals')){
          assert.ok(actual[key].subarray(0,length).every(Number.isFinite),q+' '+i+' non-finite '+key);
          compareShape(q,i,key,view(expected[key]),view(actual[key]));
          continue;
        }
        if(!view(actual[key]).equals(view(expected[key]))) {
          const index=actual[key].subarray(0,length).findIndex((v,j)=>!Object.is(v,expected[key][j]));
          throw Error(JSON.stringify({q,i,batch,key,index,actual:actual[key][index],expected:expected[key][index]}));
        }
        report.comparedBytes+=view(actual[key]).length;
      }
    }
    if(flow)report.particleFrames++;
    else report.equalFrames++;
  }
  const samples=[[],[]];
  for(let i=0;i<720;i++) {
    for(let j=0;j<2;j++) {
      const k=(i+j)%2;
      const duration=(k?b:a).frame(i%240,q);
      if(i>=120)samples[k].push(duration);
    }
  }
  const stats=values=>{
    values.sort((a,b)=>a-b);
    const p=f=>+values[Math.ceil(f*values.length)-1].toFixed(4);
    return {n:values.length,p50:p(.5),p95:p(.95)};
  };
  report.bench[q]={rc2Ms:stats(samples[0]),currentMs:stats(samples[1])};
}
console.log(flow?report.particleFrames:report.equalFrames,report.comparedBytes,report.bench);
if(output)await writeFile(output,JSON.stringify(report,null,2)+'\n');
