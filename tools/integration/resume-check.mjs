// Failure and missing evidence must remain distinguishable on hosts that
// cannot expose audio state or support a synchronous pixel readback.
export function checkResume({events,first,resumed,after,intervals,telemetry,meta}) {
  const pair=events.length===2&&events[0].type==='hide'&&events[1].type==='show';
  const hidden=pair?events[0]:null;
  const backgroundMs=pair?events[1].wallMs-hidden.wallMs:null;
  const validIntervals=intervals.length===60&&intervals.every(v=>Number.isFinite(v)&&v>0);
  const limit=1500/meta.defaultFps;
  const long=validIntervals?intervals.filter(dt=>dt>limit).length:null;
  const checks={
    events:pair&&backgroundMs>=3000,
    firstDraw:Number.isFinite(first.firstDrawMs)&&first.firstDrawMs>=0,
    pixels:first.colors==null?null:first.colors>5,
    frozen:!!hidden&&hidden.ms===first.ms&&first.phase==='paused'&&resumed.ms===first.ms&&
      resumed.phase==='paused'&&resumed.hidden===false&&resumed.stage===hidden.stage,
    countdown:resumed.countdown==='countdown'&&after.phase==='battle'&&after.ms>resumed.ms,
    audio:after.audio==null?null:after.audio==='running',
    telemetry:telemetry==null?null:telemetry.length===1&&Number.isFinite(telemetry[0].firstDrawMs)
      &&telemetry[0].firstDrawMs>=0&&telemetry[0].backgroundMs>=0,
    cadence:validIntervals&&long===0,
  };
  const status=Object.values(checks).includes(false)?'failed':Object.values(checks).includes(null)?'incomplete':'passed';
  return {status,checks,backgroundMs,long,thresholdMs:limit,
    p95Ms:validIntervals?[...intervals].sort((a,b)=>a-b)[56]:null};
}
