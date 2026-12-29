import assert from 'node:assert/strict';
import {clocks} from './clocks.mjs';

// Import from the Stage 3 harness after its unmodified qaConfigure setup.
// CDP sampling is a separate pass; GC tracing and GPU timers stay off here.
export async function measure(page,save) {
  await page.addScriptTag({content:'window.qaClocks='+clocks.toString()});
  for(const fps of [60,30]) for (const quality of ['high','medium','low','off']) {
    const sample=await page.evaluate(async({fps,quality})=>{
      const actual=await qaConfigure(quality,fps);
      const tap=()=>{ const p={x:228,y:367};entry.run.press(1,p);entry.run.release(1,p); };
      const pulse=()=>{qaCrowd();tap();setTimeout(tap,185);};
      const probe=await qaClocks(cc,window,8500,pulse);
      return {actual,...probe};
    },{fps,quality});
    assert.deepEqual(sample.actual,{quality,fps,units:24});
    assert.ok(sample.frames.length>fps*5&&sample.raf.length>=sample.frames.length-2);
    const gpu=sample.frames.filter(r=>r.gpuMs!==null).length;
    await save('clocks-'+fps+'-'+quality,sample);
    console.log('clocks',fps,quality,sample.raf.length,sample.frames.length,gpu);
  }
  const client=await page.context().newCDPSession(page);
  try {
    for(const quality of ['high','medium','low','off']) for(const density of (['high','medium'].includes(quality)?[true,false]:[true])) {
      const key='heap-'+quality+(density?'-default':'-single-pass');
      await page.evaluate(async({quality,density})=>{
        await qaConfigure(quality,60);
        if(!density)Object.defineProperty(entry.stage.vfx,'usesField',{value:false,configurable:true});
        await qaTick();await qaTick();
        window.startFrame=cc.director.getTotalFrames();
      },{quality,density});
      await client.send('HeapProfiler.startSampling',{samplingInterval:32768,
        includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true});
      await page.waitForTimeout(6500);
      const {profile}=await client.send('HeapProfiler.stopSampling');
      const frames=await page.evaluate(()=>{
        delete entry.stage.vfx.usesField;
        return cc.director.getTotalFrames()-startFrame;
      });
      const sites=[];
      function traverse(node,ancestry){
        const {functionName:name,url,columnNumber:column}=node.callFrame;
        const stack=ancestry.concat({name,file:new URL(url||'/','http://localhost/').pathname,column});
        if(node.selfSize>0)sites.push({bytes:node.selfSize,stack});
        for(const child of node.children??[])traverse(child,stack);
      }
      traverse(profile.head,[]);
      sites.sort((a,b)=>b.bytes-a.bytes);
      const sum=rows=>rows.reduce((s,r)=>s+r.bytes,0);
      const recorded=sites.filter(({stack})=>stack.some((f,i)=>f.file.endsWith('/cc.js')&&f.name.endsWith('.record')
        &&stack[i+1]?.name.endsWith('.record')));
      const pass=recorded.filter(r=>r.stack.some(f=>f.name.endsWith('.rasterPass')));
      const totalBytes=sum(sites),recordBytes=sum(recorded),passTop4Bytes=sum(pass.slice(0,4));
      console.log(key,frames,totalBytes,recordBytes,passTop4Bytes);
      await save(key,{quality,density,frames,samplingIntervalBytes:32768,durationMs:6500,totalBytes,recordBytes,passTop4Bytes,sites});
    }
  } finally {await client.detach();}
}
