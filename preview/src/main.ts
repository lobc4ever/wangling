import { Journey } from '../../game/journey.ts';
import { Book } from '../../game/book.ts';
import { localHost } from '../../game/platform.ts';
import { demoHost } from './demo.ts';
import { HEIGHT, WIDTH } from '../../game/field.ts';
import type { Painting } from '../../game/overlay.ts';
import { makeWorld } from './world.ts';

const canvas = document.querySelector<HTMLCanvasElement>('#controls')!;
const ctx = canvas.getContext('2d')!;
const emit = (name: string, detail: unknown) =>
  canvas.dispatchEvent(new CustomEvent(name, { detail, bubbles: true }));
const seed = new URLSearchParams(location.search).get('seed');
const demo = new URLSearchParams(location.search).get('demo');
const journey = new Journey(demo ? demoHost(demo) : localHost(() => localStorage), {
    onResult: result => emit('courtyard-result', result),
    onDraft: offer => emit('volume-draft', offer),
    onFinish: result => emit('volume-result', result),
  }, undefined, seed === null ? undefined : Number(seed));
const book = new Book(journey);

const draw: Painting = {
  pen: ctx,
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
  polygon(points,color) {
    ctx.fillStyle=color;
    ctx.beginPath();
    for (const point of points) ctx.lineTo(point.x,point.y);
    ctx.closePath();
    ctx.fill();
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
    book.press(e.pointerId, point(e));
  });
  canvas.addEventListener('pointermove', e => book.drag(e.pointerId, point(e)));
  canvas.addEventListener('pointerup', e => book.release(e.pointerId, point(e)));
  canvas.addEventListener('pointercancel', e => book.cancel(e.pointerId));
  canvas.addEventListener('lostpointercapture', e => book.cancel(e.pointerId));
  const show = () => { if (!document.hidden) journey.foreground(); };
  document.addEventListener('visibilitychange', () => document.hidden ? book.background() : show());
  window.addEventListener('blur', () => book.background());
  window.addEventListener('focus', show);
  window.addEventListener('pageshow', show);
  window.addEventListener('pagehide', () => book.background());
  const keys: Record<string, Parameters<Book['key']>[0]> = { Enter: 'primary', '1': 'pick1', '2': 'pick2', '3': 'pick3',
    r: 'turn', e: 'execute', q: 'shock', v: 'video', b: 'rank', h: 'hall', s: 'share', f: 'settle', n: 'new', o: 'settings' };
  window.addEventListener('keydown', e => {
    if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key === 'i') {
      const run=journey.run;
      run.ink=run.ink==='high'?'off':run.ink==='off'?'mid':'high';
      canvas.dataset.ink=run.ink;
    } else if (key === 'p' || key === 'Escape') {
      book.key('back');
    } else if (keys[key]) {
      book.key(keys[key]);
    }
  });

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let previous = performance.now();
  function frame(now: number) {
    if (!document.hidden && !book.advanceUI(now-previous,reducedMotion.matches)) journey.update(now-previous);
    const run = journey.run;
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
      const hero = world.draw(run);
      book.paint(draw, hero);
      canvas.dataset.phase = journey.screen !== 'play' ? journey.screen : run.summary ? 'summary' : run.offer ? 'draft' : run.battle.phase;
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
