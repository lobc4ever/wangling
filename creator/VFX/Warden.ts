import { Batch, Frame, Quality, V, View, PI, TAU, clamp, hash, pulse, smooth, UNDER } from './Geometry';
import { SHOTS, TRACKS } from './RigData';
import type { Tell, Warnings } from './Warnings';

const { sin, cos, min, max, abs, floor } = Math;
const INK = 0x102436,
    DEEP = 0x112037,
    SLATE = 0x305367,
    JADE = 0x465a60,
    ICE = 0xb5c4c1;
const BRASS = 0x94663c,
    GOLD = 0xc89c54,
    FIRE = 0xecd194,
    WHITE = 0xe8e0c7;
const CHIP = [INK, BRASS, INK, GOLD, WHITE, JADE];
const RIBBON = [
    [0.99, -0.55, DEEP, INK, 1, 0.03],
    [1.017, -0.32, INK, DEEP, 0.93, 0.46],
    [0.964, -0.135, BRASS, GOLD, 0.88, 0.12],
    [0.991, -0.047, WHITE, GOLD, 0.93, 0.85],
    [1.046, -0.036, BRASS, GOLD, 0.89, 0.73],
    [0.858, -0.008, FIRE, WHITE, 0.78, 0.28],
    [0.784, -0.014, INK, SLATE, 0.75, 0.19],
    [1.11, -0.009, INK, BRASS, 0.78, 0.46],
];
const CROWN = [
    [1, INK, 0.063, 0.87],
    [1.028, BRASS, 0.012, 1],
    [0.954, GOLD, 0.021, 1],
    [0.9, BRASS, 0.009, 0.68],
];
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
// No atob, Buffer, network or file-system dependency in the mini game.
function unpack(encoded: string) {
    const count = ((encoded.length / 4) * 3 - (encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0)) / 2;
    const out = new Float32Array(count);
    let n = 0,
        bits = 0,
        word = 0,
        low = 0;
    for (let i = 0; i < encoded.length; i++) {
        const code = alphabet.indexOf(encoded[i]);
        if (code < 0) break;
        word = (word << 6) | code;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            const b = (word >>> bits) & 255;
            if (n & 1) out[n >> 1] = ((((b << 8) | low) << 16) >> 16) / 4096;
            else low = b;
            n++;
        }
    }
    if (n !== count * 2 || count % 15 !== 0) throw Error('Corrupt YJ20 VFX anchors');
    return out;
}
const tracks: Record<string, Float32Array> = Object.create(null);
for (const key of Object.keys(TRACKS)) tracks[key] = unpack(TRACKS[key]);
export type ShotClip = keyof typeof SHOTS;
export interface LaneLayout {
    /** Signed local X of the first (gold) hit. The second uses -offset. */
    offset: number;
    halfWidth: number;
    startZ: number;
    endZ: number;
}
export const PREVIEW_LANES: Readonly<LaneLayout> = { offset: 1.31, halfWidth: 0.21, startZ: -1, endZ: 3.6 };
// MUT-219's perpendicular(+Z) is -X. Lock the facing at telegraph start.
// A reversed captain fires along the opposite side first.
export const COURTYARD_LANES: Readonly<LaneLayout> = { offset: -1.42, halfWidth: 0.32, startZ: 0, endZ: 10.4 };
export const REVERSED_LANES: Readonly<LaneLayout> = { ...COURTYARD_LANES, offset: 1.42 };
const makeLane = (side: 'L' | 'R'): Tell => ({
    pos: { x: 0, z: 0 },
    direction: { x: 0, z: 1 },
    move: 'volley',
    reach: 4.6,
    radius: 0.21,
    side,
    start: 0,
    impact: 0,
});
const curve = (p: number, q: number, r: number, s: number, t: number) =>
    q + 0.5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - s + t * (3 * q - p - 3 * r + s)));

/** One YJ20 in world space. Signature attacks are sampled by action time, never wall time. */
export class Warden {
    readonly ring: Tell = { pos: { x: 0, z: 0 }, radius: 4, start: 0, impact: 0, move: 'sweep' };
    readonly left = makeLane('L');
    readonly right = makeLane('R');
    private readonly x = new V();
    private readonly y = new V();
    private readonly up = new V(0, 1, 0);
    private readonly tmp = Array.from({ length: 192 }, () => new V());
    private readonly tips = Array.from({ length: 57 }, () => new V());
    private readonly grips = Array.from({ length: 57 }, () => new V());
    private track = tracks.Intro;
    private slot = 0;
    private lod = 2;
    private lanes: Readonly<LaneLayout> = PREVIEW_LANES;
    private f = 0;
    eventMask = 0;
    constructor(
        private readonly g: Batch,
        private readonly view: View,
    ) {}
    // Scratch points live for one primitive. Nested helpers restore the caller's mark.
    private v(x = 0, y = 0, z = 0) {
        return this.tmp[this.slot++].set(x, y, z);
    }
    private off(p: V, x: number, y: number, z: number) {
        return this.v(p.x + x, p.y + y, p.z + z);
    }
    private add(p: V, d: V, k: number) {
        return this.v().copy(p).add(d, k);
    }
    private dir(angle: number) {
        return this.v().add(this.x, cos(angle)).add(this.y, sin(angle));
    }
    private pick(full: number, mid: number, low: number) {
        return this.lod === 2 ? full : this.lod === 1 ? mid : low;
    }
    private sockets?: readonly V[];
    sample(out: V, frame: number, channel: number) {
        // Retain LUT interpolation for the virtual blade tip and historical trail.
        if (channel > 0 && this.sockets && frame === this.f) return out.copy(this.sockets[channel - 1]);
        const a = this.track,
            last = a.length / 15 - 1,
            t = clamp(frame, 0, last),
            i = floor(t);
        const b = i * 15 + 3 * channel,
            c = min(last, i + 1) * 15 + 3 * channel;
        const h = max(0, i - 1) * 15 + 3 * channel,
            k = min(last, i + 2) * 15 + 3 * channel;
        return out.set(
            curve(a[h], a[b], a[c], a[k], t - i),
            curve(a[h + 1], a[b + 1], a[c + 1], a[k + 1], t - i),
            curve(a[h + 2], a[b + 2], a[c + 2], a[k + 2], t - i),
        );
    }
    /** Built-in guides are for standalone playback. Pass the authoritative combat tracks
     * instead when the character can be interrupted, displaced or have one lane cancelled. */
    guides(
        clip: string,
        elapsedMs: number,
        ms: number,
        root: Frame,
        queue: Warnings,
        layout: Readonly<LaneLayout> = PREVIEW_LANES,
        disabledSides = 0,
    ) {
        const t0 = ms - elapsedMs;
        if (clip === 'Sweep_P1' || clip === 'Combo_P2') {
            const r = this.ring;
            r.pos.x = root.origin.x;
            r.pos.z = root.origin.z;
            r.start = t0;
            r.impact = t0 + 1200;
            queue.add(r, ms);
        }
        if (clip !== 'TwinLine_P1' && clip !== 'Combo_P2') return;
        for (let side = 1; side >= -1; side -= 2) {
            if (disabledSides & (side > 0 ? 1 : 2)) continue;
            const t = side > 0 ? this.left : this.right;
            t.start = t0 + (clip === 'Combo_P2' ? 1200 : 0);
            t.impact = t.start + (side > 0 ? 1000 : 1450);
            t.pos.x = root.origin.x + root.right.x * side * layout.offset + root.forward.x * layout.startZ;
            t.pos.z = root.origin.z + root.right.z * side * layout.offset + root.forward.z * layout.startZ;
            t.direction!.x = root.forward.x;
            t.direction!.z = root.forward.z;
            t.reach = layout.endZ - layout.startZ;
            t.radius = layout.halfWidth;
            queue.add(t, ms);
        }
    }
    draw(
        clip: string,
        elapsedMs: number,
        root: Frame,
        q: Quality,
        lanes: Readonly<LaneLayout> = PREVIEW_LANES,
        disabledSides = 0,
        sockets?: readonly V[],
    ) {
        this.sockets = sockets;
        this.eventMask = 0;
        if (q === 'off' || elapsedMs < 0 || !Number.isFinite(elapsedMs) || !tracks[clip]) return;
        this.g.frame = root;
        this.lanes = lanes;
        root.localAxis(this.x, this.view.right);
        root.localAxis(this.y, this.view.up);
        this.lod = q === 'high' ? 2 : q === 'medium' ? 1 : 0;
        this.track = tracks[clip];
        const f = (this.f = (elapsedMs * 60) / 1000);
        const shots = SHOTS[clip as ShotClip];
        for (let i = 0; i < shots.length; i++) {
            const e = shots[i];
            if (f < e.start || f >= e.end) continue;
            if (e.type === 'line' && (e.side === 'L' ? 1 : 2) & disabledSides) continue;
            this.eventMask |= 1 << i;
            this.slot = 0;
            const t = f - e.peak,
                origin = this.v(0, 0.036, 0),
                gate = this.sample(this.v(), f, 4),
                tip = this.sample(this.v(), f, 0);
            const ice = clip === 'Combo_P2';
            switch (e.type) {
                case 'sweep': {
                    const a = pulse(f, 6, 40, 60, 74),
                        b = pulse(f, 58, 68, 76, 88),
                        dust = pulse(f, 70, 72, 76, 98);
                    if (!ice) this.brush(6, a * 0.63, 0.47, GOLD);
                    this.crown(
                        this.off(gate, 0, 0.15, -0.65),
                        0.93 + 0.37 * a,
                        a * (ice ? smooth(f, 42, 54) : 0.84),
                    );
                    if (t < 0) {
                        this.star(tip, (0.3 + 0.65 * smooth(f, 0, 68)) * 0.72, a, ice ? ICE : GOLD);
                        this.gather(tip, a, 1);
                    }
                    this.brush(11, b, 1.11, ice ? ICE : GOLD);
                    if (t >= 0) {
                        this.rush(
                            origin,
                            2.15 + 1.1 * (1 - (1 - clamp(t / 18)) ** 2),
                            dust,
                            0.07 * t,
                            ice ? ICE : GOLD,
                        );
                        this.burst(this.v(1.51, 0.18, 1.58), t + 2, 23, 48, 1.88, 1.43, 24, true);
                        const n = this.pick(93, 43, 14),
                            mark = this.slot;
                        for (let j = 0; j < n; j++) {
                            this.slot = mark;
                            const u = j / n,
                                a = -1.85 + u * 3.12 - t * 0.012,
                                r = 2.52 + t * (0.017 + 0.043 * hash(j));
                            this.spark(
                                this.v(
                                    r * sin(a),
                                    0.88 + 1.42 * (1 - u) + 0.39 * hash(j + 13) + 0.043 * t * (hash(j + 24) - 0.41),
                                    r * cos(a),
                                ),
                                0.05 + 0.188 * hash(j + 9),
                                -0.4 + sin(a) * 0.81,
                                j % 4 ? INK : BRASS,
                                dust * (1 - 0.5 * u),
                                0.05 + 0.18 * hash(j),
                            );
                        }
                        this.star(tip, 0.95, dust, FIRE);
                    }
                    break;
                }
                case 'line':
                    this.lane(e.side === 'L' ? 1 : -1, t, (f - e.start) / (e.peak - e.start));
                    break;
                case 'wings': {
                    const a = pulse(f, 1, 18, 42, 60),
                        b = pulse(f, 19, 32, 40, 58),
                        u = smooth(f, 19, 35);
                    this.swirl(0.85 * a, 2.4, 1.29 - 0.5 * a + 0.82 * b);
                    this.crown(this.off(gate, 0, 0.03, -0.74), 1.1 + 0.47 * u, a);
                    this.rush(origin, 0.52 + 2.18 * smooth(f, 21, 47), b, 0.06 * f, ICE);
                    for (let s = -1; s <= 1; s += 2) {
                        this.wing(s, u, b);
                        this.burst(this.v(1.13 * s, 1.28, -0.89), t + 7, 35, 63, 2.43, 2.14, 9 + s, true);
                        this.star(this.sample(this.v(), f, s > 0 ? 2 : 3), 0.35 + 0.35 * b, a, GOLD);
                        const v = (f - 33 - 2 * s) / 25;
                        if (v > 0 && v < 1)
                            this.goose(
                                this.v(
                                    s * (0.55 + 3.16 * v),
                                    2.02 + 1.86 * v + 0.22 * sin(PI * v),
                                    -1.6 - 0.42 * sin(PI * v),
                                ),
                                s,
                                9 * v,
                                0.42 + 0.17 * sin(PI * v),
                                pulse(v, 0, 0.29, 0.74, 1),
                            );
                    }
                    this.brush(7, b * 0.65, 0.75, ICE);
                    break;
                }
                case 'vortex': {
                    const a = pulse(f, 9, 24, 44, 63);
                    this.swirl(a, 2.72, 1.69);
                    this.brush(7, a * 0.78, 0.68, GOLD);
                    this.rush(this.v(0.36, 0.018, 0.27), 0.84 + 1.02 * a, a * 0.83, 0.066 * f, ICE);
                    this.burst(origin, f - 17, 44, 82, 2.51, 2.34, 13, true);
                    break;
                }
                case 'arrival': {
                    const a = pulse(f, 8, 22, 32, 60);
                    this.rush(origin, 0.44 + 2.01 * smooth(f, 18, 42), a, 0, GOLD);
                    this.burst(origin, t, 35, 82, 2.42, 1.47, 6, true);
                    this.crown(this.off(gate, 0, 0.14, -0.38), 1.15, pulse(f, 25, 47, 63, 83));
                    this.star(this.sample(this.v(), f, 2), 0.49, pulse(f, 42, 56, 62, 83), GOLD);
                    break;
                }
                case 'chips': {
                    const v = this.off(gate, -0.14, -0.26, 0.51);
                    this.burst(v, f, 22, 37, 1.21, 0.66, 9, false);
                    this.star(v, 0.61, pulse(f, 0, 5, 6, 14), 0xc8471a);
                    break;
                }
                case 'disperse':
                    this.crown(this.off(gate, 0, 0.07, -0.32), 1.22 + 0.013 * f, pulse(f, 1, 8, 9, 31));
                    this.burst(this.v(0, 2.31, -0.42), f - 9, 58, 98, 2.5, 1.15, 15, true);
                    this.burst(this.v(0, 0.04, 1.34), t, 32, 53, 1.47, 0.85, 19, false);
                    this.rush(
                        this.v(0, 0.02, 1.32),
                        0.6 + 1.31 * smooth(t, 0, 22),
                        pulse(f, 72, 74, 78, 101),
                        0.03 * t,
                        GOLD,
                    );
                    break;
            }
        }
    }
    private spark(p: V, size: number, angle: number, color: number, a: number, thin = 0.17) {
        if (a <= 0.003) return;
        const m = this.slot,
            d = this.dir(angle),
            k = this.dir(angle + PI / 2);
        const p0 = this.add(p, d, -size),
            p1 = this.add(p, d, size * 0.72);
        this.g.tri(p0, p1, this.add(p, k, size * thin), color, a * 0.24, a, a);
        this.g.tri(p0, this.add(p, k, -size * thin), p1, color, a * 0.24, a, a);
        this.slot = m;
    }
    private star(p: V, size: number, a: number, col: number) {
        if (a < 0.002) return;
        const m = this.slot,
            n = this.pick(14, 9, 6);
        for (let k = 0; k < 2; k++) {
            const r = size * (k ? 0.47 : 0.93);
            let prev = this.add(p, this.x, r);
            for (let i = 1; i <= n; i++) {
                const v = this.add(p, this.dir((TAU * i) / n), r);
                this.g.tri(p, prev, v, col, a * (k ? 0.76 : 0.44), 0, 0);
                prev = v;
            }
        }
        this.slot = m;
        this.spark(p, size * 1.24, 0.08, WHITE, a, 0.028);
        this.spark(p, size * 0.88, 1.64, WHITE, a, 0.054);
        this.spark(p, size * 0.19, 0.82, WHITE, a, 0.71);
    }
    private gather(p: V, a: number, sign: number) {
        if (!this.lod || a <= 0.003) return;
        const m = this.slot,
            n = this.pick(24, 12, 0);
        for (let i = 0; i < n; i++) {
            const u = (this.f * 0.041 + hash(i)) % 1,
                phi = u * 3 + i * 2.39;
            this.spark(
                this.off(p, (1 - u) * cos(phi), (1 - u) * sin(phi), 0.23 * cos(i)),
                0.117,
                phi,
                i % 3 ? INK : sign > 0 ? GOLD : ICE,
                sin(u * PI) * a,
            );
            this.slot = m;
        }
    }
    private pinion(
        p: V,
        q: V,
        normal: V,
        r: number,
        lift: number,
        c: number,
        d: number,
        a: number,
        detail = false,
    ) {
        const m = this.slot,
            n = detail ? this.pick(13, 9, 6) : this.pick(5, 4, 3);
        const layers = detail ? this.pick(4, 3, 2) : this.pick(3, 2, 2);
        for (let layer = 0; layer < layers; layer++)
            for (let i = 0; i <= n; i++) {
                this.slot = m;
                const t = i / n,
                    v = this.v()
                        .mix(p, q, t)
                        .add(normal, lift * sin(PI * t) * (1.08 - t * 0.5));
                const w = r * max(0, sin(PI * t ** 0.82)) ** 0.77;
                if (!layer)
                    this.g.pair(
                        i,
                        this.add(v, normal, -w * (i === 9 || i === 6 ? 0.6 : 1)),
                        v,
                        c,
                        a * (0.92 - 0.36 * t),
                        d,
                        a,
                    );
                else if (layer === 1)
                    this.g.pair(i, v, this.add(v, normal, w * (i === 8 ? 0.35 : 0.68)), d, a, c, a * 0.63);
                else if (layer === 2)
                    this.g.pair(i, v, this.add(v, normal, w * 0.12), detail ? GOLD : WHITE, a * 0.94);
                else
                    this.g.pair(
                        i,
                        this.add(v, normal, w * 0.65),
                        this.add(v, normal, w * 0.75),
                        t < 0.42 ? BRASS : FIRE,
                        a,
                    );
            }
        this.slot = m;
    }
    private wing(s: number, open: number, fade: number) {
        if (fade < 0.003) return;
        const spread = 0.14 + 0.86 * open,
            tip = sin(this.f * 0.103 + s * 0.07),
            m = this.slot;
        for (let row = 0; row < (this.lod ? 2 : 1); row++) {
            const n = row ? this.pick(7, 5, 0) : this.pick(10, 9, 7);
            for (let j = n - 1; j >= 0; j--) {
                this.slot = m;
                const v = j / (n - 1),
                    t = clamp(1.47 * open - 0.43 * v);
                if (t <= 0) continue;
                const base = this.v(s * (0.47 + 0.4 * (1 - v)) * (0.7 + 0.3 * spread), 2.58 - 0.72 * v, -0.47);
                const width = ((row ? 1.87 : 2.86) - 0.77 * v * v + 0.17 * hash(j)) * spread;
                const height = (1.68 - 3.1 * v + 0.38 * sin(v * PI) + 0.17 * tip) * (row ? 0.82 : 1);
                const q = this.v(
                    s * (0.47 + width),
                    2.56 + height * t - 0.51 * (1 - t),
                    -0.91 - 0.35 * v - 0.15 * cos(j * 0.73 + this.f * 0.23),
                );
                const axis = this.v(-0.36 * s * (1 - v), 1, 0.08 * s),
                    p = this.v().mix(base, q, 1 - t);
                const opacity = fade * t * (row ? 0.87 : 0.78);
                this.pinion(
                    p,
                    q,
                    axis,
                    (row ? 0.18 : 0.255) * t,
                    -(0.43 + 0.12 * (1 - v)) * t,
                    row ? SLATE : INK,
                    row ? (j % 3 === 0 ? WHITE : ICE) : j % 2 ? JADE : SLATE,
                    opacity,
                    true,
                );
                if (!row) {
                    const count = this.pick(12, 7, 4);
                    for (let i = 0; i <= count; i++) {
                        const u = i / count,
                            b = this.off(
                                q,
                                s * (0.42 + 0.18 * hash(j)) * u,
                                (0.42 - v * 0.72) * u + 0.27 * u * u,
                                -0.08 * u,
                            );
                        this.g.pair(
                            i,
                            b,
                            this.add(b, axis, 0.026 * (1 - u)),
                            u > 0.43 ? BRASS : INK,
                            opacity * (1 - u),
                        );
                    }
                    this.spark(
                        this.off(q, 0.1 * s, 0.035, 0),
                        0.052 + hash(j) * 0.09,
                        s * (0.8 - v),
                        j % 3 ? BRASS : DEEP,
                        opacity,
                    );
                }
            }
        }
        this.slot = m;
    }
    private goose(p: V, s: number, phase: number, size: number, a: number) {
        const m = this.slot,
            flap = sin(phase),
            beak = this.off(p, 0.63 * s * size, 0.22 * size, 0);
        for (let k = -1; k <= 1; k += 2) {
            const elbow = this.off(p, -0.13 * size * s, (0.36 + 0.31 * flap) * size, k * 0.35 * size);
            this.pinion(p, elbow, this.up, 0.173 * size, -0.012 * size, INK, WHITE, a);
            const n = this.pick(5, 4, 2);
            for (let j = 0; j < n; j++) {
                const w = j / (n - 1),
                    r = this.v().mix(p, elbow, 0.9 - w * 0.7);
                const q = this.off(
                    p,
                    s * size * (-0.77 - 0.22 * w),
                    size * (flap * 0.71 + 0.51 - 0.12 * w),
                    size * k * (0.84 - 0.38 * w),
                );
                this.pinion(r, q, this.up, size * (0.066 + 0.026 * w), 0.09 * size, INK, ICE, a);
            }
        }
        this.pinion(
            this.off(p, -0.67 * s * size, -0.086 * size, 0),
            this.off(p, 0.22 * s * size, 0.03 * size, 0),
            this.up,
            0.145 * size,
            -0.012 * size,
            INK,
            WHITE,
            a,
        );
        this.pinion(p, beak, this.up, size * 0.075, -0.051 * size, FIRE, WHITE, a);
        this.g.tri(
            this.off(beak, 0, 0.025, 0),
            this.off(beak, 0, -0.025, 0),
            this.off(beak, 0.2 * size * s, -0.02, 0),
            BRASS,
            a,
        );
        this.slot = m;
    }
    private crown(p: V, r: number, a: number) {
        if (a <= 0.01) return;
        const m = this.slot,
            n = this.pick(40, 24, 14);
        for (let j = 0; j < this.pick(4, 3, 2); j++) {
            const row = CROWN[j],
                k = row[0],
                c = row[1],
                w = row[2],
                u = row[3];
            for (let s = -1; s <= 1; s += 2)
                for (let i = 0; i <= n; i++) {
                    this.slot = m;
                    const t = i / n,
                        phi = s * (0.12 + 2.96 * t) + 0.11 * sin(this.f * 0.046);
                    const axis = this.v(sin(phi), cos(phi), 0),
                        v = this.add(p, axis, r * k);
                    this.g.pair(i, v, this.add(v, axis, -w * (1 - 0.2 * hash(i))), c, a * u * sin(t * PI) ** 0.54);
                }
        }
        const count = this.pick(36, 24, 12);
        for (let i = 0; i < count; i++) {
            this.slot = m;
            const t = (TAU * i) / count + 0.018 * this.f,
                k = i % 3 === 0,
                u = this.v(cos(t), sin(t)),
                v = this.v(-sin(t), cos(t)),
                b = this.add(p, u, r * 1.05);
            this.g.tri(
                this.add(b, v, 0.026),
                this.add(b, v, -0.026),
                this.add(b, u, k ? 0.175 : 0.06),
                k ? INK : BRASS,
                a * 0.93,
            );
            if (k) this.g.tri(this.add(b, v, 0.012), this.add(b, v, -0.012), this.add(b, u, 0.115), GOLD, a);
        }
        this.slot = m;
    }
    private rush(p: V, r: number, alpha: number, offset: number, heat: number) {
        if (alpha < 0.005) return;
        const m = this.slot,
            n = this.pick(12, 8, 5);
        for (let j = 0; j < 12; j++) {
            const phi = (j * TAU) / 12 + offset,
                len = 0.32 + 0.34 * hash(j);
            for (let q = 0; q < (this.lod ? 3 : 2); q++)
                for (let i = 0; i <= n; i++) {
                    this.slot = m;
                    const t = i / n,
                        a = phi + len * t,
                        u = this.v(sin(a), 0, cos(a));
                    const v = this.add(p, u, r * (0.96 + 0.018 * q + 0.018 * hash(j) + 0.012 * t));
                    const w = (0.05 + 0.05 * hash(i + 8 * j)) * sin(PI * t) ** 0.54;
                    this.g.pair(
                        i,
                        v,
                        this.add(v, u, (q === 0 ? -1.35 : q === 1 ? 0.37 : 0.066) * w * r),
                        !q ? INK : q === 1 ? heat : WHITE,
                        alpha * (q ? 1 : 0.76),
                        !q ? SLATE : q === 1 ? FIRE : WHITE,
                        q ? alpha : alpha * 0.01,
                        UNDER,
                    );
                }
        }
        for (let i = 0; i < this.pick(38, 19, 8); i++) {
            this.slot = m;
            const a = i * 2.39 + offset,
                v = this.v(sin(a), 0, cos(a)),
                u = this.v(cos(a), 0, -sin(a)),
                b = this.add(p, v, r * (0.84 + 0.16 * hash(i + 99)));
            this.g.tri(
                this.add(b, u, 0.016),
                this.add(b, u, -0.016),
                this.add(b, v, (0.06 + 0.21 * hash(i)) * r),
                i % 4 ? INK : BRASS,
                alpha,
                alpha,
                0,
                UNDER,
            );
        }
        this.slot = m;
    }
    private burst(
        p: V,
        time: number,
        duration: number,
        n: number,
        radius: number,
        height: number,
        seed: number,
        plume: boolean,
    ) {
        const m = this.slot;
        for (let i = 0; i < n * this.pick(1, 0.57, 0.21); i++) {
            this.slot = m;
            const j = seed * 117 + i,
                t = (time - hash(j + 17) * 6) / (duration * (0.55 + 0.45 * hash(j + 1)));
            if (t < 0 || t >= 1) continue;
            const phi = j * 2.4 + t * 0.61,
                u = 1 - (1 - t) ** 2,
                k = radius * u * (0.25 + 0.75 * hash(j + 2)),
                y = height * (0.18 + 0.82 * hash(j + 3));
            const q = this.off(p, k * cos(phi), max(0.01, (3.4 * t - 3.03 * t * t) * y), k * sin(phi));
            const a = 1 - smooth(t, 0.52, 1),
                tilt = phi + t * 4 * hash(j),
                size = 0.032 + 0.129 * hash(j + 5);
            if (plume && this.lod && i % 4 === 0)
                this.pinion(
                    q,
                    this.add(q, this.dir(tilt), size * 2.55),
                    this.dir(tilt + 1.57),
                    size * 0.39,
                    -0.066,
                    INK,
                    i % 3 ? GOLD : ICE,
                    a,
                );
            else this.spark(q, size, tilt, CHIP[i % 6], a, 0.11 + 0.35 * hash(j + 6));
        }
        this.slot = m;
    }
    private brush(length: number, a: number, power: number, heat: number) {
        if (a < 0.003) return;
        const n = this.pick(56, 32, 16),
            m = this.slot;
        for (let i = 0; i <= n; i++) {
            const f = this.f - length * (1 - i / n);
            this.sample(this.tips[i], f, 0);
            this.sample(this.grips[i], f, 1);
        }
        for (let j = 0; j < this.pick(8, 6, 4); j++) {
            const row = RIBBON[j],
                c = j === 2 && heat === ICE ? JADE : row[2],
                d = j === 2 || j === 3 ? heat : row[3];
            for (let i = 0; i <= n; i++) {
                this.slot = m;
                const p = this.grips[i],
                    q = this.tips[i],
                    u = (i / n) ** 0.61;
                const w = row[1] * power * (0.86 + 0.25 * hash(i + 92)) * u,
                    k = 1 + (row[0] - 1) * u + 0.005 * hash(i + 13);
                this.g.pair(
                    i,
                    this.v().mix(p, q, k),
                    this.v().mix(p, q, k + w),
                    c,
                    a * row[4] * u,
                    d,
                    a * row[5] * u,
                );
            }
        }
        for (let i = 1; i < 0.83 * n; i++) {
            this.slot = m;
            const t = i / n,
                u = hash(i + 13),
                v = this.v().mix(this.grips[i], this.tips[i], 1.04 + u * 0.14);
            v.y += 0.36 * (1 - t) * hash(i + 92);
            this.spark(v, 0.097 * u + 0.012, 2 * t, i % 5 ? INK : BRASS, a * t, 0.1 + 0.29 * hash(i + 92));
        }
        this.slot = m;
    }
    private swirl(a: number, h: number, r: number) {
        const m = this.slot,
            n = this.pick(32, 21, 10);
        for (let j = 0; j < (this.lod ? 6 : 3); j++)
            for (let i = 0; i <= n; i++) {
                this.slot = m;
                const t = i / n,
                    phi = 0.093 * this.f + j * 2.4 + 2.88 * t,
                    s = r * (1.15 - 0.32 * t + 0.06 * sin(phi + j));
                const p = this.v(s * sin(phi), h * (0.07 + 0.13 * j + 0.22 * t + 0.07 * sin(phi)), s * cos(phi));
                this.g.pair(
                    i,
                    p,
                    this.off(p, 0, (0.038 + 0.08 * hash(i + 20 * j)) * sin(t * PI), 0),
                    j % 2 ? BRASS : INK,
                    0.65 * a,
                    j % 2 ? GOLD : JADE,
                    0.05 * a,
                );
            }
        this.slot = m;
    }
    private lane(s: number, t: number, age: number) {
        const { startZ: l, endZ: r, halfWidth, offset } = this.lanes;
        const x = s * offset,
            heat = s > 0 ? GOLD : ICE,
            body = s > 0 ? 0x9e3223 : JADE;
        const a = 1 - smooth(t, 0, 25),
            rise = smooth(t, -23, -5) * (1 - smooth(t, 0, 5));
        const crest = this.v(x, 0.044, l + 0.548 * (r - l)),
            m = this.slot;
        // These are dry-brush ornaments, not damage indicators. They share the
        // same far depth as gameplay guides even when a crest sits on a boot.
        const seg = this.pick(36, 21, 12);
        for (let j = 0; j < (this.lod ? 4 : 2); j++) {
            const w = halfWidth * (j === 0 ? 0.91 : j === 1 ? 0.49 : j === 2 ? 0.2 : 0.067);
            const c = !j ? INK : j === 1 ? body : j === 2 ? heat : WHITE;
            for (let i = 0; i <= seg; i++) {
                this.slot = m;
                const u = i / seg,
                    fuzz = w * (0.66 + hash(i + s * 71) * 0.4) * max(0, sin(u * PI)) ** 0.46;
                const z = l + (r - l) * u,
                    v = a * (!j ? .29 : j === 1 ? .56 : .51) * (.61 + .39 * clamp(age))
                        * (s > 0 ? 1 : .27 + .73*smooth(sin(u*44),-.5,.65));
                this.g.pair(i, this.v(x - fuzz, 0, z), this.v(x + fuzz, 0, z), c, v, c, v, UNDER);
            }
        }
        for (let d = -1; d <= 1; d += 2) {
            for (let i = 0; i < this.pick(22, 12, 5); i++) {
                this.slot = m;
                const z = l + 0.26 + (r - l - 0.58) * hash(17 * i + d);
                const q = this.v(x + d * halfWidth * (0.31 + 0.57 * hash(9 * i + d)), 0, z);
                this.g.tri(
                    q,
                    this.off(q, 0.028 * d, 0, 0.03),
                    this.off(q, 0.037 * d, 0, 0.06 + 0.26 * hash(i)),
                    i % 2 ? INK : body,
                    a * 0.83,
                    a * 0.57,
                    0,
                    UNDER,
                );
            }
            // The silver lane uses alternating dabs instead of a second chevron pattern.
            if (s < 0) continue;
            for (let i = 0; i < 3; i++) {
                this.slot = m;
                const z = l + 0.27 + (r - l - 0.38) * ((i + clamp(age)) / 3);
                this.g.tri(
                    this.v(x + d * halfWidth * 0.79, 0, z - 0.49),
                    this.v(x, 0, z),
                    this.v(x, 0, z - 0.14),
                    WHITE,
                    a * 0.03,
                    a,
                    a,
                    UNDER,
                );
            }
        }
        this.slot = m;
        if (t < 5 && rise > 0) {
            const p = this.sample(this.v(), this.f, s > 0 ? 2 : 1);
            this.star(p, 0.42 * rise, rise, heat);
            this.crown(p, 0.415 - 0.12 * rise, rise * 0.74);
            this.gather(p, rise, s);
            if (t >= -7) {
                const q = 1 - clamp(-t / 7),
                    end = this.v().mix(p, crest, q),
                    count = this.pick(17, 12, 6);
                for (let i = 0; i <= count; i++) {
                    const u = i / count,
                        w = (0.17 + 0.08 * hash(i)) * sin(PI * u) ** 0.5;
                    const b = this.v()
                        .mix(p, end, u)
                        .shift(0.12 * s * sin(PI * u), 0.55 * sin(PI * u), 0);
                    this.g.pair(i, this.off(b, w, 0, 0), this.off(b, -w, 0, 0), INK, rise * 0.84, heat, rise);
                }
            }
        }
        if (t < 0) return;
        this.slot = m;
        const life = 1 - smooth(t, 4, 22);
        this.rush(crest, 0.54 + 1.23 * smooth(t, -2, 18), life, 0.17 * s, heat);
        const count = this.pick(16, 11, 7);
        for (let i = 0; i < count; i++) {
            this.slot = m;
            const u = i / (count - 1),
                j = s * 71 + i,
                q = t - 2.8 * u,
                alpha = life * clamp(1 + q * 0.5);
            const center = this.v(x + halfWidth * (hash(j) - 0.5), 0.03, l + (r - l) * u);
            const h =
                (0.57 + 1.71 * hash(j + 1)) *
                (0.57 + 0.43 * clamp(q / 4)) *
                (0.85 + 0.22 * sin(u * 3.1)) *
                (1 - smooth(t, 7, 21));
            if (h <= 0.002 || alpha < 0.002) continue;
            const tip = this.off(center, s * h * (0.13 + 0.48 * hash(j + 5)), h, -0.35 + u * 0.72);
            this.pinion(
                center,
                tip,
                this.v(s * 0.84, -0.13, -0.31),
                0.14 + 0.09 * hash(j - 8),
                -0.2,
                INK,
                i % 3 ? body : heat,
                alpha * 0.95,
                i % 4 === 0,
            );
            const v = this.off(tip, 0.09 * s, 0.08, 0);
            this.g.tri(
                this.off(center, -0.048, 0, 0),
                v,
                this.off(center, 0.048, 0, 0),
                WHITE,
                alpha * 0.92,
                alpha * 0.32,
                alpha * 0.92,
            );
            for (let n = 0; n < this.pick(4, 2, 1); n++) {
                const d = hash(47 * i + 3 * n);
                const b = this.off(
                    center,
                    (d - 0.33) * (0.34 + t * 0.05) * s,
                    (0.18 + hash(j * n + 9) * 1.3) * (0.17 + t * 0.09),
                    hash(j * n + 99) * 0.36,
                );
                this.spark(b, 0.047 + 0.17 * d, 1.61 - s * d, i % 3 ? INK : heat, life, 0.17);
            }
        }
        this.slot = m;
        this.star(this.off(crest, 0, 0.17, 0.12), 0.86, life, heat);
        this.burst(crest, t, 27, 34, 1.2, 1.76, 35 + s, true);
    }
}
