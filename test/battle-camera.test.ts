import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { markHeight } from '../game/battle.ts';
import { CourtyardRun } from '../game/controls.ts';
import {
  AHEAD, BATTLE_LENS, FollowCamera, HEIGHT, HERO_HALF_HEIGHT, WIDTH, add, delta, length, unit,
} from '../game/field.ts';
import { paintBattle } from '../game/overlay.ts';

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
}

test('battle lens matches an independent view/projection matrix and picks the ground across all eight turns', () => {
  const c = new FollowCamera();
  const player = { x: -3.8, z: 6.2 };
  c.follow(player);
  c.useBattleLens();
  const { fov, near: front, far, distance, elevation } = BATTLE_LENS;
  const lens = new PerspectiveCamera(fov, WIDTH / HEIGHT, front, far);
  for (let i = 0; i < 8; ++i) {
    near(c.yaw, i * Math.PI / 4);
    const { focus, eye } = c;
    near(length(delta(player, focus)), AHEAD);
    lens.position.set(eye.x, eye.y, eye.z);
    const target = new Vector3(focus.x, 0, focus.z);
    near(lens.position.distanceTo(target), distance);
    near(Math.asin(eye.y / distance) * 180 / Math.PI, elevation);
    lens.lookAt(target);
    lens.updateMatrixWorld();
    for (const x of [0, 24, 180, 297.5, WIDTH]) for (const y of [0, 121, 320, 526, HEIGHT]) {
      const world = c.ground({ x, y });
      for (const h of [0, 0.045, 1.36, 1.65, 3.563]) {
        const p = new Vector3(world.x, h, world.z).project(lens);
        const q = c.project(world, h);
        near(q.x, (p.x + 1) * WIDTH / 2);
        near(q.y, (1 - p.y) * HEIGHT / 2);
        if (!h) { near(q.x, x); near(q.y, y); }
      }
    }
    const foot = c.project(player);
    near(foot.x, WIDTH / 2);
    assert.ok(foot.y > 350 && foot.y < 400);
    const span = (z: number) => c.project(add(add(player, c.back, z), c.right)).x - foot.x;
    near(span(0), HEIGHT / (2 * HERO_HALF_HEIGHT));
    assert.ok(span(-5) < span(0) && span(0) < span(3));
    // Pick a point behind the actual eye plane, including for the higher lens.
    const behind = c.project(add(add(focus, c.back, distance / Math.cos(elevation * Math.PI/180) + 2), c.right, 2), 0.75);
    assert.ok(Number.isFinite(behind.y) && behind.y > HEIGHT && behind.x > WIDTH);
    c.turn(player);
  }
  near(c.yaw, 0);
});

test('the portrait lens covers the central arena from above and keeps the hero clear of the footer', () => {
  const c = new FollowCamera(), hero = {x:0,z:-4};
  c.useBattleLens();
  c.follow(hero);
  assert.ok(c.eye.y >= 24);
  for (let i=0;i<8;i++) {
    const {y}=c.project(hero);
    const width=length(delta(c.ground({x:0,y}),c.ground({x:WIDTH,y})));
    assert.ok(width >= 16 && width <= 18);
    assert.ok(y >= HEIGHT*.58 && y <= HEIGHT*.625);
    assert.ok(c.project(add(hero,c.back,-12)).y > 75);
    assert.ok(c.project(add(hero,c.back,5)).y < 510);
    c.turn(hero);
  }
});

test('swipe preview and release stay parallel to the stroke from the feet during camera shake', () => {
  for (let turn = 0; turn < 8; turn++) for (const [dx, dy] of [[121,-82],[-94,57],[0,-123],[99,0]]) {
    const r = new CourtyardRun();
    r.restart();
    const c = r.camera, b = r.battle;
    c.useBattleLens();
    for (let i = 0; i < turn; i++) r.activate('turn');
    c.focus = add(c.focus, {x:0.11, z:-0.09});
    const origin = c.project(b.player);
    r.press(1, {x:124, y:332});
    const end = {x:124+dx, y:332+dy};
    r.drag(1, end);
    const dir = r.swipe!;
    near(length(dir), 1);
    const tip = c.project(add(b.player, dir, b.crescentRadius));
    const vx = tip.x - origin.x, vy = tip.y - origin.y;
    near(vx * dy - vy * dx, 0);
    assert.ok(vx * dx + vy * dy > 0);
    r.release(1, end);
    assert.equal(b.action?.kind, 'crescent');
    near(length(delta(b.facing, dir)), 0);
    assert.deepEqual(c.groundDirection(0, 0), { x: 0, z: 0 });
  }
});

test('turn button, tap, double-tap and the painted execution stamp share one battle lens', () => {
  for (let turn = 0; turn < 8; ++turn) {
    const r = new CourtyardRun();
    r.restart();
    const b = r.battle, c = r.camera;
    c.useBattleLens();
    const tap = (x: number, y: number) => { r.press(7, {x,y}); r.release(7, {x,y}); };
    for (let i = 0; i < turn; ++i) tap(39, 42);
    near(c.yaw, turn * Math.PI / 4);
    const goal = add(add(b.player, c.back, -1.8), c.right, 1.25);
    const pt = c.project(goal);
    tap(pt.x, pt.y);
    const direction = unit(delta(goal, b.player));
    near(length(delta(b.heading, direction)), 0);
    tap(pt.x, pt.y);
    assert.equal(b.rollStart, 0);
    near(length(delta(b.facing, direction)), 0);

    r.restart();
    for (let i = 0; i < turn; ++i) tap(39, 42);
    const enemy = r.battle.enemies[0];
    enemy.pos = goal;
    enemy.markUntil = 1200;
    const nominal = markHeight(enemy.kind);
    const top = c.project(goal, 1.49), foot = c.project(goal);
    const other = c.project({ ...goal }, nominal);
    c.headMarkers.set(goal, {nominal, top:1.49, gap:14});
    const mark = c.project(goal, nominal);
    near(mark.x, top.x);
    near(mark.y, top.y - 14);
    assert.deepEqual(c.project(goal), foot);
    assert.deepEqual(c.project({ ...goal }, nominal), other);
    let hits = 0;
    paintBattle({ worldVfx:true, path(){}, rect(){}, text(label, x, y) {
      if (label === '斩') { hits++; near(x, mark.x); near(y, mark.y); }
    } }, r);
    assert.equal(hits, 1);
    tap(mark.x, mark.y);
    assert.equal(r.battle.action?.kind, 'execute');
    assert.equal(r.battle.action?.contacts?.[0].id, enemy.id);
  }
});
