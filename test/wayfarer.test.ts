import test from 'node:test';
import assert from 'node:assert/strict';
import { CourtyardRun } from '../game/controls.ts';
import { Wayfarer, bindings, links, presentation, modelWash, figureScale } from '../game/wayfarer.ts';
import { glidePose, rollKeys, rollMotion, sampleKeys, steps } from '../game/footwork.ts';
import { soak, wetStroke } from '../game/wash.ts';
import { trailingInk } from '../game/brush.ts';
import { add, length, delta } from '../game/field.ts';

const eps=1e-6;
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b);
test('SJ-08: twelve keyed stances, blank face, washed pigments and two independent chains',()=>{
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
        const [r,g,b,a]=mesh.colors.slice(j,j+4);
        assert.equal(a,1);
        assert.ok([r,g,b].every(c=>c>=0&&c<=1));
        if(r>g*2) assert.equal(index,0);
        else assert.ok(Math.abs(r-b)<.05);
        if(index===1) assert.ok(b<.014);
        tones.add(r.toFixed(3));
      }
    }
    assert.ok(tones.size>100);
    const layer=modelWash(parts);
    assert.equal(layer.length,16); // coat, brim, two hems and six washed parts per side
    for(const {mesh,transform} of layer){
      assert.ok(parts.some(part=>part.transform===transform));
      const alpha=mesh.colors.filter((v,i)=>i%4===3);
      assert.ok(Math.min(...alpha)===0 && Math.max(...alpha)>.25 && Math.max(...alpha)<1);
      assert.ok(mesh.indices.every(i=>i>=0&&i<alpha.length));
    }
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
    assert.ok(colors.has('#cc1717'));
    assert.ok([...colors].filter(c=>c.startsWith('#17202a')&&c.length===9).length>6);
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
  assert.deepEqual([...colors],['#cc1717']);
  assert.equal(h.history[0].turn?.pivot.step,'push');
  assert.ok(h.history[0].turn!.land>0);
});

test('display size and all attachment distances scale around the same stationary foot origin',()=>{
  const r=new CourtyardRun(),h=new Wayfarer();r.restart();
  const origin=r.battle.player, parts=h.sample(r.battle);
  near(figureScale,.70);
  for(let i=0;i<8;i++) {
    const p=presentation(origin,i*Math.PI/4);
    assert.deepEqual(p.map([origin.x,0,origin.z]),[origin.x,0,origin.z]);
    const dist=([x,y,z]:number[])=>Math.hypot(x-origin.x,y,z-origin.z);
    p.parts(parts).forEach(({transform},j)=>{
      near(dist(transform.p),figureScale*dist(parts[j].transform.p));
      transform.s.forEach((k,n)=>near(k,parts[j].transform.s[n]*figureScale));
    });
  }
});

test('spline and breakdowns retain all roll contacts',()=>{
  assert.equal(rollMotion.length,15);
  for(const k of rollKeys){
    const pose=sampleKeys(rollMotion,k.at);
    near(pose.spine,k.spine);
    near(pose.brim,k.brim);
    near(pose.front[1],k.front[1]);
  }
  for(let i=0;i<=240;i++){
    const p=sampleKeys(rollMotion,i);
    assert.ok(p.front[1]>=.095-eps&&p.rear[1]>=.095-eps&&p.palm[1]>=.08-eps);
  }
});

test('one push sustains the glide and the trailing leg returns on landing',()=>{
  const actor=new Wayfarer(),r=new CourtyardRun();
  r.restart();
  const heights:number[]=[];
  for(let t=0;t<=2080;t+=10){
    if(t) r.update(10);
    if(t===20) r.battle.move(add(r.battle.player,{x:1,z:0}));
    actor.sample(r.battle);
    const h=actor.history[0];
    if(t>=340 && t<=1240){
      const [x,y,z]=presentation(h.origin,0).map(h.brim);
      heights.push(r.camera.project({x,z},y).y);
      assert.ok(h.limbs.every(l=>l.leg[2][1]>.24));
      assert.ok(h.limbs[1].mist>.95 && h.limbs[0].mist===0);
      assert.ok(actor.plumes[1].transform.s[0]>.95);
    }
  }
  assert.ok(Math.max(...heights)-Math.min(...heights)<.6);
  const landed=actor.history[0];
  assert.ok(!r.battle.walking);
  for(const limb of landed.limbs) {
    near(limb.leg[2][1],.095);
    near(limb.mist,0);
  }
  assert.deepEqual(glidePose(460,-1).front,glidePose(460,1).rear);
  assert.equal(actor.history.filter(frame=>frame.contact).length,1);
});

test('glide, pivot and live roll avoid a single-frame reset of the moving joints',()=>{
  const r=new CourtyardRun(),actor=new Wayfarer();
  r.restart();
  let prev:number[][]=[],vel:number[][]=[],peak=0;
  for(let t=0;t<=1800;t+=10){
    if(t)r.update(10);
    if([10,430,840,1160,1260].includes(t)){
      const p={x:t===430?59:301,y:367};
      r.press(1,p);r.release(1,p);
    }
    const b=r.battle,parts=actor.sample(b);
    const joints=[1,7,14,10,17,6,13,9,16].map(i=>{
      const [x,y,z]=parts[i].transform.p;
      return [x-b.player.x,y,z-b.player.z];
    });
    const d=joints.map((q,i)=>q.map((x,j)=>x-(prev[i]?.[j]??x)));
    if(t>=20) for(const [i,v] of d.entries())
      peak=Math.max(peak,Math.hypot(...v.map((x,j)=>x-vel[i][j])));
    prev=joints;vel=d;
  }
  assert.ok(peak<.55, String(peak));
});

test('wet stroke spreads and fades deterministically, leaving no afterimage past expiry',()=>{
  const sample=(age:number)=>{
    let area=0,total=0;
    const p={text(){},rect(){},path(){},polygon(pts:{x:number,y:number}[],c:string){
      for(const v of pts)area=Math.max(area,Math.abs(v.y));
      total+=Number.parseInt(c.slice(-2),16);
    }};
    wetStroke(p,[{x:0,y:0},{x:10,y:0},{x:20,y:0},{x:30,y:0}],10,age,7);
    soak(p,{x:12,y:0},12,age,4);
    return {area,total};
  };
  const a=sample(0),b=sample(.55);
  assert.deepEqual(b,sample(.55));
  assert.ok(b.area>a.area&&b.total<a.total);
  assert.deepEqual(sample(1),{area:0,total:0});
});
