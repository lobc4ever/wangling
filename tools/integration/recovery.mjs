import assert from 'node:assert/strict';

// Web player, real WeChat subpackage files, simulated wx lifecycle/network APIs.
// The baseline mode checks the missing row on the original MUT-257 build.
export async function run({page,output,capture,errors,baseline}) {
  const ready=n=>page.waitForFunction(n=>!entry.failed && !entry.loading &&
    entry.stage.signature===String(n) && entry.lastBattle===entry.run.battle,n);
  const enter=n=>page.evaluate(n=>{entry.run.stageIndex=n-1;entry.run.enterBattle();},n);
  const snapshot=()=>page.evaluate(()=>({
    ...(entry.telemetry.snapshot?.()??{packages:entry.telemetry.loadResults}),
    hidden:entry.telemetry.hiddenTransitions, calls:[...calls], stage:entry.stage.signature,
    model:entry.scenery.model, phase:entry.run.battle.phase, failed:entry.failed
  }));
  const result={host:'Web + WeChat subpackages, simulated wx callbacks, Web Audio',baseline};
  const failed=()=>page.waitForFunction(()=>entry.failed&&!entry.loading);
  await page.evaluate(()=>{
    entry.telemetry.enable(entry.launchAt);
    const original=entry.paint.text;
    window.retryLabels=[];
    entry.paint.text=function(text,...args){
      if(text==='载入中断 · 点按重试')retryLabels.push(text);
      return original.call(this,text,...args);
    };
  });
  const firstError=errors.length;
  const disconnected=new Set();
  const observe=request=>{
    if(request.failure()?.errorText==='net::ERR_INTERNET_DISCONNECTED')
      disconnected.add(new URL(request.url()).pathname.slice(1));
  };
  page.on('requestfailed',observe);
  await page.context().setOffline(true);
  await page.waitForFunction(()=>!navigator.onLine && (!entry.telemetry.network||entry.telemetry.network()==='offline'));
  await enter(3);
  await failed();
  // The promise can fail between updates. Wait for the texture to reach the
  // displayed framebuffer before capturing the prompt or tapping to retry.
  result.retryLabels=await page.evaluate(async()=>{
    const draw=()=>new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>ok()));
    await draw();await draw();
    delete entry.paint.text;
    return retryLabels;
  });
  assert.deepEqual(result.retryLabels,['载入中断 · 点按重试']);
  result.offline=await snapshot();
  await capture('offline-retry-prompt');
  if(!baseline){
    // Use this actual failed load to check prompt preservation on return.
    await page.evaluate(()=>{
      const networkType=wx.getNetworkType;
      wx.getNetworkType=({success})=>window.delayed=success;
      signal('Hide');signal('Show');
      network(false);
      delayed({networkType:'wifi'});
      wx.getNetworkType=networkType;
    });
    result.promptResume=await page.evaluate(async()=>{
      await new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>ok()));
      return {failed:entry.failed,network:entry.telemetry.network(),phase:entry.run.battle.phase};
    });
    assert.deepEqual(result.promptResume,{failed:true,network:'offline',phase:'paused'});
  }
  assert.equal(result.offline.calls.includes('act03'),false);
  assert.equal(result.offline.model,'Stage01');
  if(baseline)assert.equal(result.offline.packages.length,0);
  else {
    assert.equal(result.offline.packages.length,1);
    const {name,asset,stage,attempt,cache,result:outcome,network}=result.offline.packages[0];
    assert.deepEqual({name,asset,stage,attempt,cache,outcome,network},
      {name:'mountains',asset:'Stage03',stage:3,attempt:1,cache:'cold',outcome:'failed',network:'offline'});
  }
  await page.context().setOffline(false);
  await page.waitForFunction(()=>navigator.onLine && (!entry.telemetry.network||entry.telemetry.network()==='online'));
  const route='**/assets/act03/import/game.js';
  await page.route(route,r=>r.abort('internetdisconnected'));
  // Break the actor download *after* Stage03 has succeeded online.
  await page.evaluate(()=>{
    const stage=entry.stage;
    const original=stage.prepare;
    stage.prepare=function(...args){
      delete stage.prepare;
      network(false);
      return original.apply(this,args);
    };
  });
  await page.touchscreen.tap(180,338);
  await page.waitForFunction(()=>entry.failed&&!entry.loading&&calls.includes('act03'));
  result.actorFailure=await snapshot();
  await page.unroute(route);
  await page.evaluate(()=>network(true));
  await page.touchscreen.tap(180,338);
  await ready(3);
  page.off('requestfailed',observe);
  result.disconnected=[...disconnected];
  assert.ok(result.disconnected.some(p=>p.startsWith('assets/mountains/')));
  assert.ok(disconnected.has('assets/act03/import/game.js'));
  if(!baseline){
    await page.waitForFunction(()=>entry.telemetry.network()==='online');
    await page.evaluate(()=>entry.journey.action('primary'));
    await page.waitForFunction(()=>entry.journey.playing);
  }
  result.retried=await snapshot();
  await capture('offline-recovered');
  // Consume only the two expected injected failures, preserving other exceptions.
  result.injectedErrors=[];
  for(let i=errors.length-1;i>=firstError;i--){
    const url=/^download failed: (assets\/mountains\/[^,]+), status: 0\(error\)/.exec(errors[i]);
    if ((url && disconnected.has(url[1])) ||
        /^关卡载入失败|^Failed to load resource: net::ERR_INTERNET_DISCONNECTED/.test(errors[i]))
      result.injectedErrors.unshift(errors.splice(i,1)[0].slice(0,240));
  }
  assert.equal(result.injectedErrors.filter(e=>e.startsWith('关卡载入失败')).length,2);
  if(!baseline){
    assert.deepEqual(result.retried.packages.filter(r=>r.asset==='Stage03').map(r=>[r.attempt,r.cache,r.network,r.result]),[
      [1,'cold','offline','failed'],[2,'cold','online','ok'],[1,'warm','online','ok']
    ]);
    assert.deepEqual(result.retried.offlineRetries.map(r=>[r.name,r.stage,r.failedAttempt,r.successfulAttempt,r.recovered]),
      [['mountains',3,1,2,true],['act03',3,1,2,true]]);
  }
  await enter(4);await ready(4);
  result.sameChunk=await snapshot();
  await enter(1);await ready(1);
  result.returned=await snapshot();
  if(baseline){await output('recovery.json',result);return;}

  // Web Cocos does not forward frame-rate changes to the mocked wx. Only
  // the single initial hint can originate from CourtyardEntry itself.
  result.rates=await page.evaluate(()=>{
    const fps=[];
    for (const benchmarkLevel of [0,0,10,10,50,50]) {
      entry.benchmark({benchmarkLevel});
      fps.push(cc.game.frameRate);
    }
    return {fps,direct:rates};
  });
  assert.deepEqual(result.rates,{fps:[60,60,30,30,60,60],direct:[60]});

  result.resumes=[];
  for(const path of ['wx','cocos','both']) {
    await page.waitForFunction(()=>entry.journey.playing&&entry.run.battle.ms>=60);
    const before=await page.evaluate(()=>{
      const {run,journey,host}=entry;
      journey.settings.music=true;
      host.feedback(journey.settings,'ready');
      run.press(81,{x:168,y:362});
      return {contact:!!run.contact,events:listenerCounts(),ms:run.battle.ms};
    });
    assert.ok(before.contact);
    assert.deepEqual(before.events,[1,1,1]);
    await page.waitForFunction(()=>window.audio?.state==='running');
    const hidden=await page.evaluate(path=>{
      if(path!=='cocos'){signal('Hide');signal('Hide');}
      if(path!=='wx') cc.game.emit(cc.Game.EVENT_HIDE);
      return {ms:entry.run.battle.ms,phase:entry.run.battle.phase,contact:!!entry.run.contact,hidden:entry.journey.hidden};
    },path);
    assert.equal(hidden.phase,'paused');
    assert.ok(hidden.hidden&&!hidden.contact);
    await page.waitForFunction(()=>audio.state==='suspended');
    await page.waitForTimeout(300);
    const resume=await page.evaluate(async path=>{
      const {run}=entry;
      const before=run.battle.ms;
      const state=audio.state;
      if(path!=='wx')cc.game.emit(cc.Game.EVENT_SHOW);
      if(path!=='cocos'){signal('Show');signal('Show');}
      // Register after markShown so synchronous readback cannot inflate its
      // elapsed time. Include the border around the opaque pause dialog.
      const draw=new Promise(resolve=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>{
        const gl=cc.director.root.device.gl, W=gl.drawingBufferWidth,H=gl.drawingBufferHeight;
        const pixels=new Uint8Array(W*H*4), values=new Set();
        gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        let bright=0,samples=0;
        for(let x=2;x<W;x+=9)for(let y=2;y<H;y+=9){
          const i=4*(x+y*W);
          values.add(pixels[i]*65536+pixels[i+1]*256+pixels[i+2]);
          if(pixels[i]+pixels[i+1]+pixels[i+2]>85)bright++;
          samples++;
        }
        resolve({distinct:values.size,bright,samples,drawCalls:cc.director.root.device.numDrawCalls});
      }));
      return {before,state,firstDraw:await draw,ms:run.battle.ms,phase:run.battle.phase,hidden:entry.journey.hidden};
    },path);
    assert.equal(resume.before,hidden.ms);
    assert.equal(resume.ms,hidden.ms);
    assert.equal(resume.state,'suspended');
    assert.ok(!resume.hidden&&resume.phase==='paused');
    assert.ok(resume.firstDraw.distinct>5&&resume.firstDraw.bright>resume.firstDraw.samples*.5,JSON.stringify(resume));
    await page.waitForFunction(()=>audio.state==='running');
    await capture('resume-'+path);
    const next=await page.evaluate(async()=>{
      entry.journey.action('primary');
      const phase=entry.run.battle.phase;
      const tick=()=>new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>ok(performance.now())));
      for(let i=0;i<320&&entry.run.battle.phase==='countdown';i++) await tick();
      let previous=await tick();
      const durations=[];
      for(let i=0;i<60;i++){
        const end=await tick();durations.push(end-previous);previous=end;
      }
      return {phase,after:entry.run.battle.phase,ms:entry.run.battle.ms,audio:audio.state,durations};
    });
    assert.equal(next.phase,'countdown');
    assert.equal(next.after,'battle');
    assert.ok(next.ms>resume.ms&&next.audio==='running');
    result.resumes.push({path,hidden,resume,next});
  }
  result.final=await snapshot();
  assert.equal(result.final.hidden,4);
  assert.equal(result.final.resumes.length,4);
  assert.ok(result.final.resumes.slice(1).every(r=>r.backgroundMs>=290&&r.firstDrawMs>=0));
  // The full-window clear is redundant at 9:16. A newly exposed safe-area
  // margin after returning to the game must restore the letterbox camera.
  result.safeArea=await page.evaluate(async()=>{
    const draw=()=>new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>ok()));
    const initial=entry.barsNode.active;
    wx.getWindowInfo=()=>({windowWidth:412,windowHeight:915,safeArea:{top:40,bottom:915,left:0,right:412}});
    wx.getMenuButtonBoundingClientRect=()=>({bottom:80});
    signal('Hide');signal('Show');await draw();
    const padded={bars:entry.barsNode.active,top:entry.viewport.top,
      sameRect:entry.battleCamera.rect.equals(entry.displayCamera.rect)};
    delete wx.getWindowInfo;
    delete wx.getMenuButtonBoundingClientRect;
    signal('Hide');signal('Show');await draw();
    return {initial,padded,restored:entry.barsNode.active};
  });
  assert.ok(!result.safeArea.initial&&result.safeArea.padded.bars&&result.safeArea.padded.top>0
    &&result.safeArea.padded.sameRect&&!result.safeArea.restored);
  const hooks=await page.evaluate(()=>{
    entry.enabled=false;
    const disabled=listenerCounts();
    entry.enabled=true;
    return {disabled,enabled:listenerCounts()};
  });
  assert.deepEqual(hooks,{disabled:[0,0,0],enabled:[1,1,1]});
  result.hooks=hooks;
  await output('recovery.json',result);
}
