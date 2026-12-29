import assert from 'node:assert/strict';
import { resolve } from 'node:path';

// Drive only the simulation clock and camera. Keep the packaged actor, animation,
// level, depth buffer and ink materials intact, including the GL1 fallback.
export async function run({ page, output, capture, dest, reel }) {
  await page.evaluate(async () => {
    const r = entry.run,
      b = r.battle,
      soldier = b.enemies.find((e) => e.kind === 'soldier');
    entry.journey.update = () => {};
    if (!soldier) throw Error('Missing opening soldier');
    b.enemies.length = 0;
    for (const arrival of b.arrivals.slice(b.cursor)) arrival.due += 30000;
    b.player = { x: -3.8, z: -4 };
    b.facing = { x: 0.8, z: 0.6 };
    b.startedMoving = b.lessonDone = true;
    b.ms = 2000;
    r.camera.follow(b.player);
    entry.stage.reset();
    const tick = () => new Promise((ok) => cc.director.once(cc.Director.EVENT_AFTER_DRAW, () => ok()));
    // Hash the actual draw buffers at the frozen pose. One colour tuple
    // encodes mass, pigment, reflection and age. The shape of a current
    // can change independently of these attributes.
    const fingerprint = async (data) => {
      const hash = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('');
    };
    const normal = entry.cameraPose.bind(entry);
    entry.cameraPose = () => {
      if (!window.detail) return normal();
      const { x, z } = b.player;
      entry.node.setPosition(x - 0.12, 3.92, z + 6.1);
      entry.node.lookAt(new cc.Vec3(x - 0.12, 0.67, z));
    };
    window.detail = true;
    entry.hudNode.active = false;
    window.stepWater = async (t) => {
      if (t === 1000) b.move({ x: 8, z: -4 });
      if (t === 1800) {
        b.running = false;
        if (!b.roll({ x: 7, z: -6 })) throw Error('Roll unavailable');
      }
      if (t === 2600 && !b.crescent({ x: -0.8, z: 0.6 })) throw Error('Crescent unavailable');
      if (t === 3360 && !b.beginCharge()) throw Error('Charge unavailable');
      if (t === 4280 && !b.releaseCharge()) throw Error('Release unavailable');
      if (t === 5200) {
        b.enemies.push({
          ...soldier,
          id: 101,
          kind: 'soldier',
          warning: null,
          pos: { x: b.player.x - 1.84, z: b.player.z - 0.49 },
          facing: { x: 1, z: 0 },
          hp: 500,
          maxHp: 500,
          recovery: 99999,
          walking: false,
          spawnedAt: 0,
        });
        b.move({ x: -7, z: -5 });
      }
      if (t === 6120) b.running = false;
      if (t) b.advance(40);
      r.camera.follow(b.player);
      await tick();
      await tick();
      const { hero, vfx } = entry.stage;
      const { geometry, field } = vfx.system;
      if (
        !geometry.positions.subarray(0, geometry.vertices * 3).every(Number.isFinite) ||
        !field.positions.subarray(0, field.vertices * 3).every(Number.isFinite)
      )
        throw Error('Bad VFX');
      return {
        t,
        clip: hero.clip,
        elapsed: hero.elapsed,
        x: b.player.x,
        z: b.player.z,
        vertices: geometry.vertices,
        parcels: vfx.system.water.count,
        mist: vfx.system.water.mistCount,
        pigment: await fingerprint(field.colors.subarray(0, field.vertices * 4)),
        strokes: await fingerprint(geometry.positions.subarray(0, geometry.vertices * 3)),
        strokeColors: await fingerprint(geometry.colors.subarray(0, geometry.vertices * 4)),
        calls: vfx.drawCalls,
        quality: vfx.quality,
      };
    };
    window.frameWater = async (detail) => {
      window.detail = detail;
      entry.hudNode.active = !detail;
      await tick();
      await tick();
    };
    await tick();
  });
  const frames = [];
  const stills = new Map([
    [480, 'rest'],
    [1560, 'run'],
    [1920, 'roll'],
    [2400, 'landing'],
    [2680, 'cut'],
    [4120, 'charge'],
    [4400, 'release'],
    [5080, 'recover'],
    [5400, 'auto'],
    [6520, 'stop'],
  ]);
  for (let t = 0; t < 7200; t += 40) {
    const record = await page.evaluate((t) => stepWater(t), t);
    frames.push(record);
    if (reel || stills.has(t)) {
      const name = reel ? 'frame-' + String(t / 40).padStart(3, '0') : stills.get(t);
      await page.screenshot({
        path: resolve(dest, name + '.png'),
        clip: { x: 0, y: 200, width: 360, height: 240 },
      });
    }
    if (!reel && [480, 1560, 1920, 2680].includes(t)) {
      await page.evaluate(() => frameWater(false));
      await capture('battle-' + stills.get(t));
      await page.evaluate(() => frameWater(true));
    }
  }
  await output('flow.json', frames);
  const clips = new Set(frames.map((f) => f.clip));
  console.log(
    [...clips],
    'VFX calls',
    Math.max(...frames.map((f) => f.calls)),
    'parcels',
    Math.max(...frames.map((f) => f.parcels)),
  );
  for (const clip of ['Rest', 'Run', 'Roll', 'Three_Beats', 'Run_Attack', 'Run_Brake'])
    assert.ok(clips.has(clip), clip);
  assert.ok(frames.every((f) => f.calls > 0 && f.calls <= (f.quality === 'low' ? 2 : 3)));
}
