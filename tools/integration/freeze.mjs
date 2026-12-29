import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {checkResume} from './resume-check.mjs';

// Playwright's normal page sessions force focus, even when another tab is
// selected. Use noDefaults on an isolated Chrome's default context. Only read
// the ephemeral loopback endpoint from the profile this test created.
export async function openPlayer(chromium){
  const executable=process.env.YJ_CHROME||join(process.env.ProgramFiles||'C:/Program Files','Google/Chrome/Application/chrome.exe');
  const dir=await mkdtemp(join(tmpdir(),'yanjin-freeze-'));
  const child=spawn(executable,['--user-data-dir='+dir,'--no-first-run','--no-default-browser-check',
    '--headless=new','--remote-debugging-port=0','--window-size=360,640','about:blank'],{stdio:'ignore',windowsHide:true});
  let browser,failed;
  const exited=once(child,'exit').catch(error=>{failed=error;});
  async function close(){
    if(browser){
      const session=await browser.newBrowserCDPSession().catch(()=>null);
      await session?.send('Browser.close').catch(()=>{});
      await browser.close().catch(()=>{});
    }
    await Promise.race([exited,wait(1500)]);
    if(child.pid&&child.exitCode===null&&child.signalCode===null)child.kill();
    await exited;
    await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:250});
  }
  try{
    let endpoint;
    for(let i=0;i<100&&!endpoint;i++){
      if(failed)throw failed;
      assert.equal(child.exitCode,null,'Test Chrome exited before startup');
      const info=await readFile(join(dir,'DevToolsActivePort'),'utf8').catch(()=>'');
      const [port,path]=info.trim().split(/\r?\n/);
      if(/^\d+$/.test(port)&&/^\/devtools\/browser\/[0-9a-f-]+$/i.test(path))endpoint='ws://127.0.0.1:'+port+path;
      else await wait(100);
    }
    assert.ok(endpoint,'Test Chrome did not announce its local endpoint');
    browser=await chromium.connectOverCDP(endpoint,{noDefaults:true,timeout:10000});
    const context=browser.contexts()[0],page=context.pages()[0]??await context.newPage();
    const cdp=await context.newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:360,height:640,deviceScaleFactor:1,mobile:true});
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
    const tap=async(x,y)=>{
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    };
    return {browser,page,tap,close};
  }catch(error){await close();throw error;}
}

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
      const cover=await page.context().newPage();
      try {
        await cover.bringToFront();
        await page.waitForFunction(()=>document.hidden&&entry.journey.hidden,null,{polling:50,timeout:5000});
        await cdp.send('Page.setWebLifecycleState',{state:'frozen'});
        try { await wait(3300); }
        finally { await cdp.send('Page.setWebLifecycleState',{state:'active'}); }
        await page.bringToFront();
      } finally { await cover.close(); }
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
      assert.deepEqual(sample.browserEvents.map(e=>[e.name,e.visibility]),[
        ['visibilitychange','hidden'],['freeze','hidden'],['resume','hidden'],['visibilitychange','visible']]);
      assert.equal(sample.verification.status,'passed');
    }
  }finally{await cdp.detach();}
}
