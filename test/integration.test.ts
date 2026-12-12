import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { Book } from '../game/book.ts';
import { Journey } from '../game/journey.ts';
import { safePortrait, WIDTH, HEIGHT } from '../game/field.ts';
import { executeBox, pauseBox, turnBox, shockBox, draftBoxes } from '../game/controls.ts';
import { wechatHost } from '../game/platform.ts';
import { playStep } from './campaign-replay.ts';
import { CAMPAIGN, endlessStage } from '../game/waves.ts';
import { CourtyardBattle } from '../game/battle.ts';

test('safe area, capsule and inverse touches at DPR 1/2/3', () => {
  for (const [w,h,top,bottom,menu] of [[360,640,20,640,56],[390,844,47,810,86],[320,568,0,568,0],
    [430,932,59,898,96],[768,1024,24,1004,66]]) {
    for (const dpr of [1,2,3]) {
      const area = { windowWidth:w, windowHeight:h, safeArea:{ left:0,right:w,top,bottom } };
      const v = safePortrait(w*dpr,h*dpr,area,menu);
      assert.ok(v.top / dpr >= Math.max(top,menu) - 1e-6);
      assert.ok((v.top + HEIGHT*v.scale)/dpr <= bottom + 1e-6);
      assert.ok(v.left >= -1e-6 && v.left + WIDTH*v.scale <= w*dpr + 1e-6);
      for (const box of [executeBox,pauseBox,turnBox,shockBox,...draftBoxes]) {
        assert.ok(box.w >= 44 && box.h >= 44);
        const x = box.x + box.w/2, y = box.y + box.h/2;
        const touch = { x: v.left + x*v.scale, y: h*dpr - v.top - y*v.scale };
        assert.ok(Math.abs((touch.x-v.left)/v.scale-x) < 1e-6);
        assert.ok(Math.abs((h*dpr-touch.y-v.top)/v.scale-y) < 1e-6);
      }
    }
  }
});

test('one slot never enables the other reward; pause at 59s survives a low-frame-rate restore', () => {
  let data = '';
  const host = wechatHost({
    getStorageSync: () => data, setStorageSync: (_, s) => { data = s; },
    createRewardedVideoAd: () => { throw Error('unconfigured slot'); },
  }, { revive: 'fixture' });
  const first = new Journey(host);
  first.action('primary');
  for (let i=0; i<590; i++) { playStep(first.run.battle); first.update(100); }
  first.background();
  const next = new Journey(host);
  next.action('primary');
  const b = next.run.battle;
  for (let i=0; i<30; i++) next.update(100);
  assert.equal(b.ms, 59000);
  assert.ok(b.pending >= 6);
  next.update(5000);
  assert.equal(b.ms, 59100);
  while (b.phase === 'battle' && b.ms < 90000) { playStep(b); next.update(100); }
  assert.ok(next.run.offer);
  assert.equal(next.videoAvailable, false);
  next.action('video');
  assert.equal(next.pending, false);
  next.action('pick1');
  next.action('primary');
  assert.equal(next.run.battle.stage.number, 2);
});

test('opening hint, 45 degree turn, mirrored pause, stale touch, all book pages and share fields', async () => {
  let slot = '';
  const j = new Journey({ read:()=>slot, write:s=>{slot=s;} });
  const book = new Book(j);
  const tap = (x:number,y:number) => { book.press(3,{x,y}); book.release(3,{x,y}); };
  const labels = () => {
    const seen:string[] = [];
    book.paint({ text(value) { seen.push(value); }, rect(){}, path(){} });
    assert.doesNotMatch(seen.join(' '), /助力|辅助榜|复活次数|广告次数/);
    return seen;
  };
  assert.ok(labels().includes('开始突围'));
  j.action('collection'); labels(); j.action('back');
  j.action('settings'); labels(); j.action('left'); j.action('back');
  tap(180,388);
  assert.ok(labels().includes('点在队伍后面'));
  tap(180,213);
  assert.ok(!labels().includes('点在队伍后面'));
  tap(38,42);
  assert.equal(j.run.camera.yaw, Math.PI/4);
  tap(65,590);
  assert.ok(labels().includes('暂歇'));
  j.action('guide'); labels(); j.action('back');
  j.action('hall'); labels(); j.action('new'); labels(); j.action('back');
  j.action('primary');
  for (let i=0;i<30;i++) j.update(100);
  book.press(3,{x:180,y:220});
  book.background();
  j.foreground(); book.release(3,{x:101,y:260});
  assert.equal(j.run.battle.remaining('crescent'), 0);
  j.action('settle'); labels();
  j.action('rank'); await Promise.resolve();
  assert.ok(labels().includes('总榜'));
  j.action('back'); j.action('share'); labels();
  assert.doesNotMatch(j.shareText,/助力|全拿|复活|视频/);
  j.action('back'); j.action('primary');
  while (j.playing && j.run.battle.ms < 90000) j.update(100);
  assert.ok(j.run.down);
  labels();
  for (const path of ['game/book.ts','game/overlay.ts','wechat/board.ts','game/platform.ts']) {
    assert.doesNotMatch(readFileSync(path,'utf8'), /助力|复活次数|广告次数/);
  }
});

test('package loader waits through concurrent failures and only retries failed packages', () => {
  const script = readFileSync('tools/preload.js','utf8').replace("['PACKS']", "['a','b','c']");
  const calls = [], prompts = [];
  let started = 0;
  runInNewContext(script + '\n__initApp();', { startCreator(){ started++; },
    wx: { showLoading(){}, hideLoading(){}, showModal:p=>prompts.push(p), loadSubpackage:p=>calls.push(p) } });
  calls[1].fail(); calls[2].fail(); calls[0].success();
  assert.equal(prompts.length, 1);
  prompts[0].success();
  assert.deepEqual(calls.map(x=>x.name), ['a','b','c','b','c']);
  calls[4].success();
  assert.equal(started,0);
  calls[3].success();
  assert.equal(started,1);
});

test('all stages and six endless samples preserve queue and score under a full field at 59 and 65s', () => {
  for (const stage of [...CAMPAIGN, ...[1,2,5,10,15,20].map(endlessStage)]) {
    const b = new CourtyardBattle(undefined, {stage});
    b.start();
    for (let frame=1; frame<=650; frame++) {
      // Suppress enemy attacks only, to force a backlog without a death.
      for (const e of b.enemies) e.recovery = 90000;
      b.advance(100);
      if (frame === 590 || frame === 650) {
        assert.equal(b.ms, frame*100);
        assert.equal(b.enemies.length,24);
        assert.equal(b.pending, b.arrivals.length-24);
        assert.deepEqual(b.enemies.map(e=>e.id),b.arrivals.slice(0,24).map(a=>a.id));
        assert.equal(b.nextArrival.id,25);
        assert.equal(b.score.parts.clear,0);
        assert.equal(b.result,null);
        b.pause();
        b.advance(30000);
        b.resume();
        b.advance(3000);
        assert.equal(b.ms,frame*100);
      }
    }
  }
});
