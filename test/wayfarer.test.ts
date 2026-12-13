import test from 'node:test';
import assert from 'node:assert/strict';
import { CourtyardRun } from '../game/controls.ts';
import { Wayfarer, bindings, links, presentation } from '../game/wayfarer.ts';
import { rollKeys, steps } from '../game/footwork.ts';
import { trailingInk } from '../game/brush.ts';
import { add, length, delta } from '../game/field.ts';

const eps=1e-6;
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b);
test('SJ-08: twelve keyed stances, blank face, three flat dyes and two independent chains',()=>{
  const actor=new Wayfarer();
  const marks=[0,6,10,13,17,20,23,27,29,33,37,42];
  assert.deepEqual(steps.map(k=>k.at),marks);
  const poses=new Set<string>();
  for(let i=0;i<=48;i++){
    const parts=actor.study(i*1000/24,'steps');
    const h=actor.history[0];
    assert.equal(parts.length,bindings.length);
    if(marks.includes(i)) poses.add(JSON.stringify(parts.map(p=>p.transform)));
    if(i===13) assert.ok(parts[7].transform.p[1]>.3 && parts[14].transform.p[1]>.3);
    if(i===20) near(parts[7].transform.p[1],.095);
    if(i===29) near(parts[17].transform.p[1],.08);
    assert.equal(h.tails.length,2);
    for(const [j,chain] of h.tails.entries()) {
      assert.deepEqual(chain[0],h.knot);
      for(let s=1;s<=links;s++) {
        near(Math.hypot(...chain[s].map((v,k)=>v-chain[s-1][k])),(j?2.51:2.95)/links);
      }
    }
    assert.notDeepEqual(h.tails[0][links],h.tails[1][links]);
    if(i!==0)continue;
    const tones=new Set<string>();
    for(const [index,{mesh}] of parts.entries()){
      for(let j=0;j<mesh.colors.length;j+=4) {
        const dye=mesh.colors.slice(j,j+4).join('');
        tones.add(dye);
        if(dye==='1001') assert.equal(index,0);
        if(index===1) assert.equal(dye,'0001');
      }
    }
    assert.deepEqual([...tones].sort(),['0001','1001','1111']);
    const x=parts[2].mesh.positions.filter((_,i)=>i%3===0);
    const ratio=(Math.max(...x)-Math.min(...x))/2.49;
    assert.ok(ratio>.72 && ratio<.8);
  }
  assert.equal(poses.size,12);
});

test('all eight roll targets, support hand, shoulder transfer, crossing boots and grounded reset',()=>{
  const h=new Wayfarer();
  assert.deepEqual(rollKeys.map(k=>k.at),[0,40,70,105,135,165,200,240]);
  for(let ms=0;ms<=240;ms+=5) {
    const p=h.study(ms,'roll').map(x=>x.transform.p);
    if(ms===40||ms===70) near(p[17][1],.08);
    if(ms===105 || ms===135){
      for(const boot of [p[7],p[14]]) {
        assert.ok(boot[1]>p[0][1] && boot[1]>p[8][1]);
        assert.ok(ms===105?boot[2]<p[8][2]:boot[2]>p[8][2]);
      }
      assert.ok(h.history[0].tails.every(t=>t[links][2]<-1));
    }
    if(ms===200) for(const i of [7,14])near(p[i][1],.095);
    if(ms===240)assert.ok(p[7][1]>.39 && p[14][2]<-.6);
  }
});

test('a live double tap travels 3 m in 240 ms then runs, no duplicate landing on turn or pause',()=>{
  const r=new CourtyardRun(),h=new Wayfarer();
  r.restart();
  const tap=()=>{r.press(1,{x:300,y:367}); r.release(1,{x:300,y:367});};
  tap(); r.update(100); tap();
  const b=r.battle, start={...b.player};
  let contacts=0;
  for(let t=0;t<=300;t+=10){
    if(t)r.update(10);
    const snapshot=JSON.stringify(r.snapshot());
    const parts=h.sample(b);
    const sample=h.history[0];
    if(sample.contact) contacts++;
    if(t===200)assert.ok(sample.contact);
    if(t===240) {
      near(length(delta(b.player,start)),3);
      assert.equal(b.rollStart,undefined);
      assert.equal(b.remaining('roll'),910);
    }
    if(t===250){assert.ok(b.walking); near(length(delta(b.player,start)),3.05);}
    if(t===110) {
      assert.equal(b.beginCharge(),false);
      const saved=structuredClone(r.snapshot()),copy=new CourtyardRun();
      copy.restore(saved);
      const other=new Wayfarer().sample(copy.battle);
      assert.deepEqual(other.map(v=>v.transform),parts.map(v=>v.transform));
    }
    for(let i=0;i<8;i++){
      const posed=presentation(b.player,i*Math.PI/4).parts(parts);
      assert.ok(posed.every(v=>v.transform.p.every(Number.isFinite)));
      assert.equal(h.sample(b),parts);
    }
    const colors=new Set<string>();
    trailingInk({polygon(_,c){colors.add(c);},rect(_,c){colors.add(c);},path(){},text(){}},r,h.history);
    assert.ok(colors.has('#ff0000'));
    assert.ok([...colors].every(c=>['#ff0000','#000000','#ffffff'].includes(c)));
    assert.equal(JSON.stringify(r.snapshot()),snapshot);
  }
  assert.equal(contacts,1);
  assert.ok(b.beginCharge());
  r.restart();
  r.battle.roll(add(r.battle.player,{x:1,z:0}));
  h.sample(r.battle);
  assert.equal(h.history.length,1);
});

test('reduced effects keep both pieces of silk while turn and foot marks are suppressed',()=>{
  const r=new CourtyardRun(),h=new Wayfarer();
  r.restart();r.reducedEffects=true;
  r.battle.move(add(r.battle.player,{x:1,z:0}));
  for(let t=0;t<35;t++){
    r.update(10);
    if(t===12)r.battle.move(add(r.battle.player,{x:-1,z:0}));
    h.sample(r.battle);
  }
  const colors=new Set<string>();
  trailingInk({polygon(_,c){colors.add(c);},rect(_,c){colors.add(c);},path(){},text(){}},r,h.history);
  assert.deepEqual([...colors],['#ff0000']);
  assert.ok(h.history[0].pivot<250);
});
