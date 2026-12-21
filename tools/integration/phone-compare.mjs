// Compare exported phone summaries, never DevTools vs a different phone or build.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const [remotePath,trialPath]=process.argv.slice(2);
assert.ok(remotePath&&trialPath,'phone-compare.mjs <remote-all-complete.json> <trial-all-complete.json>');
const [remote,trial]=[remotePath,trialPath].map(p=>JSON.parse(readFileSync(p,'utf8').replace(/^\uFEFF/,'')));
const same=['model','os','wechat','library','webgl','dpr','viewport','build','platform','engine','adaptive30'];
for(const field of same){
  assert.ok(trial.meta[field]!=null,'Missing '+field);
  assert.deepEqual(trial.meta[field],remote.meta[field],'Mismatch: '+field);
}
assert.equal(remote.meta.host,'remote');
assert.equal(remote.meta.envVersion,'develop');
assert.equal(remote.meta.operatorRemote,true);
assert.equal(trial.meta.host,'trial');
assert.equal(trial.meta.envVersion,'trial');
assert.equal(trial.meta.operatorRemote,false);
assert.notEqual(trial.meta.debug,true);
assert.ok(['ios','android'].includes(trial.meta.platform));
assert.ok(['v0.10.0-rc.2','v0.10.0-rc.3'].includes(trial.meta.build));
assert.equal(trial.meta.engine,'3.8.7');
assert.equal(trial.meta.adaptive30,trial.meta.build==='v0.10.0-rc.3');
for(const sample of [remote,trial]){
  assert.equal(sample.meta.mode,'all');
  assert.equal(sample.rows.length,24);
  assert.equal(sample.clocks.length,10);
  assert.deepEqual(sample.events,[],'Interrupted run');
}
const paired=[];
for(const fps of [60,30]) for(const q of ['hall','high','medium','low','off']){
  const limit=fps===60?16.7:33.3;
  const [a,b]=[remote,trial].map(s=>{
    const p=s.clocks.filter(c=>c.fps===fps&&c.quality===q);
    assert.ok(p.length===1&&p[0].valid,'Missing foreground clocks: '+fps+' '+q);
    const clock=p[0];
    assert.ok([clock.raf,clock.pacer,clock.afterDraw,clock.actual].every(n=>Number.isFinite(n)&&n>0));
    assert.ok(Number.isFinite(clock.cpu)&&clock.cpu>=0);
    assert.ok(Number.isInteger(clock.draws)&&clock.draws>1&&clock.maxGap>0&&clock.maxGap<1000);
    assert.ok(Number.isInteger(clock.gpuN)&&clock.gpuN>=0&&clock.gpuN<=clock.draws);
    assert.ok(clock.gpuN===0?clock.gpu===null:Number.isFinite(clock.gpu)&&clock.gpu>=0);
    const {entryLong,drawLong,newAtDraw}=clock.long;
    assert.equal(clock.long.limit,1500/fps);
    assert.ok([entryLong,drawLong,newAtDraw].every(n=>Number.isInteger(n)&&n>=0&&n<clock.draws));
    assert.ok(newAtDraw<=drawLong&&drawLong-newAtDraw<=entryLong&&entryLong+newAtDraw<clock.draws);
    const r=s.rows.filter(row=>row.fps===fps&&row.quality===q).sort((a,b)=>a.round-b.round);
    if(q==='hall')return p[0];
    assert.deepEqual(r.map(row=>row.round),[1,2,3]);
    for(const row of r){
      assert.ok(row.valid&&[row.actual,row.p95,row.action,row.long].every(Number.isFinite)&&
        row.actual>0&&row.p95>0&&row.action>0&&row.long>=0&&row.long<=1,'Invalid round');
      assert.equal(row.pass,row.p95<=limit&&row.action<=limit&&row.long<=.01);
    }
    const mid=key=>r.map(row=>row[key]).sort((a,b)=>a-b)[1];
    return {...clock,matrixFps:mid('actual'),p95:mid('p95'),action:mid('action'),
      worstLongPercent:Math.max(...r.map(row=>row.long))*100,longPasses:r.filter(row=>row.long<=.01).length,
      passes:r.filter(row=>row.pass).length};
  });
  const result={fps,quality:q,remote:a,trial:b,deltaRafMs:a.raf-b.raf,deltaPacerMs:a.pacer-b.pacer,
    deltaAfterDrawMs:a.afterDraw-b.afterDraw,deltaCpuMs:a.cpu-b.cpu,
    deltaGpuMs:a.gpuN&&b.gpuN?a.gpu-b.gpu:null};
  if(q!=='hall'){
    result.deltaP95Ms=a.p95-b.p95;
    result.deltaFlashMs=a.action-b.action;
    result.deltaWorstLongPoints=a.worstLongPercent-b.worstLongPercent;
  }
  paired.push(result);
}
console.log(JSON.stringify({version:trial.meta.build,trialDebug:trial.meta.debug,
  note:'Remote minus trial. Confirm detachment manually. This comparison also includes build-mode and thermal effects.',paired},null,2));
