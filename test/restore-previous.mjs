import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { Journey } from '../game/journey.ts';
import { playStep } from './campaign-replay.ts';
if (!process.argv[2]) throw Error('需要解压后的 v0.5.0-rc.1 源码目录');
const { Journey: Old } = await import(pathToFileURL(resolve(process.argv[2],'game/journey.ts')).href);
let slot;
const old = new Old({read:()=>undefined, write:s=>slot=s},{},undefined,199);
old.action('primary');
for (let stage=1; stage<=21; stage++) {
  const b = old.run.battle;
  assert.equal(b.stage.number,stage);
  while (b.ms<59000 && old.playing) {playStep(b);old.update(20)}
  assert.equal(b.ms,59000);
  old.background();
  const sounds=[];
  const current = new Journey({read:()=>slot,write:()=>{},feedback:(_,c)=>{if(c!=='play' && c!=='pause')sounds.push(c);}});
  assert.equal(current.hasSave,true);
  current.action('primary');
  for(let i=0;i<30;i++)current.update(100);
  assert.equal(sounds.length,0);
  assert.equal(current.run.battle.ms,59000);
  old.foreground();old.action('primary');
  for(let i=0;i<30;i++)old.update(100);
  for(const j of [current,old]) {
    while(j.playing && j.run.battle.ms<120000){playStep(j.run.battle);j.update(20);}
    assert.ok(j.run.offer);
  }
  assert.deepEqual(current.run.battle.result,b.result);
  assert.deepEqual(current.run.offer,old.run.offer);
  console.log(stage, b.ms, b.kills,current.run.total);
  old.action('pick1');old.action('primary');
}
