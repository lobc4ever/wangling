import {
    Batch,
    View,
    V,
    clamp,
    smooth,
    hash,
    PI,
    BRUSH,
    BEAD,
    MIST,
    INK,
    PAPER,
    identity,
    Quality,
    Frame,
} from './Geometry';
import { HeroPose, Water, edgeAt } from './Water';
const { sin, cos, min, max, floor } = Math;
// SJ08 v0.17.0 start, contact, follow-through, tail exit (ms).
export const BEATS = [
    [104, 180, 255, 335],
    [348, 420, 515, 595],
    [630, 720, 822, 957],
] as const;
const tip = edgeAt(new V(), 1);
const along = new V().copy(tip).unit();

class Row {
    readonly p = new V();
    readonly w = new V();
    readonly h = new V();
    scale = 0;
    opacity = 0;
}
export interface Crescent {
    root: Frame;
    elapsedMs: number;
    radius: number;
    degrees?: number;
    holdMs?: number;
    reverse?: boolean;
    /** Older ActorStage callers stop supplying this data at 266 ms. */
    durationMs?: number;
}
/** Rows follow the animated Wash bones, including the baked 184/184/258 ms exposure.
 * The analytic arc is also usable for an unrigged skill such as the swipe crescent. */
export class Slash {
    private readonly rows = Array.from({ length: 81 }, () => new Row());
    private readonly p = new V();
    private readonly v = new V();
    private readonly a = new V();
    private readonly b = new V();
    private readonly dir = new V();
    private readonly h = new V();
    private readonly w = new V();
    beat = 0;
    constructor(
        private readonly g: Batch,
        private readonly water: Water,
        private readonly view: View,
    ) {}
    hero(pose: HeroPose, clip: string, elapsedMs: number, q: Quality) {
        this.beat = 0;
        if (!(clip === 'Three_Beats' || clip === 'Run_Attack' || clip === 'Run_Long_Attack')) return;
        let j = 0;
        while (j < 3 && (elapsedMs < BEATS[j][0] || elapsedMs >= BEATS[j][3])) j++;
        if (j === 3 || !Number.isFinite(elapsedMs)) return;
        this.beat = j + 1;
        const times = BEATS[j],
            t = elapsedMs - times[1],
            n = pose.washCount;
        if (n < 2 || q === 'off' || pose.wash[n >> 1].right.length() < 0.012) {
            const ease = smooth(elapsedMs, times[0], times[2]),
                fade = 1 - smooth(elapsedMs, times[2], times[3]);
            this.arc(pose.root, j === 2 ? 2.1 : 1.7, j === 1 ? -1 : 1, 155*PI/180, ease, 1, j + 1, q, fade);
            return;
        }
        for (let i = 0; i < n; i++) {
            const frame = pose.wash[i],
                row = this.rows[i],
                u = i / (n - 1);
            const pressure =
                max(0.001, sin(PI * u)) ** 0.43 *
                (1.3 - 0.69 * u) *
                (1 + 0.125 * sin(12 * u + 0.4) + 0.056 * sin(29 * u - 1.1));
            frame.point(row.p, tip.x, tip.y, tip.z);
            frame.axis(row.w, along.x, along.y, along.z);
            row.scale = row.w.length();
            row.p.add(row.w, (0.052 * sin(11 * u) - 0.039) * pressure);
            row.w.times((j === 2 ? 0.76 : 0.6) * pressure);
            frame.axis(row.h, 0.069, 0.29, -0.012).times(pressure);
            row.opacity = min(1, 5.6 * pressure) * (1 - 0.25 * u * u) * smooth(row.scale, 0.008, 0.16);
        }
        this.ribbon(n, q, j + 1);
        this.beads(n, elapsedMs * 0.001, q);
        if (t >= 0 && t < (j === 2 ? 180 : 140)) this.flecks(this.rows[0].p, t / (j === 2 ? 180 : 140), q, j + 1);
    }
    crescent(c: Crescent, q: Quality) {
        if (!(c.elapsedMs >= 0) || !(c.radius > 0) || !Number.isFinite(c.radius)) return;
        const age = clamp((c.elapsedMs - (c.holdMs ?? 0)) / (c.durationMs ?? 230));
        if (age >= 1) return;
        const back = !!c.reverse;
        const head = .055 + .945 * smooth(age, 0, back ? .44 : .37);
        const travel = back ? 1 - smooth(age, .12, .97) : smooth(age, .10, .72);
        const r = c.radius * (.29 + .71 * travel);
        const fade = 1 - smooth(age, back ? .69 : .74, 1);
        this.arc(
            c.root,
            r,
            back ? -1 : 1,
            (clamp(c.degrees ?? 140, 1, 360) * PI) / 180,
            head,
            1 - .36 * smooth(age, .75, 1),
            0,
            q,
            fade, age,
        );
    }
    private arc(
        root: Frame,
        r: number,
        sign: number,
        sweep: number,
        head: number,
        span: number,
        seed: number,
        q: Quality,
        alpha = 1,
        age = 0,
    ) {
        const n = q === 'high' ? 69 : q === 'medium' ? 45 : 29;
        for (let i = 0; i < n; i++) {
            const row = this.rows[i],
                u = i / (n - 1),
                phi = sign * ((1 - u * span) * head - 0.5) * sweep;
            const x = sin(phi),
                z = cos(phi),
                lift = seed === 0 ? .44 + .24 * sin(phi) + .14 * sin(age * PI) : .62 + (seed === 2 ? -.36 : .36) * sin(phi);
            const pressure =
                sin(PI * u) ** 0.51 * (1.25 - 0.64 * u) * (1 + 0.1 * cos(17 * u) + 0.058 * sin(35 * u + seed));
            const width = pressure * (seed === 0 ? 0.49 : 0.37) * span * head * (q === 'off' ? .63 : 1);
            // The sharp lip, not the middle of the trailing wash, reaches the cast radius.
            const radius = r - width * .66;
            root.point(row.p, x * radius, lift, z * radius);
            root.axis(row.w, x * width, -0.09 * pressure, z * width);
            root.axis(row.h, 0.035 * pressure, 0.18 * pressure, 0);
            row.opacity = alpha * min(1, pressure * 6) * span;
            row.scale = 1;
        }
        this.ribbon(n, q, seed);
        if (q === 'off') return;
        const count = q === 'high' ? 55 : q === 'medium' ? 28 : 9;
        for (let i = 0; i < count; i++) {
            const u = hash(i * 5 + seed),
                row = this.rows[floor((n - 1) * u)];
            this.p
                .copy(row.p)
                .add(row.w, .46 + hash(i + 8) * (.33 + 1.8 * age))
                .add(row.h, (hash(i + 5) * 2 - 1) * (1 + 5 * age));
            const size = 0.018 + 0.085 * hash(i + 2) ** 3;
            this.g.sprite(
                this.p,
                this.view.right,
                this.view.up,
                size,
                size * 0.32,
                i * 2.4,
                i % 7 ? INK : PAPER,
                row.opacity * (0.5 + 0.42 * hash(i)),
                BEAD,
            );
            if (!seed && i % 3 === 0 && q !== 'low') {
                this.p.copy(row.p).add(row.w, -sign * (1 + age * 2.8));
                this.g.sprite(this.p, this.view.right, this.view.up, .51, .33, i, INK, row.opacity * .63, MIST, age, i);
            }
        }
    }
    private ribbon(n: number, q: Quality, seed: number) {
        this.g.frame = identity;
        for (let ridge = 0; ridge < (q === 'low' || q === 'off' ? 1 : 2); ridge++)
            for (let i = 0; i < n; i++) {
                const row = this.rows[i],
                    axis = ridge ? row.h : row.w,
                    u = i / (n - 1);
                const a = this.a.copy(row.p).add(axis, -1),
                    b = this.b.copy(row.p).add(axis, 1);
                this.g.pair(
                    i,
                    a,
                    b,
                    INK,
                    row.opacity * (q === 'off' ? .12 : ridge ? 0.77 : 1),
                    INK,
                    row.opacity * (q === 'off' ? .86 : ridge ? 0.77 : 1),
                    q === 'off' ? 0 : BRUSH,
                    u,
                    seed + ridge * 0.33,
                );
            }
        // A widening unbroken paper edge survives subpixel loss at combat zoom.
        for (let i = 0; i < n; i++) {
            const row = this.rows[i], u = i/(n-1);
            const w = .29 + .12 * sin(8*u) + .055 * sin(33*u);
            this.a.copy(row.p).add(row.w,.66 - w).add(row.h,-.12);
            this.b.copy(row.p).add(row.w,.66).add(row.h,seed === 0 ? 0 : .11);
            this.g.pair(i,this.a,this.b,seed === 3 ? 0xb95331 : 0xd2be92,row.opacity,PAPER,row.opacity);
        }
        const tracks = q === 'high' ? 6 : q === 'medium' ? 3 : q === 'low' ? 1 : 0;
        for (let j = 0; j < tracks; j++) {
            const weight = j === 0 ? .064 : 0.017 + 0.048 * hash(j + 17),
                side = (j % 2 ? -1 : 1) * (0.55 + 0.57 * hash(j + 14));
            for (let i = 0; i < n; i++) {
                const u = i / (n - 1),
                    row = this.rows[i],
                    t = side + 0.07 * sin(21 * u + j) + 0.067 * hash(i + 7 * j);
                this.a
                    .copy(row.p)
                    .add(row.w, t)
                    .add(row.h, 0.14 * cos(16 * u + j));
                this.b.copy(this.a).add(row.w, weight);
                this.g.pair(
                    i,
                    this.a,
                    this.b,
                    j === 0 ? PAPER : seed === 3 && j === 1 ? 0xe4ac59 : j === 5 ? PAPER : INK,
                    row.opacity * (0.33 + 0.56 * hash(j + 3 * i)),
                );
            }
        }
    }
    private beads(n: number, time: number, q: Quality) {
        const count = q === 'high' ? 162 : q === 'medium' ? 98 : 30,
            phase = 2 * PI * time;
        for (let i = 0; i < count; i++) {
            const u = (i + 0.5) / count,
                k = u * (n - 1),
                j = floor(k),
                a = this.rows[j],
                b = this.rows[j + 1];
            const fade = smooth(a.scale, 0.06, 0.8) * sin(PI * u) ** 0.4;
            this.w.mix(a.w, b.w, k - j);
            this.h.mix(a.h, b.h, k - j);
            this.dir.copy(b.p).add(a.p, -1).unit();
            for (let l = 0; l < 4; l++) {
                const side = l % 2 ? 1 : -1,
                    drop = l >= 2;
                const wave = 0.5 + 0.5 * cos(27 * u + side * phase + 1.3 * sin(17 * u + side));
                const pool = 0.5 + 0.5 * sin(12 * u - 3 * phase + side * 3.7 + 0.81 * sin(29 * u)),
                    seed = 17.7 * i + 2.85 * l;
                const w = 0.65 + 0.14 * wave + 0.085 * sin(57 * u + phase);
                this.p
                    .mix(a.p, b.p, k - j)
                    .add(this.w, side * (w + (drop ? 0.09 + 0.34 * cos(seed) ** 4 : 0)))
                    .add(this.h, 0.29 * cos(17 * u + phase) + side * (drop ? 1.49 * sin(seed) : 0.37 * pool));
                const size = drop ? 0.005 + 0.022 * cos(1.72 * seed) ** 6 : 0.024 + 0.063 * wave * pool;
                const density = drop ? 0.59 * sin(seed) ** 2 : (0.042 + 0.26 * pool ** 2) * (0.51 + 0.49 * wave);
                this.water.put(
                    this.p,
                    this.dir,
                    size * fade,
                    density * fade,
                    drop ? 0.89 : 0.27 + 0.56 * pool,
                    drop ? 0.14 : 0.5,
                    u,
                    drop ? 0.7 : 1.52,
                );
            }
        }
    }
    private flecks(p: V, t: number, q: Quality, j: number) {
        const n = q === 'high' ? 35 : q === 'medium' ? 20 : 7;
        for (let i = 0; i < n; i++) {
            const phi = i * 2.399963 + j,
                factor = (0.19 + hash(i + j) * 0.81) * (1 - (1 - t) ** 2);
            this.v
                .copy(p)
                .shift(
                    cos(phi) * factor,
                    0.51 * t - 0.77 * t * t + 0.23 * factor * sin(3 * phi),
                    sin(phi) * factor,
                );
            const r = (j === 3 ? .055 : .02) + .105 * hash(i + 5) ** 3;
            this.g.sprite(
                this.v,
                this.view.right,
                this.view.up,
                j === 3 ? r * 2 : r,
                r * (0.18 + 0.57 * hash(i + 1)),
                phi,
                j === 3 && i % 3 ? (i % 2 ? 0xe7ac50 : 0xac3925) : INK,
                (1 - t * t) * 0.94,
                BEAD,
            );
        }
    }
}
