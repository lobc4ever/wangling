// Run against the directories emitted by campaign-smoke with YANJIN_CAPTURE=film and fps.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const root = process.argv[2];
if (!root) throw Error('Pass the capture directory containing before, after and paired fps runs.');
const json = (dir, file) => JSON.parse(readFileSync(join(root,dir,file+'.json'),'utf8'));
const before = json('before','frames');
const after = json('after','frames');
assert.equal(before.length,1300);
assert.deepEqual(after,before,'camera, event or combat divergence');
assert.deepEqual(after.slice(0,100).filter(f=>f.effects.includes('auto')).map(f=>f.ms),[320,560,860]);
assert.deepEqual([...new Set(after.map(f=>f.stage))],[1,2,3,4,5]);
const moves = new Set(after.flatMap(f=>f.effects));
for (const kind of ['auto','crescent','charge','roll','execute','shock']) assert.ok(moves.has(kind),kind);
const stats = frames => {
  const sorted = [...frames].sort((a,b)=>a-b);
  const pct = p => sorted[Math.ceil(p*frames.length)-1];
  return {
    count:frames.length, fps:+(frames.length*1000/frames.reduce((a,b)=>a+b,0)).toFixed(3),
    median:pct(0.5), p95:pct(0.95), p99:pct(0.99), max:sorted.at(-1),
    over20:frames.filter(ms=>ms>20).length, over33:frames.filter(ms=>ms>1000/30).length,
  };
};
let fixture;
function group(side) {
  const runs = [1,2,3].map(i=>json(side+'-'+i,'dynamic'));
  for(const run of runs) {
    const {browser,renderer,width,height,count,ms,threats,attacks,hpSum,frames} = run;
    assert.equal(count,24);
    assert.equal(ms,60000);
    assert.equal(frames.length,3600);
    assert.ok(frames.every(x=>Number.isFinite(x) && x>0));
    const key={browser,renderer,width,height,count,ms,threats,attacks,hpSum};
    fixture ??= key;
    assert.deepEqual(key,fixture);
    assert.equal(stats(frames).p95,run.p95);
  }
  return {runs:runs.map(r=>stats(r.frames)),pooled:stats(runs.flatMap(r=>r.frames))};
}
const old=group('before'), current=group('after');
console.log(JSON.stringify({pairedFrames:after.length,fixture,old,current},null,2));
