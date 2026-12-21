import {clocks} from './clocks.mjs';
import {checkResume} from './resume-check.mjs';

// Temporary, opt-in driver for devtools, develop + remote, and detached trial.
// Run the very same driver on the control build for a matched-device comparison.
const now=()=>performance.now();
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(test,label,timeout=30000) {
  const start=now();
  do{
    const result=test();
    if(result)return result;
    await sleep(100);
  }while(now()-start<timeout);
  throw Error('Timed out: '+label);
}
const key='yanjin.journey.v1';
export function run(cc,host,mode) {
  const env=wx.getAccountInfoSync?.()?.miniProgram?.envVersion;
  if(env==='release')return;
  const fs=wx.getFileSystemManager(), dir=wx.env.USER_DATA_PATH;
  const prefix=dir+'/mut260-'+host+'-'+mode+'-';
  const write=(name,data)=>fs.writeFileSync(prefix+name+'.json',JSON.stringify(data),'utf8');
  const app=wx.getAppBaseInfo?.()??wx.getSystemInfoSync();
  const device=wx.getDeviceInfo?.()??wx.getSystemInfoSync();
  const win=wx.getWindowInfo?.()??wx.getSystemInfoSync();
  const meta={host,mode,envVersion:env??null,debug:app.enableDebug??null,platform:device.platform,
    model:device.model,os:device.system,wechat:app.version,library:app.SDKVersion,
    viewport:[win.windowWidth,win.windowHeight],dpr:win.pixelRatio,
    // Operator declares cable/remote state. A program cannot prove detachment.
    operatorRemote:host==='remote',build:BUILD_LABEL,startedAt:new Date().toISOString()};
  const phone=['ios','android'].includes(String(device.platform).toLowerCase());
  if(host==='trial'&&(!phone||env!=='trial'||meta.debug===true)||
     host==='remote'&&(!phone||env!=='develop')||host==='devtools'&&phone) {
    write('rejected',meta);
    return;
  }
  const startup=now(), wallStart=Date.now(), events=[], rows=[], clocksSummary=[];
  let entry,audio,waiting=false,finishResume;
  const tick=()=>new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>ok(now())));
  const state=()=>({atMs:now()-startup,ms:entry?.run?.battle?.ms,phase:entry?.run?.battle?.phase,
    stage:entry?.run?.battle?.stage?.number,hidden:entry?.journey?.hidden,audio:audio?.state??null});
  const event=type=>{events.push({type,wallMs:Date.now()-wallStart,...state()});write('events',events);};
  const hide=()=>event('hide'); // synchronous: timers cannot be relied on in background
  const show=()=>{
    event('show');
    if(!waiting||!events.some(e=>e.type==='hide'&&e.atMs>=waiting))return;
    waiting=false;
    const at=now();
    cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>{
      const first=now()-at;
      let colors=null;
      try{
        const gl=cc.director.root.device.gl, distinct=new Set(), pixel=new Uint8Array(4);
        for(const x of [1,12,24,50,73,88,99])for(const y of [2,8,17,28,40,52,63,76,88,98]){
          gl.readPixels(Math.floor(x*gl.drawingBufferWidth/100),Math.floor(y*gl.drawingBufferHeight/100),
            1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
          distinct.add(pixel[0]*65536+pixel[1]*256+pixel[2]);
        }
        colors=distinct.size;
      }catch{ /* Explicitly unavailable in some hosts. */ }
      finishResume({firstDrawMs:first,colors,...state()});
    });
  };
  const emit=summary=>{
    write('complete',summary);
    if(host==='devtools')return;
    wx.showModal?.({title:'测试记录已保存',content:'可复制本轮摘要。原始数据保存在小游戏本地目录。',confirmText:'复制摘要',
      success:r=>{if(r.confirm)wx.setClipboardData?.({data:JSON.stringify(summary)});}});
  };
  async function main(){
    // Override only this build's save slot, before the component is constructed.
    // Refuse to start a stress run if the host prevents memory-only saves.
    const read=wx.getStorageSync, store=wx.setStorageSync;
    let memory='';
    const get=k=>k===key?memory:read.call(wx,k);
    const set=(k,v)=>{if(k===key)memory=v;else store.call(wx,k,v);};
    wx.getStorageSync=get;wx.setStorageSync=set;
    if(wx.getStorageSync!==get||wx.setStorageSync!==set) throw Error('Could not isolate save slot');
    if(GameGlobal.yanjin)GameGlobal.yanjin.board=false;
    try{
      const make=wx.createWebAudioContext;
      if(make)wx.createWebAudioContext=()=>audio=make.call(wx);
    }catch{ /* Audio state stays null rather than guessing. */ }
    wx.onHide(hide);wx.onShow(show);
    wx.setKeepScreenOn?.({keepScreenOn:true});
    entry=await until(()=>{
      const e=cc.director.getScene()?.getChildByName('Main Camera')?.getComponent('CourtyardEntry');
      return e?.stage?.hero&&!e.loading&&e.lastBattle?e:null;
    },'lobby');
    Object.assign(meta,{engine:cc.ENGINE_VERSION??cc.VERSION??null,webgl:entry.stats.webgl(),
      readyMs:now()-startup,defaultFps:cc.game.frameRate,
      adaptive30:typeof cc.game._pacer?._yjPaired==='boolean'});
    write('host',meta);
    const policy=()=>cc.game._pacer?._yjPaired?'paired':cc.game.frameRate===30&&meta.adaptive30&&
      !cc.game._pacer._yjNative?'probing':'native';
    const sampleClocks=async(fps,quality,pulse,variant)=>{
      const start=events.length;
      const data=await clocks(cc,GameGlobal,quality==='hall'?5000:8500,pulse);
      const p95=values=>{
        if(!values.length)return null;
        values.sort((a,b)=>a-b);
        return values[Math.ceil(values.length*.95)-1];
      };
      const interval=a=>p95(a.slice(1).map((v,i)=>v-a[i]));
      const f=data.frames;
      const callbacks=data.raf.map(r=>r[0]);
      const maxGap=callbacks.slice(1).reduce((m,v,i)=>Math.max(m,v-callbacks[i]),0);
      // Retain every gap. An interrupted probe cannot stand in for continuous
      // foreground pacing. This flag never filters a standard matrix round.
      const interrupted=events.length!==start||maxGap>=1000||data.raf.length<2||f.length<2||cc.game.frameRate!==fps;
      // A parallel observer gives an independent distribution, not the exact
      // callback that dispatched a tick. Only link entry and draw of each tick.
      const limit=1500/fps;
      let entryLong=0,drawLong=0,newAtDraw=0;
      for(let i=1;i<f.length;i++){
        const slowStart=f[i].startMs-f[i-1].startMs>limit;
        const slowDraw=f[i].afterDrawMs-f[i-1].afterDrawMs>limit;
        if(slowStart)entryLong++;
        if(slowDraw)drawLong++;
        if(!slowStart&&slowDraw)newAtDraw++;
      }
      const value={fps,quality,variant,policy:variant?'experiment':policy(),raf:interval(callbacks),pacer:interval(f.map(r=>r.startMs)),
        afterDraw:interval(f.map(r=>r.afterDrawMs)),gpu:p95(f.map(r=>r.gpuMs).filter(v=>v!==null)),
        gpuN:f.filter(r=>r.gpuMs!==null).length,cpu:p95(f.map(r=>r.afterDrawMs-r.startMs)),
        long:{limit,entryLong,drawLong,newAtDraw},
        callbacks:callbacks.length,draws:f.length,actual:f.length*1000/data.durationMs,maxGap,valid:!interrupted};
      clocksSummary.push(value);
      write('clock-'+fps+'-'+quality+(variant?'-'+variant:''),{...value,raw:data});
    };
    const diagnose=mode==='all'||mode==='clocks';
    const initial=cc.game.frameRate;
    if(diagnose)for(const fps of [60,30]){
      cc.game.frameRate=fps;
      if(fps===30)await sleep(3000);
      await tick();await tick();
      await sampleClocks(fps,'hall');
    }
    cc.game.frameRate=initial;
    const {journey,telemetry}=entry;
    journey.save=()=>{};
    journey.fixedSeed=199;
    journey.start();
    await until(()=>journey.playing&&!entry.loading&&entry.lastBattle===entry.run.battle,'battle');
    const run=entry.run;
    if(mode==='resume') {
      telemetry.enable(entry.launchAt);
      journey.settings.music=true;
      entry.host.feedback?.(journey.settings,'ready');
      await tick();
      let timeout;
      const p=new Promise((ok,fail)=>{
        finishResume=ok;
        waiting=now()-startup;
        timeout=setTimeout(()=>fail(Error('No paired hide/show and first frame within 180 seconds')),180000);
      });
      write('ready',state());
      wx.showToast?.({title:'现在切后台，3 秒后返回',icon:'none',duration:4500});
      const first=await p.finally(()=>clearTimeout(timeout));
      await tick();await tick();
      const hidden=[...events].reverse().find(e=>e.type==='hide');
      const resumed=state();
      const snapshot=telemetry.snapshot?.()??{};
      const result={meta,events,first,resumed,telemetry:snapshot.resumes??null};
      write('resume',result);
      if(resumed.phase==='paused')journey.action('primary');
      resumed.countdown=run.battle.phase;
      await until(()=>journey.playing,'post-countdown');
      let last=await tick();
      const intervals=[];
      for(let i=0;i<60;i++){const end=await tick();intervals.push(end-last);last=end;}
      result.intervals=intervals;
      result.after=state();
      result.stateHeld=hidden?.ms===first.ms&&first.phase==='paused'&&resumed.ms===first.ms;
      result.verification=checkResume(result);
      emit(result);
      return;
    }
    const follow=run.camera.follow;
    const install=()=>{
      run.restart();
      const b=run.battle,first=b.enemies[0];
      if(first?.kind!=='soldier')throw Error('Missing stage 1 fixture');
      follow.call(run.camera,b.player);
      b.startedMoving=true;
      b.enemies=Array.from({length:24},(_,i)=>({...first,id:i+1,hp:600,maxHp:600,recovery:90000,
        pos:run.camera.ground({x:130+i%6*20,y:235+Math.floor(i/6)*55})}));
      b.cursor=24;
    };
    const visibleEnemies=()=>{
      let count=0;
      for(const enemy of run.battle.enemies){
        const p=run.camera.project(enemy.pos);
        if(p.x>0&&p.x<360&&p.y>0&&p.y<640&&entry.stage.units.get(enemy.id)?.node.activeInHierarchy)count++;
      }
      return count;
    };
    const tap=()=>{const p={x:228,y:367};run.press(1,p);run.release(1,p);};
    async function collect(fps,quality,inputDelay) {
      let pendingAt=null,outsideWindow=0;
      const trigger=()=>{
        if(pendingAt===null)return;
        const gap=run.battle.ms-pendingAt;
        if(gap<inputDelay)return;
        tap();
        if(gap>220){pendingAt=run.battle.ms;outsideWindow++;}else pendingAt=null;
      };
      telemetry.enable(entry.launchAt);
      cc.director.on(cc.Director.EVENT_AFTER_DRAW,trigger);
      try{
        const sample=await telemetry.runStandard({fps,quality,build:meta.build,source:phone?'wechat-device':'wechat-tool'},{
          async prepare(){install();await tick();await tick();},visibleEnemies,
          flash(){install();tap();pendingAt=run.battle.ms;},dispose(){}
        });
        if(cc.game.frameRate!==fps||entry.stage.vfx.quality!==quality)throw Error('Requested settings changed during measurement');
        return {...sample,inputDelay,outsideWindow,policy:policy()};
      }finally{
        cc.director.off(cc.Director.EVENT_AFTER_DRAW,trigger);
        telemetry.disable();
      }
    }
    run.camera.follow=()=>{};
    try{
      if(mode==='pacing'){
        // A/B in a diagnostics-only project. Compare the host's own 30 cap to
        // one update every two 60 callbacks, keeping the simulation at 30.
        // Keep the high and off cases to distinguish CPU work from scheduling.
        const pacer=cc.game._pacer, original=pacer.onTick;
        try {
          cc.game.frameRate=30;
          if(meta.adaptive30)pacer._yjNative=true;
          for(const quality of ['high','off']){
            run.reducedEffects=false;run.ink=quality;
            install();
            await until(()=>visibleEnemies()===24&&entry.stage.vfx.quality===quality,'pacing fixture');
            for(const variant of ['native','pair','native-repeat','pair-repeat']){
              const pair=variant.startsWith('pair');
              wx.setPreferredFramesPerSecond(pair?60:30);
              let last=-Infinity,skip=false;
              pacer.onTick=pair?function(){
                const at=now();
                if(skip&&at-last<25){skip=false;return;}
                skip=true;
                last=at;
                original.call(this);
              }:original;
              await sleep(1000);
              await sampleClocks(30,quality,()=>{install();tap();setTimeout(tap,185);},variant);
            }
          }
        } finally{
          pacer.onTick=original;
          wx.setPreferredFramesPerSecond(cc.game.frameRate);
        }
        emit({meta,rows,clocks:clocksSummary,events});
        return;
      }
      for(const fps of [60,30]){
        cc.game.frameRate=fps;
        if(fps===30)await sleep(3000);
        for(const quality of ['high','medium','low','off']){
          run.ink=quality==='medium'?'mid':quality==='off'?'off':'high';
          run.reducedEffects=quality==='low';
          install();
          await until(()=>visibleEnemies()===24&&entry.stage.vfx.quality===quality,'24 enemies / '+quality,10000);
          if(diagnose)await sampleClocks(fps,quality,()=>{install();tap();setTimeout(tap,185);});
          if(mode==='clocks')continue;
          await sleep(3000);
          for(let round=1;round<=3;round++){
            const name=[fps,quality,'r'+round].join('-');
            write('status',{name,completed:rows.length});
            let sample=await collect(fps,quality,180);
            if(!sample.valid){
              write(name+'-invalid',sample);
              sample=await collect(fps,quality,100);
            }
            write(name,{...sample,round});
            rows.push({fps,quality,round,policy:sample.policy,valid:sample.valid,pass:sample.frameGatePassed,
              p95:sample.frames.p95Ms,action:sample.action.p95Ms,long:sample.longFrames.ratio,
              actual:sample.frames.samples*1000/sample.elapsedMs,inputDelay:sample.inputDelay});
          }
        }
      }
    }finally{
      cc.game.frameRate=initial;
      run.camera.follow=follow;
      journey.action('pause');
      journey.action('hall');
    }
    emit({meta,rows,clocks:clocksSummary,events});
  }
  main().catch(err=>write('error',{message:String(err.message??err).replace(/wx[0-9a-f]{16}/gi,'[redacted]')}))
    .finally(()=>{
      wx.offHide?.(hide);wx.offShow?.(show);
      wx.setKeepScreenOn?.({keepScreenOn:false});
    });
}
