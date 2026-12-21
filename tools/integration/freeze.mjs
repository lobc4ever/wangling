import assert from 'node:assert/strict';
import {checkResume} from './resume-check.mjs';

// Exercise the Web player as built. Chromium owns visibility, freeze, resume
// and Cocos dispatch. No synthetic game events or WeChat API stand-ins.
export async function run({page,output,capture}) {
  const cdp=await page.context().newCDPSession(page);
  const results=[];
  try {
    for (const fps of [60,30]) {
      await page.evaluate(fps=>{
        const {run,journey,host,telemetry}=entry;
        cc.game.frameRate=fps;
        journey.settings.music=true;
        host.feedback(journey.settings,'ready');
        telemetry.disable();
        telemetry.enable(entry.launchAt);
        const start=Date.now();
        const state=()=>({ms:run.battle.ms,stage:run.battle.stage.number,phase:run.battle.phase,
          audio:window.lastAudio?.state??null,hidden:journey.hidden,wallMs:Date.now()-start});
        const events=[],browserEvents=[],subscriptions=[];
        const listen=(target,type,fn)=>{
          target.on(type,fn);
          subscriptions.push(()=>target.off(type,fn));
        };
        let first;
        for(const name of ['visibilitychange','freeze','resume']){
          const fn=()=>browserEvents.push({name,visibility:document.visibilityState,...state()});
          document.addEventListener(name,fn);
          subscriptions.push(()=>document.removeEventListener(name,fn));
        }
        listen(cc.game,cc.Game.EVENT_HIDE,()=>events.push({type:'hide',...state()}));
        listen(cc.game,cc.Game.EVENT_SHOW,()=>{
          const begin=performance.now();
          events.push({type:'show',...state()});
          cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>{
            const firstDrawMs=performance.now()-begin;
            const gl=cc.director.root.device.gl, W=gl.drawingBufferWidth,H=gl.drawingBufferHeight;
            const pixels=new Uint8Array(W*H*4),values=new Set();
            gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
            for(let x=2;x<W;x+=9)for(let y=2;y<H;y+=9){
              const i=4*(x+y*W);
              values.add(pixels[i]*65536+pixels[i+1]*256+pixels[i+2]);
            }
            first={firstDrawMs,colors:values.size,drawCalls:cc.director.root.device.numDrawCalls,...state()};
          });
        });
        window.freezeRecord={events,browserEvents,state,get first(){return first;},clear(){subscriptions.forEach(f=>f());}};
      },fps);
      await page.waitForFunction(()=>entry.journey.playing&&window.lastAudio?.state==='running');
      await cdp.send('Page.setWebLifecycleState',{state:'frozen'});
      try { await page.waitForTimeout(3300); }
      finally { await cdp.send('Page.setWebLifecycleState',{state:'active'}); }
      await page.bringToFront();
      await page.waitForFunction(()=>freezeRecord.first,null,{timeout:8000});
      await capture('return-'+fps);
      const sample=await page.evaluate(async()=>{
        const {events,browserEvents,first,state,clear}=freezeRecord;
        const resumed=state(),telemetry=entry.telemetry.snapshot().resumes;
        const tick=()=>new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>ok(performance.now())));
        if(resumed.phase==='paused')entry.journey.action('primary');
        resumed.countdown=entry.run.battle.phase;
        const limit=performance.now()+8000;
        while(!entry.journey.playing&&performance.now()<limit)await tick();
        const intervals=[];
        let previous=await tick();
        for(let i=0;i<60;i++){
          const end=await tick();
          intervals.push(end-previous);previous=end;
        }
        clear();
        return {meta:{host:'Chromium Web player',defaultFps:cc.game.frameRate},events,browserEvents,first,
          resumed,telemetry,intervals,after:state()};
      });
      sample.verification=checkResume(sample);
      results.push(sample);
      await output('freeze.json',results);
      console.log(fps,sample.verification);
      assert.equal(sample.meta.defaultFps,fps);
      assert.ok(sample.browserEvents.some(e=>e.name==='freeze')&&sample.browserEvents.some(e=>e.name==='resume'));
      assert.equal(sample.verification.status,'passed');
    }
  }finally{await cdp.detach();}
}
