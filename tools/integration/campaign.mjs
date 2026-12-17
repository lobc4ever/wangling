import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

export async function run({page,output,capture}) {
  const driver=await build({stdin:{contents:"export {playStep} from './test/campaign-replay.ts';export {seededRandom} from './game/cards.ts';",
    resolveDir:fileURLToPath(new URL('../../',import.meta.url))},format:'iife',globalName:'qa',write:false,bundle:true,platform:'browser'});
  await page.addScriptTag({content:driver.outputFiles[0].text});
  const rows=[];
  await page.evaluate(async()=>{
    const j=entry.journey;
    j.action('pause');
    j.action('settings');
    const r=entry.run;
    for(const target of ['mid','low','off','high']){
      j.action('quality');
      await new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>ok()));
      if((r.reducedEffects?'low':r.ink)!==target)throw Error('settings '+target);
      const quality=target==='mid'?'medium':target;
      if(entry.stage.vfx.quality!==quality || entry.scenery.quality!==(target==='off'?'low':quality))
        throw Error('Renderer setting '+target);
    }
    j.action('back');
    j.update=()=>{};
    r.random=qa.seededRandom(199);
    r.restart();
  });
  for(let n=1;n<=21;n++){
    await page.waitForFunction(n=>entry.failed || (!entry.loading && entry.stage.signature===String(n) && entry.lastBattle===entry.run.battle),n,{timeout:25000});
    const row=await page.evaluate(async n=>{
      if(entry.failed)throw Error('Failed to load '+n);
      const r=entry.run,b=r.battle;
      if(entry.scenery.model!==b.stage.model) throw Error('Landscape mismatch '+n);
      let peak=0;
      const kinds=new Set();
      const clips=new Set();
      let frames=0;
      while(b.phase==='battle' && b.ms<165000) {
        for(let i=0;i<40 && b.phase==='battle';i++){
          qa.playStep(b);r.update(20);
          peak=Math.max(peak,b.enemies.length);
          for(const e of b.enemies)kinds.add(e.kind);
        }
        await new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>ok()));
        frames++;
        for(const u of entry.stage.units.values())clips.add(u.kind+'/'+u.clip);
      }
      return {stage:b.stage.number,model:entry.scenery.model,ms:b.ms,phase:b.phase,kills:b.kills,target:b.arrivals.length,live:b.enemies.length,
        pending:b.pending,revive:r.reviveUsed,peak,kinds:[...kinds],clips:[...clips],frames,bundles:[...entry.stage.bundles.keys()]};
    },n);
    rows.push(row);
    console.log(row.stage,row.phase,row.ms,row.kills,row.bundles);
    await output('web-campaign.json',{seed:199,driver:'20 ms simulation, one presentation per 40 fixed inputs',rows});
    assert.ok(row.stage===n && row.phase==='won' && row.ms>=60000 && !row.live && !row.pending && !row.revive && row.target===row.kills && row.peak<=24);
    if(n===20 || n===21)await capture('stage-'+n);
    if(n!==21) await page.evaluate(()=>{entry.run.activate('pick1');entry.run.activate('primary');});
  }
  await page.evaluate(()=>entry.journey.action('hall'));
  await page.waitForFunction(()=>entry.stage.signature==='hall' && !entry.loading);
  const kept=await page.evaluate(()=>[...entry.stage.bundles.keys()]);
  assert.deepEqual(kept,['act01']);
}
