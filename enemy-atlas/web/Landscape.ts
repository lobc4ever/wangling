/** Seeded ink ridges. No textures, fonts or network requests. */
export function landscape(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!,
    w = canvas.width,
    h = canvas.height
  let seed = 1023
  const rnd = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const color = (a: number) => 'rgba(42,75,74,' + a + ')'
  ctx.fillStyle = '#f4f2e9'
  ctx.fillRect(0, 0, w, h)
  const fog = ctx.createLinearGradient(0, 0, 0, h)
  fog.addColorStop(0, '#c9d3c942')
  fog.addColorStop(0.42, '#faf7ef9c')
  fog.addColorStop(0.83, '#bed2c84d')
  fog.addColorStop(1, '#f4f2e9')
  ctx.fillStyle = fog
  ctx.fillRect(0, 0, w, h)
  const ridge = (x: number, y: number, r: number, high: number, depth: number) => {
    const cloud = ctx.createLinearGradient(0, y - high, 0, y)
    cloud.addColorStop(0, color(depth))
    cloud.addColorStop(0.59, color(depth * 0.47))
    cloud.addColorStop(1, color(0))
    ctx.fillStyle = cloud
    let noise = 0
    ctx.beginPath()
    ctx.moveTo(x - r, y)
    const line = []
    for (let i = -r; i < r; i += 1.35) {
      noise = 0.952 * noise + (rnd() - 0.5) * 0.025
      const u = i / r,
        f = (1 - Math.abs(u)) ** 0.82
      const v =
        y -
        high * f * (1 + noise + 0.086 * Math.sin(u * 15) + 0.052 * Math.cos(u * 28) + 0.023 * Math.sin(u * 61))
      line.push([x + i, v])
      ctx.lineTo(x + i, v)
    }
    ctx.lineTo(x + r, y)
    ctx.closePath()
    ctx.fill()
    for (const [px, py] of line)
      if (rnd() < 0.15) {
        const d = (y - py) * rnd() * 0.7
        ctx.fillStyle = color(depth * rnd() * 0.3)
        ctx.beginPath()
        ctx.moveTo(px, py)
        ctx.lineTo(px + 1 + rnd() * 5, py + 6)
        ctx.lineTo(px - d * 0.37, py + d)
        ctx.fill()
      }
  }
  for (let i = 0; i < 26; i++)
    ridge(w * rnd(), h * 0.62, w * (0.08 + 0.18 * rnd()), h * (0.13 + 0.274 * rnd()), 0.082)
  for (const [x, y, r, b, a] of [
    [0.024, 0.69, 0.244, 0.412, 0.23],
    [0.129, 0.723, 0.18, 0.298, 0.17],
    [0.627, 0.729, 0.186, 0.356, 0.176],
    [-0.018, 0.829, 0.194, 0.284, 0.32],
    [0.721, 0.832, 0.202, 0.257, 0.16],
  ]) {
    ridge(w * x, h * y, w * r, h * b, a)
  }
  for (let j = 0; j < 850; j++) {
    ctx.fillStyle = color(rnd() * 0.126)
    ctx.fillRect(w * rnd(), h * (0.68 + 0.26 * rnd()), rnd() * w * 0.065, 0.3 + 1.2 * rnd())
  }
  for (let i = 0; i < 7; i++) {
    const x = w * (0.108 + i * 0.019),
      y = h * (0.171 + rnd() * 0.116),
      s = w * (0.0028 + rnd() * 0.005)
    ctx.fillStyle = color(0.57)
    ctx.beginPath()
    ctx.moveTo(x - s, y - s * 0.52)
    ctx.lineTo(x, y - 0.6)
    ctx.quadraticCurveTo(x + s * 0.46, y - s * 0.62, x + s * 1.19, y - s * 0.45)
    ctx.quadraticCurveTo(x + s * 0.57, y - s * 0.47, x, y + s * 0.21)
    ctx.fill()
  }
  const pixels = ctx.getImageData(0, 0, w, h),
    d = pixels.data
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() + rnd() - 1) * 12
    d[i] += n
    d[i + 1] += n
    d[i + 2] += n
  }
  ctx.putImageData(pixels, 0, 0)
}
