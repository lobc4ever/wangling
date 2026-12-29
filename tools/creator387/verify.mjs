// Run actual editor sources in a deterministic PAL / shader-layout harness.
// node tools/creator387/verify.mjs <isolated-editor-dir> [stock-engine-source-dir]
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import vm from 'node:vm';
import {transform} from 'esbuild';
const engine=resolve(process.argv[2],'resources/resources/3d/engine');
const source=(name,root=engine)=>readFile(resolve(root,name),'utf8');
async function compile(code, context={}) {
  const built=await transform(code,{loader:'ts',format:'cjs',target:'es2022'});
  const module={exports:{}};
  vm.runInNewContext(built.code,{module, ...context});
  return module.exports;
}
async function host(kind, root) {
  const code=(await source('pal/pacer/pacer-'+kind+'.ts',root)).replace(/^import .*$/gm,'').split('checkPalIntegrity<')[0];
  const pending=new Map(), requested=[];
  let now=1000, id=0, ticks=0;
  const window={requestAnimationFrame:fn=>{pending.set(++id,fn); return id;},cancelAnimationFrame:i=>pending.delete(i)};
  const {Pacer}=await compile(code,{
    EDITOR:false,USE_XR:false,assertIsTrue:assert.ok, window, ...window,
    performance:{now:()=>now},minigame:{setPreferredFramesPerSecond:fps=>requested.push(fps)}
  });
  const pacer=new Pacer();
  pacer.onTick=()=>{ticks++;};
  function callback(stamp,wall=stamp) {
    now=wall;
    assert.equal(pending.size,1,'one host callback at a time');
    const [[key,fn]]=pending;
    pending.delete(key);
    const before=ticks;
    fn(stamp);
    assert.ok(ticks-before<=1,'no catch-up burst');
    return ticks>before;
  }
  return {pacer,callback,pending,requested,get ticks(){return ticks;},spend(ms){now+=ms;}};
}
async function clockSeries(root,checked) {
  const h=await host('web',root);
  const records=[];
  for(const fps of [30,60]) for(const hz of [59.94,60,90,120,144,150,180,240]) {
    const {pacer}=h;
    pacer.targetFrameRate=fps;
    // No scheduling before start.
    assert.equal(h.pending.size,0);
    pacer.start();
    const gaps=[];
    let previous=-1,frames=0;
    for(let i=0;i<Math.round(20*hz);i++){
      const stamp=Math.round((1000+i*1000/hz)*10)/10;
      const latency=2+1.85*Math.sin(i*1.14);
      if(h.callback(stamp,stamp+latency)) {
        if(previous>=0) gaps.push(i-previous);
        previous=i;frames++;
      }
    }
    const irregular=gaps.filter(n=>n<Math.floor(hz/fps)||n>Math.ceil(hz/fps)).length;
    if(checked) {
      assert.ok(Math.abs(frames-20*Math.min(hz,fps))<=1.1,JSON.stringify({hz,fps,frames}));
      assert.equal(irregular,0,JSON.stringify({hz,fps,irregular}));
    }
    records.push({hz,fps,frames,irregular});
    pacer.stop();assert.equal(h.pending.size,0);
  }
  if(checked){
    h.pacer.start();
    assert.ok(h.callback(5000));
    assert.ok(!h.callback(5001));
    assert.ok(h.callback(5084));
    assert.ok(!h.callback(5084));
    assert.ok(h.callback(4920));
    assert.ok(h.callback(10000));
    h.pacer.targetFrameRate=30;
    assert.ok(h.callback(10001));
    assert.ok(!h.callback(10017));
    assert.ok(h.callback(10034));
    assert.ok(h.callback(undefined,10068));
    assert.ok(h.callback(1700000000000,10104));
    h.pacer.stop();
    h.pacer._handleRAF(50000);
    assert.equal(h.pending.size,0);
  }
  return records;
}
const current=await clockSeries(engine,true);
const wx=await host('minigame',engine);
wx.pacer.start();
for (const fps of [60,30,30,60]) {
  wx.pacer.targetFrameRate=fps;
  for(let i=0;i<30;i++)assert.ok(wx.callback(i*1000/fps));
}
wx.pacer.stop();
assert.deepEqual(wx.requested,[30,60]);
assert.equal(wx.ticks,120);

// Model both the 30 Hz phone and undershooting 30 Hz simulator. No sampling
// timers, additional rAF loop or clock replacement is installed in the player.
async function exercise30(first,second,cpu=3) {
  const h=await host('minigame',engine);
  const p=h.pacer, draws=[];
  let time=1000;
  p.targetFrameRate=30;
  const tick=p.onTick;
  p.onTick=()=>{tick();draws.push(time);h.spend(cpu);};
  p.start();
  for(let i=0;i<49;i++)h.callback(time+=first(i));
  assert.equal(draws.length,49,'native scheduling during detection');
  const entry=h.requested.slice();
  const start=time;
  for(let i=0;i<240;i++)h.callback(time+=second(i));
  const fps=(draws.length-49)*1000/(time-start);
  const hints=h.requested.slice();
  const paired=p._yjPaired;
  assert.ok(h.callback(time+=2500),'no backlog on a delayed callback');
  p.stop();
  assert.equal(h.pending.size,0);
  const stopped=draws.length;
  p._updateCallback();
  assert.equal(draws.length,stopped);
  assert.equal(h.requested.at(-1),30,'restore the requested rate on suspension');
  p.start();
  assert.ok(h.callback(time+=33));
  p.targetFrameRate=60;
  for(let i=0;i<60;i++)assert.ok(h.callback(time+=17));
  p.stop();
  return {entry,hints,paired,fps:+fps.toFixed(2)};
}
const native=i=>[33,33,34,32,36,32,39,28][i%8];
const slow=i=>45+i%3;
const fast=i=>17+i%2;
const phone=await exercise30(native,native);
const busy=await exercise30(slow,slow,22);
const occasional=await exercise30(i=>i%4?46:32,native);
const pair=await exercise30(slow,fast);
const ignored=await exercise30(slow,slow);
const normal=await exercise30(slow,i=>1000/60);
for(const sample of [phone,busy,occasional])assert.deepEqual(sample.hints,[30]);
assert.deepEqual(pair.hints,[30,60]);
assert.ok(pair.paired&&pair.fps>28&&pair.fps<=30);
assert.ok(normal.paired&&normal.fps===30);
assert.deepEqual(ignored.hints,[30,60,30]);
assert.ok(!ignored.paired&&ignored.fps>21);
const changed=await host('minigame',engine);
changed.pacer.targetFrameRate=30;
changed.pacer.start();
for(let i=0;i<49;i++)changed.callback(1000+i*46);
assert.ok(changed.pacer._yjPaired);
changed.pacer.targetFrameRate=60;
assert.deepEqual(changed.requested,[30,60]);
for(let i=0;i<30;i++)assert.ok(changed.callback(3300+i*16));
changed.pacer.stop();
const types=await source('cocos/rendering/custom/web-pipeline-types.ts');
const methods=types.slice(types.indexOf('private static readonly yjUniformData'),types.indexOf('public setVec4 (name:',types.indexOf('private static readonly yjUniformData')));
const {Setter}=await compile('export class Setter { '+methods.replaceAll('WebSetter','Setter')+' }');
const lg={constantIndex:new Map([['vec',1],['mat',2]])};
const first={constants:new Map()}, second={constants:new Map()};
const arr=(owner,width)=>Setter.getConstantInfo(lg,owner,'vec',width).dataArr;
const vec=arr(first,4);
vec.push(1,2,3,4);
first.constants.set(1,vec);
assert.equal(arr(first,0),vec);
assert.notEqual(arr(second,4),vec);
first.constants.clear();
assert.equal(arr(first,4),vec);
assert.equal(arr(first,0).length,0);
vec[9]=42;
assert.equal(arr(first,4).length,0);
const thirdParty=[7,8,9];
first.constants.set(1,thirdParty);
assert.equal(arr(first,4),thirdParty);
assert.throws(()=>Setter.getConstantInfo(lg,first,'unknown',4));

async function replay(root) {
  const sourceText=await source('cocos/rendering/custom/define.ts',root);
  const block=(from,to)=>sourceText.slice(sourceText.indexOf(from),sourceText.indexOf(to,sourceText.indexOf(from)));
  const renderer=block('export function getDescBinding ','\n}')+'\n}\n'+
    block('const buffsMap:', 'export function hashCombineKey');
  const layouts=['default','density','screen'].map((_,i)=>({
    descriptorSet:{index:i,getBuffer(){return null;},getTexture(){return null;},getSampler(){return null;}},
    descriptorSetLayoutData:{
      descriptorBlocks:[{offset:1,descriptors:[{descriptorID:1},{descriptorID:2},{descriptorID:3}]}],
      uniformBlocks:new Map([[1,{members:[{name:'camera',type:4,count:1}]}],[2+i,{members:[{name:'pass'+i,type:4,count:1}]}]])
    }
  }));
  const writes=[];
  const graph={
    constantIndex:new Map([['camera',1],['pass0',2],['pass1',3],['pass2',4],['missing',5]]),
    attributeIndex:new Map([['common',1],['default',2],['density',3],['screen',4]]),
    locateChild:(_,name)=>['default','density','screen'].indexOf(name),getLayout:index=>({getSet:()=>layouts[index]})
  };
  class DescBuffManager{
    updateData(values){this.data=Array.from(values);}
    updateBuffer(bindId,layout){writes.push([layouts.indexOf(layout),bindId,this.data]);}
  }
  const {updatePerPassUBO}=await compile(renderer,{
    DescBuffManager,cclegacy:{director:{root:{pipeline:{layoutGraph:graph}}}},
    bindGlobalDesc:(set,id,value)=>writes.push([set.index,id,value]),
    getUBOTypeCount:v=>v, UpdateFrequency:{PER_PASS:0}
  });
  for (let frame=0;frame<100;frame++) for(const [index,name] of ['default','density','screen'].entries()) {
    const constants=new Map([[1,[frame,index,0,1]],[5,[33,99,0,0]],[2+index,[0,frame,index,0]]]);
    // Both nonempty and empty maps, including an unbound entry before a live
    // binding. A mistaken early exit must not drop any later writes.
    const resources=kind=>new Map(frame%2?[[99,kind+'-unused'],[2,kind+frame]]:[]);
    updatePerPassUBO(name,frame%2,index,{constants,textures:resources('texture'),
      samplers:resources('sampler'),buffers:resources('buffer')});
  }
  return writes;
}
const writes=await replay(engine);
const uboWrites=writes.filter(w=>Array.isArray(w[2])).length;
assert.ok(uboWrites>300);
assert.equal(writes.length-uboWrites,450);
assert.ok(writes.every(w=>!String(w[2]).includes('unused')));
const stock=process.argv[3];
if(stock)assert.deepEqual(writes,await replay(stock));
console.log(JSON.stringify({current,stock:stock?await clockSeries(stock,false):null,
  adaptive30:{phone,busy,occasional,pair,ignored,normal},
  miniGameTicks:wx.ticks,requested:wx.requested,uboWrites,resourceWrites:writes.length-uboWrites,matchedStock:!!stock},null,2));
