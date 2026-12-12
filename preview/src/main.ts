import { CourtyardRun } from '../../game/controls.ts';
import { seededRandom } from '../../game/cards.ts';
import type { Button } from '../../game/controls.ts';
import { HEIGHT, WIDTH } from '../../game/field.ts';
import { paintBattle } from '../../game/overlay.ts';
import type { Painting } from '../../game/overlay.ts';
import { makeWorld } from './world.ts';

const canvas = document.querySelector<HTMLCanvasElement>('#controls')!;
const ctx = canvas.getContext('2d')!;
const emit = (name: string, detail: unknown) =>
  canvas.dispatchEvent(new CustomEvent(name, { detail, bubbles: true }));
const seed = new URLSearchParams(location.search).get('seed');
const run = new CourtyardRun(result => emit('courtyard-result', result),
  seed === null ? undefined : seededRandom(Number(seed)), {
    onDraft: offer => emit('volume-draft', offer),
    onFinish: result => emit('volume-result', result),
  });

const draw: Painting = {
  rect(box, fill, radius = 0) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, radius);
    ctx.fill();
  },
  path(points, color, width, close = false) {
    if (!points.length) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (const p of points.slice(1)) ctx.lineTo(p.x, p.y);
    if (close) ctx.closePath();
    ctx.stroke();
  },
  text(value, x, y, size, color, align = 'left') {
    ctx.fillStyle = color;
    ctx.font = size + 'px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
  },
};

function point(e: PointerEvent) {
  const box = canvas.getBoundingClientRect();
  return { x: (e.clientX - box.left) * WIDTH / box.width, y: (e.clientY - box.top) * HEIGHT / box.height };
}

async function start() {
  const world = await makeWorld(document.querySelector<HTMLCanvasElement>('#world')!);
  canvas.dataset.assets = world.source;
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    run.press(e.pointerId, point(e));
  });
  canvas.addEventListener('pointermove', e => run.drag(e.pointerId, point(e)));
  canvas.addEventListener('pointerup', e => run.release(e.pointerId, point(e)));
  canvas.addEventListener('pointercancel', e => run.cancel(e.pointerId));
  canvas.addEventListener('lostpointercapture', e => run.cancel(e.pointerId));
  document.addEventListener('visibilitychange', () => { if (document.hidden) run.background(); });
  window.addEventListener('blur', () => run.background());
  window.addEventListener('pagehide', () => run.background());
  const keys: Record<string, Button> = { Enter: 'primary', '1': 'pick1', '2': 'pick2', '3': 'pick3', r: 'turn', e: 'execute', q: 'shock' };
  window.addEventListener('keydown', e => {
    if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key === 'p' || key === 'Escape') {
      if (run.battle.phase === 'paused') run.activate('primary');
      else run.background();
    } else if (keys[key]) {
      run.activate(keys[key]);
    }
  });

  let previous = performance.now();
  function frame(now: number) {
    run.update(now - previous);
    previous = now;
    if (!document.hidden) {
      const ratio = Math.min(devicePixelRatio, 2);
      const width = Math.round(canvas.clientWidth * ratio);
      const height = Math.round(canvas.clientHeight * ratio);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      ctx.setTransform(width / WIDTH, 0, 0, height / HEIGHT, 0, 0);
      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      world.draw(run);
      paintBattle(draw, run);
      canvas.dataset.phase = run.offer ? 'draft' : run.battle.phase;
      canvas.dataset.stage = String(run.battle.stage.number);
      canvas.dataset.battleMs = String(run.battle.ms);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

start().catch(error => {
  console.error(error);
  canvas.insertAdjacentText('afterend', '需要支持 WebGL 2 的浏览器。');
});
