// Driver-only guards. Deliberately use fabricated data, never a hardware sample.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {resolve,join,dirname,basename} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {clocks} from './clocks.mjs';
import {run} from './phone.mjs';
import {checkResume} from './resume-check.mjs';
import {build,hasAdaptivePacer} from './build-label.mjs';
assert.equal(hasAdaptivePacer(build),true);
assert.equal(hasAdaptivePacer('v0.10.0-rc.3'),true);
assert.equal(hasAdaptivePacer('v0.11.0-rc.2'),true);
assert.equal(hasAdaptivePacer('v0.10.0-rc.2'),false);
assert.equal(hasAdaptivePacer('v0.11.0-rc.1'),false);
assert.throws(()=>hasAdaptivePacer('v0.invalid'));
const sandbox=mkdtempSync(join(tmpdir(),'mut260-test-'));
try{
  const summary=host=>({
    meta:{host,mode:'all',engine:'3.8.7',envVersion:host==='trial'?'trial':'develop',debug:false,operatorRemote:host==='remote',
      model:'fixture',os:'mock',wechat:'mock',library:'mock',webgl:'mock',dpr:2,viewport:[360,640],
      build,adaptive30:true,platform:'android'},
    events:[],
    clocks:[30,60].flatMap(fps=>['hall','high','medium','low','off'].map(quality=>({
      fps,quality,valid:true,raf:18,pacer:18,afterDraw:18,gpu:null,gpuN:0,cpu:4,actual:fps,draws:300,maxGap:20,
      long:{limit:1500/fps,entryLong:0,drawLong:0,newAtDraw:0}}))),
    rows:[30,60].flatMap(fps=>['high','medium','low','off'].flatMap(quality=>[1,2,3].map(round=>({
      fps,quality,round,valid:true,pass:fps===30,p95:18,action:18,long:.001,actual:fps}))))
  });
  const a=summary('remote'),b=summary('trial');
  function compare(t){
    const files=['remote','trial'].map(f=>join(sandbox,f+'.json'));
    writeFileSync(files[0],JSON.stringify(a));writeFileSync(files[1],JSON.stringify(t));
    return spawnSync(process.execPath,[resolve(import.meta.dirname,'phone-compare.mjs'),...files],{windowsHide:true,encoding:'utf8'}).status;
  }
  assert.equal(compare(b),0);
  assert.notEqual(compare({...b,meta:{...b.meta,model:'other'}}),0);
  assert.notEqual(compare({...b,meta:{...b.meta,debug:true}}),0);
  assert.notEqual(compare({...b,rows:b.rows.slice(1)}),0);
  assert.notEqual(compare({...b,clocks:[]}),0);
  const probe=changes=>compare({...b,clocks:[{...b.clocks[0],...changes},...b.clocks.slice(1)]});
  assert.equal(probe({gpu:1.3,gpuN:30}),0);
  assert.notEqual(probe({gpu:8,gpuN:0}),0);
  assert.notEqual(probe({maxGap:1000}),0);
  assert.notEqual(probe({long:{...b.clocks[0].long,drawLong:1}}),0);
  assert.notEqual(compare({...b,meta:{...b.meta,adaptive30:false}}),0);
  assert.notEqual(compare({...b,events:[{type:'hide'}]}),0);
  assert.notEqual(compare({...b,rows:[...b.rows,b.rows[0]]}),0);
  assert.notEqual(compare({...b,rows:[{...b.rows[0],pass:false},...b.rows.slice(1)]}),0);
  const resume={
    events:[{type:'hide',ms:200,wallMs:1000,stage:1},{type:'show',wallMs:4200}],
    first:{firstDrawMs:20,colors:24,ms:200,phase:'paused'},
    resumed:{ms:200,stage:1,phase:'paused',hidden:false,countdown:'countdown'},
    after:{ms:1200,phase:'battle',audio:'running'},intervals:Array(60).fill(16.7),
    telemetry:[{firstDrawMs:20,backgroundMs:3200}],meta:{defaultFps:60},
  };
  assert.equal(checkResume(resume).status,'passed');
  assert.equal(checkResume({...resume,events:[]}).status,'failed');
  assert.equal(checkResume({...resume,after:{...resume.after,audio:null}}).status,'incomplete');
  assert.equal(checkResume({...resume,first:{...resume.first,colors:1}}).status,'failed');
  assert.equal(checkResume({...resume,intervals:[26,...resume.intervals.slice(1)]}).status,'failed');
  globalThis.BUILD_LABEL='test';
  globalThis.wx={getAccountInfoSync:()=>({miniProgram:{envVersion:'release'}})};
  run({},'trial','all'); // no filesystem or storage call allowed
  const files={};
  Object.assign(wx,{getAccountInfoSync:()=>({miniProgram:{envVersion:'develop'}}),
    env:{USER_DATA_PATH:'/tmp'},getFileSystemManager:()=>({writeFileSync:(p,v)=>files[p]=v}),
    getDeviceInfo:()=>({platform:'android'}),getAppBaseInfo:()=>({}),getWindowInfo:()=>({})});
  run({},'trial','resume');
  assert.equal(Object.keys(files).length,1);
  assert.ok(Object.keys(files)[0].endsWith('rejected.json'));
  // Missing GPU timer must yield null. No observer remains after teardown.
  const handlers=new Map();
  const director={root:{device:{gl:{}}},on:(name,fn)=>handlers.set(name,fn),off:name=>handlers.delete(name)};
  const original=()=>{handlers.get(1)?.();handlers.get(2)?.();};
  const pacer={onTick:original};
  const cc={game:{_pacer:pacer},Director:{EVENT_BEFORE_DRAW:1,EVENT_AFTER_DRAW:2},director};
  let handle=0;
  const host={requestAnimationFrame:fn=>handle=setTimeout(()=>{fn(1);pacer.onTick();},4),cancelAnimationFrame:clearTimeout};
  const result=await clocks(cc,host,85);
  assert.ok(result.frames.length>0&&result.frames.every(r=>r.gpuMs===null&&r.beforeDrawMs>=r.startMs&&r.afterDrawMs>=r.beforeDrawMs));
  assert.equal(result.gpuTimer,false);
  assert.equal(handlers.size,0);
  assert.equal(pacer.onTick,original);
  console.log('Driver guards, mock pair matching, resume classification, null GPU and cleanup passed.');
}finally{
  const folder=resolve(sandbox);
  assert.ok(dirname(folder)===resolve(tmpdir())&&basename(folder).startsWith('mut260-test-'));
  rmSync(folder,{recursive:true});
}
