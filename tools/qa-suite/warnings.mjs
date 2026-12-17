import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';

export const shapes = ['double-ring', 'circle', 'sector', 'line', 'parallel-lines'];
export const qualities = ['high', 'medium', 'low', 'off'];
export const sides = ['left', 'right'];
export const moments = ['during-flash', 'landing'];

export function visiblePixels(real, noWarning, background) {
  assert.equal(real.length, noWarning.length);
  assert.equal(real.length, background.length);
  assert.equal(real.length % 4, 0);
  const differs = (a, b, i) => Math.abs(a[i] - b[i]) > 12
    || Math.abs(a[i + 1] - b[i + 1]) > 12 || Math.abs(a[i + 2] - b[i + 2]) > 12;
  let actor = 0, warning = 0, overlap = 0;
  for (let i = 0; i < real.length; i += 4) {
    const body = differs(noWarning, background, i);
    const line = differs(real, noWarning, i);
    if (body) actor++;
    if (line) warning++;
    if (body && line) overlap++;
  }
  return { actor, warning, overlap };
}

export function checkWarnings(folder, index) {
  assert.equal(index.schema, 1);
  const base = resolve(folder);
  const used = new Set();
  function image(path, size) {
    const file = resolve(base, path);
    assert.ok(file.startsWith(base + sep) && !used.has(file), 'Invalid or reused capture ' + path);
    used.add(file);
    const pixels = readFileSync(file);
    assert.equal(pixels.length, size, path + ' RGBA byte length');
    return pixels;
  }
  const rows = new Map();
  for (const sample of index.cases) {
    const label = [sample.shape, sample.quality, sample.side, sample.moment].join('/');
    assert.ok(!rows.has(label), 'Duplicate warning case ' + label);
    assert.ok(Number.isInteger(sample.width) && Number.isInteger(sample.height)
      && sample.width > 0 && sample.height > 0 && sample.width <= 4096 && sample.height <= 4096, label);
    assert.equal(sample.enemyCount, 24, label + ' visible enemies');
    // Raw warning footprint must actually cross the actor in the unoccluded exposure.
    const size = sample.width * sample.height * 4;
    const background = image(sample.background, size);
    const noWarning = image(sample.noWarning, size);
    const rawWarning = image(sample.rawWarning, size);
    const challenged = visiblePixels(rawWarning, noWarning, background);
    const metrics = visiblePixels(image(sample.real, size), noWarning, background);
    assert.ok(challenged.overlap > 0, label + ' geometry never challenges the silhouette');
    assert.ok(metrics.actor > 100 && metrics.warning > 150, label + ' empty actor or warning mask');
    assert.equal(metrics.overlap, 0, label + ' warning paints over solid actor');
    rows.set(label, { label, ...metrics, unoccludedOverlap: challenged.overlap });
  }
  for (const shape of shapes) for (const quality of qualities) for (const side of sides) for (const moment of moments) {
    const label = [shape, quality, side, moment].join('/');
    assert.ok(rows.has(label), 'Missing warning case ' + label);
  }
  assert.equal(rows.size, shapes.length * qualities.length * sides.length * moments.length);
  return [...rows.values()];
}
