import { CanvasTexture, LinearFilter } from 'three';

// The standalone preview has no access to the production art. Paint the same
// two UV regions once per scene load. The upper region is in ground space.
export function inkPaper(stage: number) {
  const canvas = document.createElement('canvas');
  const w = canvas.width = 512, h = canvas.height = 1024, bank = 736;
  const ctx = canvas.getContext('2d')!;
  let seed = 9109 * stage;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const grey = (v: number) => `rgb(${v},${v},${v})`;
  function brush(x: number, y: number, rx: number, ry: number, tilt: number, v: number, a: number) {
    ctx.fillStyle = grey(v);
    ctx.globalAlpha = a;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, tilt, 0, 2 * Math.PI);
    ctx.fill();
  }
  const night = stage === 5, stream = stage === 4;
  ctx.fillStyle = grey([0, 215, 187, 214, 170, 142][stage]);
  ctx.fillRect(0, 0, w, bank);
  // Build up washes at different scales, then break the edges with short strokes.
  for (const size of [75, 26, 8, 2]) {
    for (let i = 0; i < 47000 / Math.max(6, size); i++) {
      brush(rand() * w, rand() * bank, size * (rand() + .4), size * (stream ? .09 : .48),
        stream ? 0 : rand() - .5, rand() > .42 ? 255 : 34, .022 * rand() + .008);
    }
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 80; i++) {
      const x = w / 2 + side * (w / 2 - rand() ** 3 * 88), y = rand() * bank;
      const angle = side * (stream ? 0 : .6);
      brush(x, y, 85, 27, angle, 26, .057);
      for (let j = 0; j < 30; j++) {
        const u = rand() ** 2 * 80, v = y - u * Math.sin(angle * side) + (rand() - .5) * 44;
        brush(x - side * u, v, 4 + rand() * 25, 1 + rand() * 3,
          angle + (rand() - .5) * (stage === 3 ? 2 : .3), 20, .13 * rand());
      }
    }
  }
  // Layered ridges above the mist. Let the texture fade out before the bank.
  const sky = ctx.createLinearGradient(0, bank, 0, h);
  sky.addColorStop(0, grey(night ? 80 : 204));
  sky.addColorStop(1, grey(night ? 174 : 246));
  ctx.fillStyle = sky;
  ctx.globalAlpha = 1;
  ctx.fillRect(0, bank, w, h - bank);
  if (night) brush(316, bank + 72, 51, 51, 0, 246, .98);
  for (let layer = 0; layer < 3; layer++) {
    const phase = rand() * 7, foot = bank + 141 + 56 * layer;
    let jitter = 0;
    for (let x = 0; x < w; x++) {
      jitter = .92 * jitter + 6 * (rand() - .5);
      const ridge = foot - 50 - jitter - 34 * Math.sin(x * .029 + phase)
        - 16 * Math.cos(x * .057 - phase) - 8 * Math.sin(x * .139);
      const rock = ctx.createLinearGradient(0, ridge, 0, foot + 30);
      rock.addColorStop(0, grey((night ? 72 : 154) - layer * 19 + rand() * 16));
      rock.addColorStop(1, grey(night ? 168 : 230));
      ctx.fillStyle = rock;
      ctx.globalAlpha = .87;
      ctx.fillRect(x, ridge, 1, foot + 30 - ridge);
      if (rand() < .20) {
        for (let j = 0; j < 8; j++)
          brush(x + rand() * 9, ridge + 2 * j - 12, j * .69 + .5, 1.8, rand() - .5, 32, .1 + .1 * layer);
      }
    }
  }
  const pixels = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const tone = pixels.data[i] + (rand() - .5) * 23;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = tone;
  }
  ctx.putImageData(pixels, 0, 0);
  const atlas = new CanvasTexture(canvas);
  atlas.flipY = atlas.generateMipmaps = false;
  atlas.minFilter = LinearFilter;
  return atlas;
}
