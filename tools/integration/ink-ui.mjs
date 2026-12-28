import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

// Test the built Creator application. Only the simulation clock and the seed
// are controlled. All choices, navigation and replays go through real touches.
export async function run({page,output,capture}) {
  const driver=await build({entryPoints:[fileURLToPath(new URL('../../test/campaign-replay.ts',import.meta.url))],
    format:'iife',globalName:'driver',write:false,bundle:true,platform:'browser'});
  await page.addScriptTag({content:driver.outputFiles[0].text});
  const tap=(x,y)=>page.touchscreen.tap(x,y);
  const wait=async fn=>page.waitForFunction(fn,null,{timeout:12000});
  const ready=()=>wait(()=>!entry.book.turn.locked && !entry.loading &&
    entry.lastBattle===entry.run.battle && entry.stage.signature===String(entry.run.battle.stage.number));
  const stable=()=>wait(()=>!entry.book.turn.locked && entry.book.turn.motion.age>=460);
  const rows=[];
  await page.evaluate(()=>{
    const j=entry.journey;
    const update=j.update.bind(j);
    j.update=()=>{};
    window.replayUntil=predicate=>{
      const b=entry.run.battle;
      while(b.phase==='battle' && b.ms<150000 && !predicate(b)) {
        driver.playStep(b);
        update(20);
      }
      return b.ms;
    };
  });
  for (let n=1;n<=5;n++) {
    await ready();
    if (n===4) {
      await page.evaluate(()=>replayUntil(b=>b.ms>8500 && !b.actionLock && b.executionTarget()));
      await page.waitForTimeout(150);
      await capture('ink-ui-battle');
      assert.ok(await page.evaluate(()=>!!entry.run.battle.executionTarget()));
      await tap(72,595);
      assert.equal(await page.evaluate(()=>entry.run.battle.action.kind),'execute');
    }
    await page.evaluate(()=>replayUntil(()=>false));
    await wait(()=>!!entry.run.offer);
    await stable();
    const row=await page.evaluate(()=>({
      stage:entry.run.battle.stage.number,score:entry.run.total,
      offer:entry.run.offer.map(o=>o.id), health:entry.run.battle.health,ms:entry.run.battle.ms
    }));
    assert.equal(row.stage,n);
    rows.push(row);
    if (n===5) {
      assert.deepEqual(row.offer,['return','armor','echo']);
      await tap(240,328);
      await page.waitForTimeout(180);
      await capture('ink-ui-armor');
      await tap(209,440);
      await tap(218,212);
      await page.waitForTimeout(180);
      await capture('ink-ui-choice');
      assert.equal(await page.evaluate(()=>entry.run.previewLink(0)?.name),'合刃');
      await tap(170,610);
      await wait(()=>!entry.book.turn.locked && entry.stage.signature==='hall' && !entry.loading);
      await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok()))));
      await capture('ink-ui-resume');
      await tap(180,469);
      await ready();
      await stable();
      assert.deepEqual(await page.evaluate(()=>[entry.run.selected,entry.run.total]),[0,row.score]);
    } else await tap(170,[330,215,330,215][n-1]);
    await tap(93,559);
    if (n===5) {
      await page.waitForTimeout(183);
      await capture('ink-ui-seal');
      await tap(288,587);
    }
    await ready();
    assert.deepEqual(await page.evaluate(()=>[entry.run.battle.stage.number,entry.run.battle.ms,entry.run.total]),
      [n+1,0,row.score]);
  }
  assert.deepEqual(await page.evaluate(()=>entry.journey.links),['合刃']);
  await capture('ink-ui-link');
  const settle=async()=>{
    await tap(288,594);
    await wait(()=>entry.run.battle.phase==='paused');
    await tap(180,515);
    await wait(()=>!!entry.run.summary);
    await stable();
    return page.evaluate(()=>{
      const j=entry.journey, s=entry.run.summary;
      return {score:s.total,parts:s.parts,best:j.best.total,previous:j.previousBest?.total,personal:j.personal};
    });
  };
  const first=await settle();
  await capture('ink-ui-first-record');
  assert.equal(Object.values(first.parts).reduce((a,b)=>a+b),first.score);
  const replay=async()=>{
    await tap(180,554);
    await ready();
    assert.equal(await page.evaluate(()=>entry.run.battle.stage.number),1);
  };
  await replay();
  await page.evaluate(()=>replayUntil(b=>b.ms>=31000));
  const second=await settle();
  assert.equal(second.best,first.score);
  assert.equal(second.previous,first.score);
  assert.ok(second.score<first.score);
  await capture('ink-ui-record');
  await tap(179,604);
  await wait(()=>!entry.book.turn.locked && entry.journey.screen==='share');
  await tap(178,560);
  await stable();
  await tap(79,604);
  await wait(()=>!entry.book.turn.locked && entry.journey.screen==='rank');
  await tap(180,560);
  await stable();
  await tap(284,606);
  await wait(()=>!entry.book.turn.locked && entry.journey.screen==='hall' && entry.stage.signature==='hall' && !entry.loading);
  await tap(180,469);
  await ready();
  await page.evaluate(()=>replayUntil(b=>b.ms>=45000));
  await settle();
  await replay();
  await page.evaluate(()=>replayUntil(b=>b.ms>=6000));
  await settle();
  await replay();
  assert.deepEqual(await page.evaluate(()=>[entry.run.total,entry.journey.best.total]),[0,first.score]);
  const opacity=await page.evaluate(()=>fades);
  for (const [key,values] of Object.entries(opacity)) {
    assert.ok(values.some(v=>v>0 && v<.5) && values.some(v=>v>.5 && v<1),key+' missing fade');
  }
  await output('ink-ui.json',{seed:186,rows,first,second,replays:3,link:'合刃',opacity});
}
