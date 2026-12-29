import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Soundtrack, audioReader, CLIPS, strikeSound } from '../game/soundtrack.ts';
import { ENEMIES, isBoss, CAMPAIGN, endlessStage } from '../game/waves.ts';
import { CourtyardBattle } from '../game/battle.ts';
import { Journey } from '../game/journey.ts';
import type { EnemyKind } from '../game/waves.ts';
import { setImmediate } from 'node:timers/promises';
import { playStep } from './campaign-replay.ts';

const prefs = { music: true, sound: true };
test('WeChat loads one effects package and only the stage packages actually requested',async()=>{
  const loaded:string[]=[], paths:string[]=[];
  const read=audioReader({
    loadSubpackage({name,success}){loaded.push(name);queueMicrotask(success);},
    getFileSystemManager(){return {
      readFile({filePath,success}){paths.push(filePath);success({data:new ArrayBuffer(8)});}
    };}
  });
  await Promise.all(CLIPS.map(key=>read('audio/sfx/'+key+'.mp3')));
  await Promise.all([1,4,1].map(n=>read('audio/bgm/stage0'+n+'.mp3')));
  assert.deepEqual(loaded,['snd_sfx','snd_stage01','snd_stage04']);
  assert.equal(paths.filter(p=>p.startsWith('audio/sfx/')).length,55);
  assert.deepEqual(paths.slice(-3).sort(),['audio/stage01/stage01.mp3','audio/stage01/stage01.mp3','audio/stage04/stage04.mp3']);
});
test('a rejected subpackage can load again without a stale read',async()=>{
  let attempts=0, reads=0;
  const read=audioReader({
    loadSubpackage({success,fail}){if(++attempts===1)fail(Error('offline'));else success();},
    getFileSystemManager(){return {readFile({success}){reads++;success({data:new ArrayBuffer(8)});}};}
  });
  await assert.rejects(read('audio/bgm/stage01.mp3'),/offline/);
  assert.equal(reads,0);
  await read('audio/bgm/stage01.mp3');
  assert.equal(reads,1);
});
test('the existing music and effects switches survive a save round trip',()=>{
  let data='';
  const host={read:()=>data,write:(s:string)=>{data=s;}};
  const j=new Journey(host);
  j.settings.music=false;
  j.settings.sound=false;
  j.action('primary');
  j.pause();
  const restored=new Journey(host);
  assert.ok(data);
  assert.equal(restored.settings.music,false);
  assert.equal(restored.settings.sound,false);
});
function setup() {
  const starts: any[] = [], reads: string[] = [];
  const context = {
    currentTime: 0,
    createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; },
    createBufferSource() {
      return { buffer: null, loop: false, playbackRate: {value:1}, connect() {}, disconnect() {},
        stopped:false, start(at:number, offset:number) { starts.push({src:this, at, offset, key:this.buffer}); },
        stop() { this.stopped = true; } };
    },
    decodeAudioData(path: string, done: (b:unknown) => void) { done({ path, duration: 60 }); },
  };
  const bank = new Soundtrack(context as any, async path => { reads.push(path); return path as any; });
  return { starts, context, bank, reads, names: () => starts.map(s=>s.key.path.split('/').pop().split('.')[0]) };
}
test('sound bank covers the whole roster, three blades and separate skills and follow-ups', () => {
  assert.equal(CLIPS.length, 55);
  assert.deepEqual(CLIPS.slice(0,2),['pickup','upgrade']);
  assert.equal(new Set(CLIPS).size, CLIPS.length);
  for (const kind of Object.keys(ENEMIES) as EnemyKind[]) {
    for (const suffix of ['voice','attack','death']) assert.ok(CLIPS.includes(kind+'_'+suffix));
    assert.equal(CLIPS.includes(kind+'_death2'),!isBoss(kind));
  }
  for (const kind of ['crescent','charge','echo','return','fracture','shadow','blade','shock','execute']) {
    assert.equal(strikeSound('echo',{kind} as any),kind);
    assert.ok(CLIPS.includes(kind));
  }
  assert.equal(strikeSound('guard',{kind:'charge'} as any),'guard');
  assert.equal(strikeSound('heavy',{kind:'auto'} as any),'heavy');
});
test('20 scenes and endless use their battle layout and only one active loop, resume at the saved offset',async()=>{
  const {bank,starts,context} = setup();
  for (const stage of [...CAMPAIGN,endlessStage(1),endlessStage(7)]) {
    const b = new CourtyardBattle(undefined,{stage});
    bank.tick({music:true,sound:false} as any,'play',b);
    await setImmediate();
    assert.equal(starts.at(-1).key.path,'audio/bgm/'+stage.model.toLowerCase()+'.mp3');
    assert.equal(starts.filter(x=>!x.src.stopped).length,1);
    context.currentTime+=12.5;
    bank.pause();
    assert.ok(starts.at(-1).src.stopped);
    bank.tick({music:true,sound:false} as any,'play',b);
    assert.equal(starts.at(-1).offset,12.5);
  }
  bank.dispose();
  assert.ok(starts.every(s=>s.src.stopped));
});
test('paused, superseded and disposed loads never start in the background',async()=>{
  const {bank,starts}=setup();
  const a=new CourtyardBattle(), b=new CourtyardBattle(undefined,{stage:CAMPAIGN[4]});
  bank.tick(prefs as any,'play',a);
  bank.pause();
  await setImmediate();
  assert.equal(starts.length,0);
  bank.tick(prefs as any,'play',b);
  bank.tick(prefs as any,'play',a);
  await setImmediate();
  assert.deepEqual(starts.map(x=>x.key.path),['audio/bgm/stage01.mp3']);
  bank.tick(prefs as any,'play',b);
  bank.dispose();
  await setImmediate();
  assert.equal(starts.length,1);
});
test('a real three-kill crescent produces a single cut and one collapse, no music on mute',async()=>{
  const {bank,names,reads}=setup();
  await bank.warm();
  const j=new Journey({ read:()=>null,write(){},feedback:(settings,cue,_,scene,cut)=>{
    if (scene && cue!=='pause') bank.tick(settings,cue,scene,cut);
  }},{},undefined,199);
  j.action('primary');
  for (let i=0;i<9;i++) j.update(100);
  j.run.press(0,{x:180,y:390});
  j.update(100);
  j.run.release(0,{x:180,y:260});
  assert.equal(j.run.battle.kills,3);
  assert.deepEqual(names().slice(-2),['crescent','soldier_death']);
  assert.equal(names().filter(k=>k.includes('_death')).length,1);
  assert.equal(reads.length,55);
});
test('same telegraph and impact are emitted once and a restored stale enemy stays silent',async()=>{
  const {bank,names,context}=setup();
  await bank.warm();
  const b=new CourtyardBattle();
  b.start();
  b.ms=1800;
  Object.assign(b.enemies[0],{kind:'bow',attackAt:1800});
  Object.assign(b.enemies[1],{kind:'shield',attackAt:500,lastImpactAt:1400});
  const tick=()=>bank.tick({sound:true,music:false} as any,'play',b);
  tick(); context.currentTime+=1; tick();
  b.enemies[0].lastImpactAt=b.ms=2900;
  tick(); context.currentTime+=1; tick();
  assert.deepEqual(names(),['bow_voice','bow_attack']);
  bank.tick({sound:false,music:false} as any,'shock',b);
  assert.equal(names().length,2);
});
test('WeChat can read local attacks and load only the requested music file from the configured directory',async()=>{
  const files: string[]=[], data=new ArrayBuffer(32);
  const reader=audioReader({
    getFileSystemManager:()=>({readFile({filePath,success}){ files.push(filePath);success({data}); }}),
    request({url,success}){files.push(url); success({data,statusCode:200});},
  },'https://example.invalid/scores');
  assert.equal(await reader('audio/sfx/heavy.mp3'),data);
  assert.equal(await reader('audio/bgm/stage01.mp3'),data);
  assert.deepEqual(files,['audio/sfx/heavy.mp3','https://example.invalid/scores/stage01.mp3']);
});

function win(j: Journey) {
  const b=j.run.battle;
  while (b.phase==='battle' && b.ms<90000) {
    playStep(b);
    j.update(30);
  }
  assert.equal(b.phase,'won');
}

test('first pick, second rank, duplicate claim and cancelled multi-pick use only the committed cue',()=>{
  const sounds:string[]=[];
  let finish: (result:'complete'|'cancel')=>void;
  const j=new Journey({
    read:()=>null,write(){},
    video:(_,done)=>{finish=done; return ()=>{};},
    feedback:(_,cue)=>{ if(cue==='pickup'||cue==='upgrade') sounds.push(cue); },
  },{},undefined,199);
  j.action('primary');
  win(j);
  const first=j.run.offer!;
  j.action('pick1');
  j.action('video');
  finish!('cancel');
  assert.deepEqual(sounds,[]);
  j.action('primary');
  assert.equal(j.run.claimOffer(first,0),false);
  assert.deepEqual(sounds,['pickup']);
  win(j);
  const mixed=j.run.offer!;
  assert.ok(mixed.some(c=>c.kind==='card' && c.rank>1));
  assert.ok(mixed.some(c=>c.kind==='card' && c.rank===1));
  j.action('video');
  finish!('complete'); finish!('complete');
  assert.deepEqual(sounds,['pickup','upgrade']);
});

test('normal rank-up uses guzheng and loading an already awarded save emits nothing',()=>{
  let data='';
  const sounds:string[]=[];
  const load=()=>new Journey({read:()=>data,write:s=>{data=s;},
    feedback:(_,cue)=>{ if(cue==='pickup'||cue==='upgrade') sounds.push(cue); },
  },{},undefined,199);
  const j=load();
  j.action('primary');
  for(let i=0;i<2;i++){
    win(j);j.action('pick1');j.action('primary');
  }
  assert.deepEqual(sounds,['pickup','upgrade']);
  const restored=load();
  restored.action('primary');
  assert.equal(restored.run.battle.stage.number,3);
  assert.deepEqual(sounds,['pickup','upgrade']);
});

test('reward samples keep their pitch across claims and obey SFX mute independently of music',async()=>{
  const {bank,context,names,starts}=setup();
  await bank.warm();
  const b=new CourtyardBattle();
  for(const cue of ['pickup','upgrade','pickup','upgrade'] as const){
    context.currentTime+=2;
    bank.tick({...prefs,sound:false} as any,cue,b);
    bank.tick({...prefs,music:false} as any,cue,b);
  }
  assert.deepEqual(names(),['pickup','upgrade','pickup','upgrade']);
  assert.ok(starts.every(x=>x.src.playbackRate.value===1));
  bank.dispose();
});
