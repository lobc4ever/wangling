import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FollowCamera, HEIGHT, WIDTH } from '../game/field.ts';
import { buildLandscape } from '../game/stage-landscape.ts';
import { StageMesh, Surface } from '../game/stage-mesh.ts';
import { castLandscape, SHADOW_SIZE, SHADOW_SPAN } from '../game/stage-shadow.ts';
import { FIRST_VOLUME, CAMPAIGN, endlessStage } from '../game/waves.ts';

// The same checks run on the private Creator geometry when given its asset directory.
function library(model: string) {
  if (!process.env.INK_STAGES) return undefined;
  return Uint8Array.from(readFileSync(join(process.env.INK_STAGES, model + '.bin'))).buffer;
}

for (const stage of FIRST_VOLUME) {
  test(stage.name + ' has solid landmarks, 16-bit sections and a clear combat floor', () => {
    const m = buildLandscape(stage, library(stage.model));
    const { positions: p, indices, normals, sections } = m;
    assert.ok(p.length / 3 < 65536 && indices.length % 3 === 0);
    assert.ok(p.length === normals.length && p.every(Number.isFinite) && normals.every(Number.isFinite));
    const { left, right, north, south } = stage.bounds;
    for (const [i,section] of sections.entries()) {
      const end = sections[i+1] ?? {first: p.length/3, start: indices.length};
      const {first,start,name} = section;
      assert.ok(end.first > first && end.start > start && start % 3 === 0);
      for (let k = start; k < end.start; k += 3) {
        for (let j = k; j < k+3; j++) {
          assert.ok(indices[j] >= first && indices[j] < end.first, name);
          assert.equal(normals[3*indices[j]], normals[3*indices[k]], name + ' crossed surfaces');
        }
      }
      const xs = [], ys = [], zs = [];
      for (let j = first; j < end.first; ++j) {
        const x=p[j*3], y=p[j*3+1], z=p[j*3+2];
        xs.push(x); ys.push(y); zs.push(z);
        if (!name.startsWith('Obstacle ') && y > .14 && y < 2) {
          assert.ok(x<=left || x>=right || z<=north || z>=south, name+' intrudes at '+[x,y,z]);
        }
      }
      if (name.startsWith('Obstacle ')) {
        const box = stage.obstacles[Number(name.split(' ')[1])-1];
        const close = (a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-6);
        close(Math.min(...xs.slice(0,8)),box.left);
        close(Math.max(...xs.slice(0,8)),box.right);
        close(Math.min(...zs.slice(0,8)),box.north);
        close(Math.max(...zs.slice(0,8)),box.south);
      }
      if (i >= 3 && !name.startsWith('Obstacle ')) {
        assert.ok(Math.max(...xs)>Math.min(...xs) && Math.max(...zs)>Math.min(...zs));
        assert.ok(Math.max(...ys)>Math.min(...ys), name+' has no relief');
      }
    }
    assert.equal(sections.filter(s=>s.name.startsWith('Obstacle ')).length, stage.obstacles.length);
    const map = castLandscape(m);
    assert.ok(map.includes(255));
    assert.deepEqual(castLandscape(buildLandscape(stage, library(stage.model))), map);
  });
}

test('plane below islands fills all four corners at every bearing, including endless stages', () => {
  const camera = new FollowCamera();
  camera.useBattleLens();
  for (const stage of [...CAMPAIGN,endlessStage(1),endlessStage(20)]) {
    const base=FIRST_VOLUME.find(s=>s.model===stage.model)!;
    assert.deepEqual(stage.bounds,base.bounds);
    assert.deepEqual(stage.obstacles,base.obstacles);
  }
  for (const stage of FIRST_VOLUME) {
    const {left,right,north,south} = stage.bounds;
    const p = buildLandscape(stage).positions;
    for(const x of [left,right]) for(const z of [north,south]) for(let n=0; n<8; n++) {
      camera.yaw=n*Math.PI/4;
      camera.follow({x,z});
      const eye=camera.eye;
      for(const u of [0,WIDTH]) for(const v of [0,HEIGHT]) {
        const ground=camera.ground({x:u,y:v});
        const scale=(eye.y-p[1])/eye.y;
        const px=eye.x+(ground.x-eye.x)*scale, pz=eye.z+(ground.z-eye.z)*scale;
        assert.ok(px>p[0] && px<p[6] && pz>p[2] && pz<p[8]);
      }
    }
  }
});

test('shadow caster uses the actual height and omits flowing water', () => {
  const m=new StageMesh(1);
  m.box(0,0,0,1,3,1,.35,Surface.cascade);
  assert.ok(!castLandscape(m).includes(255));
  m.box(0,0,0,1,3,1,.35);
  const map=castLandscape(m);
  const sample=(x:number,z:number)=>map[4*((z*SHADOW_SIZE/SHADOW_SPAN+SHADOW_SIZE/2)*SHADOW_SIZE+x*SHADOW_SIZE/SHADOW_SPAN+SHADOW_SIZE/2)];
  assert.equal(sample(2,3),255);
  assert.equal(sample(-2,-3),0);
});

test('the three falls fan out past their lips and land behind the playable shore', () => {
  const stage = FIRST_VOLUME[3];
  const { positions, normals, sections } = buildLandscape(stage, library(stage.model));
  const start = sections.find(section => section.name === 'Three cascades')!.first;
  const streams: {x:number; y:number; z:number}[][] = [];
  for (let i = start * 3; i < positions.length; i += 3) {
    if (normals[i] !== Surface.cascade) continue;
    if (normals[i-3] !== Surface.cascade) streams.push([]);
    const [x,y,z] = positions.slice(i,i+3);
    assert.ok(z < stage.bounds.north);
    streams.at(-1)!.push({x,y,z});
  }
  assert.equal(streams.length, 3);
  for (const stream of streams) {
    const lip = stream.filter(p => p.y > 3);
    const foot = stream.filter(p => p.y < .1);
    const span = (values:number[]) => Math.max(...values) - Math.min(...values);
    assert.ok(span(foot.map(p => p.x)) > span(lip.map(p => p.x)));
    assert.ok(span(foot.map(p => p.z)) > .5);
    assert.ok(Math.min(...foot.map(p => p.z)) > Math.max(...lip.map(p => p.z)));
  }
});

test('invalid geometry cannot wrap 16-bit indices or substitute an unrelated stage', () => {
  assert.throws(()=>buildLandscape({...FIRST_VOLUME[0],model:'Stage06'}),/Unknown landscape/);
  assert.throws(()=>new StageMesh(1,new ArrayBuffer(4)),/Invalid ink/);
  const m=new StageMesh(1);
  m.positions.length=65535*3;
  assert.throws(()=>m.vertex(0,0,0,1,Surface.solid),/vertex budget/);
});
