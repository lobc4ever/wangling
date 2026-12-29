import test from 'node:test';
import assert from 'node:assert/strict';
import { Book } from '../game/book.ts';
import { Journey } from '../game/journey.ts';
import type { Host, Outcome } from '../game/journey.ts';
import { describePick, draftState, resultState } from '../game/ink-pages.ts';
import { CARD_IDS, CARDS } from '../game/cards.ts';
import { playStep } from './campaign-replay.ts';

function fixture(extra:Partial<Host>={}) {
  let slot='';
  const host:Host={read:()=>slot,write:v=>{slot=v;},...extra};
  const j=new Journey(host,{},undefined,199), book=new Book(j);
  const tap=(x:number,y:number)=>{
    book.press(1,{x,y});
    book.release(1,{x,y});
  };
  const labels=()=>{
    const result:string[]=[];
    book.paint({text(v){result.push(v);},rect(){},path(){}});
    return result;
  };
  const tick=(ms:number)=>{
    if (!book.advanceUI(ms)) j.update(ms);
  };
  tap(180,469);
  return {j,book,tap,tick,labels,host};
}

function clear(j:Journey) {
  const b=j.run.battle;
  while (b.phase==='battle' && b.ms<155000) { playStep(b); j.update(20); }
  assert.ok(j.run.offer);
}

test('draft uses all three poses and shows the correct units, upgrades and one-stage orders',()=>{
  for (const id of CARD_IDS) {
    for (let rank=1;rank<=5;rank++) {
      const c=describePick({kind:'card',id,rank});
      assert.equal(c.name,CARDS[id].name);
      assert.ok(c.detail.includes(String(CARDS[id].values[rank-1])));
      assert.equal(c.detail.includes('→'),rank>1);
      if (rank>1) assert.ok(c.detail.includes(String(CARDS[id].values[rank-2])));
    }
  }
  assert.match(describePick({kind:'card',id:'return',rank:3}).detail,/40% → 50%/);
  for (const id of ['shield','wide','perfect'] as const) {
    assert.equal(describePick({kind:'order',id}).rank,'军令 · 一关');
  }
  const {j}=fixture();
  clear(j);
  const state=j.run.snapshot();
  for (const [i,id] of CARD_IDS.entries()) {
    state.draft.locked=[id,CARD_IDS[(i+1)%8],CARD_IDS[(i+2)%8]].map(id=>({kind:'card',id,rank:1}));
    j.run.restore(state);
    assert.deepEqual(draftState(j.run).cards.map(c=>c.row).sort(),[0,1,2]);
  }
  state.draft.stars={...state.draft.stars,return:2,sigil:2};
  state.draft.locked=[{kind:'card',id:'echo',rank:1},{kind:'card',id:'armor',rank:1},{kind:'card',id:'return',rank:3}];
  j.run.restore(state);
  const {cards}=draftState(j.run);
  assert.deepEqual(cards.map(c=>c.row),[2,1,0]);
  assert.equal(cards[2].pair,'合刃');
  assert.match(cards[2].detail,/40% → 50%/);
});

test('tap select, leave, resume, stamp and fade do not spend new battle time or accept stray touches',()=>{
  const {j,book,tap,tick,labels,host}=fixture();
  clear(j);
  tick(460);
  tap(85,560);
  assert.ok(j.run.offer);
  tap(155,220);
  tap(151,336);
  assert.equal(j.run.selected,1);
  tap(180,609);
  tick(319);
  tap(180,469);
  assert.equal(j.screen,'hall');
  tick(1);
  tap(180,469);
  tick(460);
  assert.equal(j.run.selected,1);
  const chosen=j.run.offer![1];
  tap(96,560);
  assert.equal(j.run.battle.stage.number,2);
  assert.equal(new Journey(host).run.battle.stage.number,2);
  tick(220);
  assert.ok(labels().includes('已'));
  book.key('back'); tap(290,590);
  tick(519);
  assert.equal(j.run.battle.phase,'battle');
  assert.equal(j.run.battle.ms,0);
  tick(1);
  assert.equal(j.run.battle.stage.number,2);
  assert.ok(chosen.kind==='card' && j.run.ranks[chosen.id]===1);
  assert.equal(j.run.battle.ms,0);
  tick(20);
  assert.equal(j.run.battle.ms,20);
});

test('result compares against the previous best and three consecutive replays ignore double input',()=>{
  const {j,tap,tick,labels}=fixture();
  const results=[
    [11960,0,12480,true,'+520 分'],[12480,0,10280,false,'2,200 分'],
    [12480,0,12480,false,''],[12480,2,12480,false,'2 关'],
  ] as const;
  for (const [total,cleared,score,high,gap] of results) {
    j.best={id:'previous',total,cleared};
    j.run.battle.score.parts.kills=score;
    tap(290,590);
    tap(180,516);
    tick(460);
    const state=resultState(j);
    assert.equal(state.high,high);
    assert.equal(state.change,gap);
    assert.equal(state.s.parts.kills,score);
    assert.equal(labels().filter(s=>s==='总榜').length,1);
    tap(180,552);
    tap(180,244);
    tick(319);
    assert.ok(labels().some(text=>/^再\s*战$/.test(text)));
    assert.equal(j.run.battle.ms,0);
    assert.equal(j.run.battle.startedMoving,false);
    tick(1);
    assert.equal(j.run.battle.stage.number,1);
    assert.equal(j.run.total,0);
  }
});

test('roll and charge inhibit both keys without dropping the selected target timer',()=>{
  const {j,tap,tick,labels}=fixture();
  const b=j.run.battle;
  const e=b.enemies[0];
  e.pos={x:b.player.x+1,z:b.player.z};
  e.markUntil=1800;
  b.rage=100;
  assert.ok(labels().includes('怒满可放'));
  assert.ok(b.roll({x:b.player.x+2,z:b.player.z}));
  tick(100);
  assert.ok(labels().includes('1.7秒'));
  tap(180,597);
  assert.equal(b.rage,100);
  assert.equal(j.run.notice,'闪身中');
  assert.ok(!labels().includes('怒满可放'));
  tick(100);tick(40);
  assert.ok(b.beginCharge());
  assert.equal(b.shock(),false);
  assert.equal(b.execute(e),false);
  assert.ok(labels().includes('蓄力中'));
  b.cancelCharge();
  assert.ok(labels().includes('怒满可放'));
  tap(180,597);
  assert.equal(b.rage,0);
  assert.equal(b.actionLock,'收招中');
});

test('reduced motion skips exits and async ads use one offer token even on duplicate callbacks',()=>{
  let result:(outcome:Outcome)=>void;
  const {j,tap,tick,book}=fixture({video:(_,done)=>{result=done;return ()=>{};}});
  clear(j);
  tap(277,559);
  result!('cancel');
  assert.ok(j.run.offer);
  tap(277,559);
  result!('complete');result!('complete');
  tick(500);
  assert.equal(j.run.battle.ms,0);
  assert.equal(j.run.battle.stage.number,2);
  assert.equal(Object.values(j.run.ranks).reduce((a,b)=>a+b),3);
  tick(240);
  j.run.reducedEffects=true;
  book.key('back');
  book.key('settle');
  book.key('primary');
  tick(20);
  assert.equal(j.run.battle.ms,20);
});
