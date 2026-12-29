import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

// Observe the bytes that actually enter Chrome's decoder, including the five
// equal-tempo loops. Do not mock the mixer, codec or battle's signal handlers.
export async function observe(page) {
  const hashes=JSON.parse(await readFile(new URL('../audio-v1.2.0.json',import.meta.url),'utf8'));
  await page.addInitScript(hashes=>{
    const ids=new WeakMap();
    window.audioQA={decoded:[],starts:[],errors:[],stops:[]};
    const q=window.audioQA;
    const decode=AudioContext.prototype.decodeAudioData;
    AudioContext.prototype.decodeAudioData=function(data,success,failure) {
      const id=q.decoded.push('pending')-1;
      crypto.subtle.digest('SHA-256',data).then(buffer=>{
        const sum=Array.from(new Uint8Array(buffer),b=>b.toString(16).padStart(2,'0')).join('');
        q.decoded[id]=Object.keys(hashes).find(k=>hashes[k]===sum)??'unknown';
      });
      return decode.call(this,data,buffer=>{ids.set(buffer,id);success?.(buffer);},error=>{
        q.errors.push(String(error));failure?.(error);
      });
    };
    const proto=AudioBufferSourceNode.prototype;
    const play=proto.start,stop=proto.stop;
    proto.start=function(...args) {
      q.starts.push({id:ids.get(this.buffer),stage:window.entry?.run.battle.stage.number,
        loop:this.loop,at:args[1]||0,state:this.context.state});
      return play.apply(this,args);
    };
    proto.stop=function(...args) {
      if(this.loop)q.stops.push(ids.get(this.buffer));
      return stop.apply(this,args);
    };
  },hashes);
}

export async function run({page,output,capture,paired,mode}) {
  const driver=await build({entryPoints:[fileURLToPath(new URL('../../test/campaign-replay.ts',import.meta.url))],
    format:'iife',globalName:'driver',write:false,bundle:true,platform:'browser'});
  await page.addScriptTag({content:driver.outputFiles[0].text});
  const ready=()=>page.waitForFunction(()=>!entry.book.turn.locked && !entry.loading &&
    entry.lastBattle===entry.run.battle && entry.stage.signature===String(entry.run.battle.stage.number),null,{timeout:24000});
  await page.waitForFunction(()=>audioQA.decoded.length>=56&&audioQA.starts.some(c=>c.loop),null,{timeout:16000});
  await page.evaluate(()=>{
    const j=entry.journey;
    window.tickAudio=j.update.bind(j);
    j.update=()=>{};
  });
  const picks=[];
  for(let n=1;n<=5;++n) {
    await ready();
    await page.evaluate(()=>tickAudio(25));
    await page.waitForFunction(n=>audioQA.starts.some(c=>c.stage===n&&c.loop),n,{timeout:12000});
    if(n===5)break;
    const grade=await page.evaluate(()=>{
      const b=entry.run.battle;
      while(b.phase==='battle'&&b.ms<125000) {driver.playStep(b);tickAudio(30);}
      if(b.phase!=='won')throw Error('Cannot reach award, '+b.phase);
      return entry.run.offer[0].rank>1?'upgrade':'pickup';
    });
    picks.push(grade);
    await page.waitForFunction(()=>!entry.book.turn.locked && entry.book.turn.motion.age>=460);
    // Allow tails from the accelerated battle to finish before hearing the reward.
    await page.waitForTimeout(900);
    await page.touchscreen.tap(180,212);
    await page.touchscreen.tap(93,559);
    await page.waitForFunction(n=>entry.run.battle.stage.number===n+1,n,{timeout:6500});
  }
  await capture(mode+'-stage05');
  await page.waitForFunction(()=>!audioQA.decoded.includes('pending'));
  const report=await page.evaluate(()=>({
    ...audioQA,calls:(window.calls??[]).filter(c=>c.startsWith('snd_')),
    played:audioQA.starts.map(c=>audioQA.decoded[c.id]),
  }));
  await output(mode+'-recordings.json',report);
  assert.deepEqual(report.errors,[]);
  assert.equal(report.decoded.length,60);
  assert.equal(new Set(report.decoded).size,60);
  assert.ok(!report.decoded.includes('unknown'));
  assert.deepEqual(report.starts.filter(s=>s.loop).map(s=>report.decoded[s.id]),
    [1,2,3,4,5].map(n=>'audio/bgm/stage0'+n+'.mp3'));
  assert.deepEqual(report.played.filter(p=>/\/(pickup|upgrade)\.mp3$/.test(p)),
    picks.map(p=>'audio/sfx/'+p+'.mp3'));
  assert.ok(report.played.some(p=>/\/(light|backhand|heavy|crescent)\.mp3$/.test(p)));
  assert.equal(report.stops.length,4);
  assert.ok(report.starts.every(c=>c.state==='running'));
  if(paired)assert.deepEqual(report.calls,['snd_sfx',...[1,2,3,4,5].map(n=>'snd_stage0'+n)]);
  console.log('60 approved files decoded. Five stage loops, four stops and rewards:',picks);
}
