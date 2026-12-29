// Standalone function: used inside the Web player and the opt-in wx diagnostic
// build. Never installed during runStandard. All timestamps use one monotonic
// origin, except GPU durations (EXT_disjoint_timer_query_webgl2 nanoseconds).
export async function clocks(cc, host, durationMs=8500, pulse) {
  const d=cc.director, E=cc.Director;
  const pacer=cc.game._pacer, tick=pacer?.onTick;
  if(typeof tick!=='function')throw Error('Missing Cocos 3.8.7 Pacer.onTick');
  const gl=d.root.device.gl;
  const gpu=gl?.createQuery && gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const pending=[],frames=[],raf=[];
  let query,frame,discarded=0,active=true;
  const t0=performance.now(), now=()=>performance.now()-t0;
  const oldRaf=pacer._rAF;
  // Web Pacer owns _rAF. On mini-game use a parallel host observer since the
  // engine captures global requestAnimationFrame in its module scope.
  const direct=typeof oldRaf==='function';
  let observer;
  const observed=(stamp)=>{
    if(!active)return;
    raf.push([now(),Number.isFinite(stamp)?stamp:null]);
    observer=host.requestAnimationFrame(observed);
  };
  const remove=()=>{
    for(const pendingQuery of pending)gl.deleteQuery(pendingQuery.q);
    discarded+=pending.length;
    pending.length=0;
  };
  const poll=()=>{
    if(!pending.length)return;
    if(gl.getParameter(gpu.GPU_DISJOINT_EXT)){remove();return;}
    while(pending.length&&gl.getQueryParameter(pending[0].q,gl.QUERY_RESULT_AVAILABLE)) {
      const completed=pending.shift();
      const elapsed=gl.getQueryParameter(completed.q,gl.QUERY_RESULT);
      if(Number.isFinite(elapsed)&&elapsed>=0)completed.row.gpuMs=elapsed/1e6;
      else discarded++;
      gl.deleteQuery(completed.q);
    }
  };
  const before=()=>{
    if(!frame)return;
    frame.beforeDrawMs=now();
    if(gpu && frames.length%8===0 && pending.length<12) {
      query=gl.createQuery();
      if(query)gl.beginQuery(gpu.TIME_ELAPSED_EXT,query);
    }
  };
  const after=()=>{
    if(!frame)return;
    frame.afterDrawMs=now();
    if(query){
      gl.endQuery(gpu.TIME_ELAPSED_EXT);
      pending.push({q:query,row:frame});
      query=undefined;
    }
    frames.push(frame);
    frame=undefined;
    poll();
  };
  let timer;
  try {
    if(direct) {
      pacer._rAF=function(fn) {
        return oldRaf.call(this,function(stamp){
          if(active)raf.push([now(),Number.isFinite(stamp)?stamp:null]);
          return fn.call(this,stamp);
        });
      };
    } else {
      if(!host.requestAnimationFrame||!host.cancelAnimationFrame)throw Error('Missing host rAF');
      observer=host.requestAnimationFrame(observed);
    }
    pacer.onTick=function(){
      frame={startMs:now(),rafIndex:direct&&raf.length?raf.length-1:null,
        slot:direct?pacer._frameCount-1:null,beforeDrawMs:null,afterDrawMs:null,gpuMs:null};
      return tick.call(this);
    };
    d.on(E.EVENT_BEFORE_DRAW,before);
    d.on(E.EVENT_AFTER_DRAW,after);
    if(pulse)timer=setInterval(pulse,2000);
    await new Promise(ok=>setTimeout(ok,durationMs));
  } finally {
    active=false;
    if(timer!==undefined)clearInterval(timer);
    if(direct)pacer._rAF=oldRaf;
    if(observer!==undefined)host.cancelAnimationFrame(observer);
    pacer.onTick=tick;
    d.off(E.EVENT_BEFORE_DRAW,before);
    d.off(E.EVENT_AFTER_DRAW,after);
    if(query){gl.endQuery(gpu.TIME_ELAPSED_EXT);gl.deleteQuery(query);discarded++;}
    poll();remove();
  }
  return {durationMs:now(),rafMode:direct?'pacer-rAF':'parallel-rAF',rafColumns:['callbackMs','hostStamp'],
    gpuTimer:!!gpu,discarded,raf,frames};
}
