import { Batch, View, V, Quality, FLOW, BEAD, PI, clamp, fract, smooth, pulse, identity } from './Geometry';

const { sin, cos, exp, max, min, sqrt } = Math;
const STEPS = [22, 38, 56],
    SPRAY = [6, 13, 22];
const ANCHORS = ['waist', 'chest', 'palm', 'rightFoot', 'leftFoot', 'grip', 'tip', 'bladeSide'] as const;
type Anchor = (typeof ANCHORS)[number];

/** World-space points after skeletal blending. The preview supplies the same
 * landmarks from its articulated stand-in, without loading the private rig. */
class Pose {
    readonly waist = new V();
    readonly chest = new V();
    readonly palm = new V();
    readonly rightFoot = new V();
    readonly leftFoot = new V();
    readonly grip = new V();
    readonly tip = new V();
    readonly bladeSide = new V(1, 0, 0);
    yaw = 0;
    ms = 0;
    run = 0;
    strike = 0;
    roll = 0;
    recoil = 0;
    charge = 0;
}

// Keep a short, time-indexed wake. A sample's age depends on its distance down
// the current, so even on a reversal the far end stays on the previous path.
const HISTORY = 64;
class Wake {
    private readonly frames = Array.from({ length: HISTORY }, () => new Pose());
    private head = 0;
    private count = 0;
    readonly past = new Pose();
    reset() {
        this.count = 0;
    }
    record(p: Pose, ms: number, speed: number, clip: string, elapsed: number, chargeAt?: number | null) {
        const last = this.frames[this.head];
        const dt = ms - last.ms;
        const dx = p.waist.x - last.waist.x,
            dz = p.waist.z - last.waist.z;
        if (dt < 0 || dt > 150 || dx * dx + dz * dz > 9) this.reset();
        if (this.count && dt === 0) return last;
        this.head = (this.head + 1) % HISTORY;
        const f = this.frames[this.head];
        for (const name of ANCHORS) f[name].copy(p[name]);
        f.ms = ms;
        const blend = this.count ? 1 - exp(-dt / 76) : 1;
        const turn = p.yaw - last.yaw;
        f.yaw = this.count ? last.yaw + Math.atan2(sin(turn), cos(turn)) * blend : p.yaw;
        const run = smooth(speed, 0.2, 5);
        f.run = this.count ? last.run + (run - last.run) * blend : run;
        f.roll = clip === 'Roll' ? pulse(elapsed, 0, 145, 345, 660) : 0;
        f.recoil = clip === 'Recoil' ? pulse(elapsed, 10, 95, 132, 430) : 0;
        f.charge = chargeAt == null ? 0 : smooth(ms - chargeAt, 0, 820);
        // Measure the sword relative to the body. Running alone must not
        // trigger a swing, and retimed skill clips need no second hit clock.
        const attack = clip === 'Three_Beats' || clip === 'Run_Attack' || clip === 'Run_Long_Attack';
        const travel = Math.hypot(
            p.tip.x - last.tip.x - dx,
            p.tip.y - last.tip.y - p.waist.y + last.waist.y,
            p.tip.z - last.tip.z - dz,
        );
        const force = attack && this.count && chargeAt == null ? smooth((travel * 1000) / dt, 1.5, 8) : 0;
        f.strike = this.count ? max(force, last.strike * exp(-dt / 105)) : 0;
        this.count = min(this.count + 1, HISTORY);
        return f;
    }
    // Binary search in chronological order; interpolate through the ring seam.
    sample(name: Anchor, ms: number) {
        let a = this.head + HISTORY - this.count + 1,
            b = this.head + HISTORY;
        while (b - a > 1) {
            const m = (a + b) >> 1;
            if (this.frames[m % HISTORY].ms <= ms) a = m;
            else b = m;
        }
        const l = this.frames[a % HISTORY],
            r = this.frames[b % HISTORY],
            p = this.past;
        const t = l === r ? 0 : clamp((ms - l.ms) / (r.ms - l.ms));
        p[name].mix(l[name], r[name], t);
        p.yaw = l.yaw + (r.yaw - l.yaw) * t;
        p.run = l.run + (r.run - l.run) * t;
        p.roll = l.roll + (r.roll - l.roll) * t;
        p.recoil = l.recoil + (r.recoil - l.recoil) * t;
        p.strike = l.strike + (r.strike - l.strike) * t;
        p.charge = l.charge + (r.charge - l.charge) * t;
        return p;
    }
}

class Knot {
    readonly point = new V();
    readonly normal = new V();
    readonly tangent = new V();
    radius = 0;
    phase = 0;
    alpha = 0;
}

/** Continuous open streams with a translucent wash, split tips and tangent
 * spray. Only the strip width faces the camera. Depth comes from the rig. */
export class InkFlow {
    readonly pose = new Pose();
    private readonly wake = new Wake();
    private readonly path = Array.from({ length: max(...STEPS) + 1 }, () => new Knot());
    private readonly a = new V();
    private readonly b = new V();
    private readonly d = new V();
    private readonly p = new V();
    private lod = 0;
    private clock = 0;
    private floor = 0;
    constructor(
        private readonly g: Batch,
        private readonly view: View,
    ) {}
    reset() {
        this.wake.reset();
    }
    draw(
        ms: number,
        clip: string,
        elapsed: number,
        speed: number,
        quality: Quality,
        floor: number,
        chargeAt?: number | null,
    ) {
        if (quality === 'off') {
            this.reset();
            return;
        }
        this.g.frame = identity;
        this.lod = quality === 'high' ? 2 : quality === 'medium' ? 1 : 0;
        this.clock = ms * 0.001;
        this.floor = floor;
        const now = this.wake.record(this.pose, ms, speed, clip, elapsed, chargeAt);
        this.body(now, 'waist', 1);
        this.body(now, 'chest', -1);
        if (this.lod) {
            this.limb(now, 'palm', 1);
            if (now.run > 0.05 || now.roll > 0.05) {
                this.limb(now, 'leftFoot', 1);
                this.limb(now, 'rightFoot', -1);
            }
        }
        this.blade(now);
    }

    private body(now: Pose, name: 'waist' | 'chest', side: number) {
        const n = STEPS[this.lod],
            upper = name === 'chest';
        const seed = upper ? 3.7 : 0.32;
        const t = this.clock;
        for (let i = 0; i <= n; i++) {
            const k = this.path[i],
                u = i / n,
                arc = sin(PI * u);
            const old = this.wake.sample(name, now.ms - (upper ? 322 : 410) * u);
            const run = old.run,
                roll = old.roll,
                lift = old.strike,
                draw = old.charge;
            const yaw = old.yaw,
                c = cos(yaw),
                s = sin(yaw);
            const phase = (k.phase = u * 14.6 - t * 8.4 + seed);
            const wave = sin(phase),
                crest = 0.5 + 0.5 * cos(phase * 0.62 + seed);
            // A rising eddy from the hip and a descending one off the shoulder.
            // Peel them back on each side of the scarf as the actor accelerates.
            const angle = seed + t * 1.93 + u * (upper ? 4.16 : 5.07) + 0.11 * wave + draw * 1.24;
            const r =
                (0.18 + 0.32 * arc + 0.24 * u + 0.048 * wave + lift * 0.21 * arc) *
                (1 - 0.32 * roll - 0.38 * draw);
            const spread = 0.063 + 0.205 * arc + 0.21 * u + 0.067 * wave;
            const x = (1 - run) * r * cos(angle) + run * side * spread * (1 - 0.31 * roll);
            const z = (1 - run) * r * sin(angle) - run * (0.025 + 0.36 * u) - old.recoil * u * 0.61;
            const rise =
                (upper ? 0.12 - 0.38 * u : -0.26 + 0.63 * u) + 0.091 * wave + 0.065 * sin(phase * 0.47 + seed);
            const y = rise * (1 - 0.54 * roll) + 0.17 * lift * arc + old.recoil * 0.36 * u - 0.24 * u ** 4;
            const p = k.point.mix(now[name], old[name], 0.89).shift(c * x + s * z, y, c * z - s * x);
            // Close the gap to the source on the first part of a fast path.
            p.mix(now[name], p, smooth(u, 0, 0.19));
            if (draw || lift) p.mix(p, now.grip, (0.54 * draw + 0.22 * lift) * u * u);
            p.y = max(this.floor + 0.055, p.y);
            k.radius =
                (upper ? 0.088 : 0.109) *
                sqrt(arc) *
                (0.44 + 0.74 * crest + 0.13 * sin(1.87 * phase + seed)) *
                (1 + 0.29 * roll + 0.18 * lift);
            const front = this.d.copy(p).add(now[name], -1).dot(this.view.forward);
            k.alpha = (upper ? 0.88 : 1) * pulse(u, 0, 0.09, 0.72, 1) * (1 - 0.24 * smooth(front, 0.12, 0.54));
        }
        this.paint(n, seed, true);
    }

    private limb(now: Pose, name: 'palm' | 'rightFoot' | 'leftFoot', side: number) {
        const n = STEPS[this.lod] >> 1,
            foot = name !== 'palm';
        const seed = foot ? 2.6 * side : 4.6;
        for (let i = 0; i <= n; i++) {
            const k = this.path[i],
                u = i / n,
                arc = sin(u * PI);
            const old = this.wake.sample(name, now.ms - u * (foot ? 186 : 245));
            const phase = (k.phase = 8 * u - this.clock * 10 + seed);
            const c = cos(old.yaw),
                s = sin(old.yaw);
            const x = side * (0.09 + 0.09 * sin(phase * 0.64)) * arc;
            const z = -0.26 * u + 0.07 * sin(phase) * arc;
            const p = k.point
                .mix(now[name], old[name], 0.82)
                .shift(
                    c * x + s * z,
                    0.11 * arc + 0.046 * sin(phase) + u * (foot ? 0.044 : -0.17),
                    c * z - s * x,
                );
            p.y = max(this.floor + 0.038, p.y);
            k.radius = (foot ? 0.047 : 0.052) * sqrt(arc) * (0.85 + 0.22 * cos(phase));
            k.alpha = arc * (foot ? 0.73 * now.run : 0.5 + 0.35 * now.strike);
        }
        this.paint(n, seed, false);
    }

    private blade(now: Pose) {
        // A narrow travelling helix on the actual edge. A swing leaves its
        // outer edge behind while the guard stays attached to the grip.
        const n = STEPS[this.lod],
            t = this.clock;
        const blade = this.d.copy(now.tip).add(now.grip, -1).unit();
        // Use the weapon basis through vertical cuts, where cross(up,blade)
        // would vanish and reverse the twist for one frame.
        const across = this.a.copy(now.bladeSide).add(blade, -blade.dot(now.bladeSide));
        if (across.length() < 0.01) across.set(blade.z, 0, -blade.x);
        across.unit();
        const up = this.b.set(
            blade.y * across.z - blade.z * across.y,
            blade.z * across.x - blade.x * across.z,
            blade.x * across.y - blade.y * across.x,
        );
        for (let i = 0; i <= n; i++) {
            const k = this.path[i],
                u = i / n,
                arc = sin(PI * u);
            const phase = (k.phase = u * 12.4 - t * 10.6);
            const swirl = phase * 0.78 + 0.31 * sin(phase * 0.62);
            const r = (0.026 + 0.031 * arc + 0.014 * sin(phase)) * (1 + 0.32 * now.charge);
            const past = this.wake.sample('tip', now.ms - u * 91).tip;
            const p = k.point
                .mix(now.grip, now.tip, u)
                .add(across, r * cos(swirl))
                .add(up, r * sin(swirl));
            p.add(this.p.copy(past).add(now.tip, -1), u * (0.08 + 0.35 * now.strike));
            p.y = max(this.floor + 0.026, p.y);
            k.radius =
                (0.032 + 0.014 * cos(phase + 0.8)) * (1 + 0.42 * now.charge + 0.6 * now.strike) * sqrt(arc);
            k.alpha = (0.76 + 0.21 * now.charge) * pulse(u, 0, 0.12, 0.83, 1);
        }
        this.paint(n, 1.74, false);
    }

    private paint(n: number, seed: number, main: boolean) {
        const path = this.path,
            { up, right } = this.view;
        // Smooth the joins between history samples, keeping both tips fixed.
        // The scratch tangent holds the previous unsmoothed centre.
        for (let i = 1; i < n; i++) {
            const k = path[i];
            k.tangent.copy(k.point);
            const prev = i === 1 ? path[0].point : path[i - 1].tangent;
            k.point
                .times(0.5)
                .add(prev, 0.25)
                .add(path[i + 1].point, 0.25);
        }
        for (let i = 0; i <= n; i++) {
            const k = path[i];
            const dir = k.tangent
                .copy(path[min(i + 2, n)].point)
                .add(path[max(0, i - 2)].point, -1)
                .unit();
            const x = dir.dot(right),
                y = dir.dot(up);
            const side = k.normal.copy(up).times(x).add(right, -y);
            // Pinch at a projected fold instead of flipping a full-width band.
            side.times(1 / max(0.44, side.length()));
        }
        for (let i = 1; i < n; i++) {
            const turn = path[i - 1].tangent.dot(path[i + 1].tangent);
            path[i].radius *= 0.24 + 0.76 * smooth(turn, -0.4, 0.92);
        }
        // Secondary filaments separate at the crest, then rejoin or thin out.
        const layers = main ? this.lod + 1 : 1;
        for (let layer = 0; layer < layers; layer++) {
            const sign = layer === 1 ? 1 : -1;
            for (let i = 0; i <= n; i++) {
                const k = path[i],
                    phase = k.phase;
                const split = 0.5 + 0.5 * sin(phase * 0.84 + seed + layer * 2.6);
                const offset = layer ? sign * k.radius * (0.61 + 0.98 * split) : 0;
                const width = k.radius * (layer ? 0.04 + 0.18 * split : 1);
                const alpha = k.alpha * (layer ? 0.08 + 0.73 * split : 1);
                const tone = layer === 2 ? 0x416473 : 0x04131e;
                this.a.copy(k.point).add(k.normal, offset - width);
                this.b.copy(k.point).add(k.normal, offset + width);
                this.g.pair(
                    i,
                    this.a,
                    this.b,
                    tone,
                    alpha,
                    tone,
                    alpha,
                    FLOW,
                    sin(0.78 * phase + seed + layer),
                    sin(phase),
                    cos(phase),
                );
            }
        }
        if (main) {
            if (this.lod) this.crests(n, seed);
            this.spray(n, seed);
        }
    }

    // Split short jets off the outer bank. Each advances, arches under gravity
    // and disappears before wrapping to the next breaking wave.
    private crests(n: number, seed: number) {
        const count = this.lod * 2;
        for (let j = 0; j < count; j++) {
            const life = fract(this.clock * 0.92 + seed + j * 0.38197);
            const source = n * (0.13 + 0.61 * life);
            const k = this.path[Math.floor(source)],
                next = this.path[Math.floor(source) + 1];
            const s = fract(source),
                side = j % 2 ? -1 : 1;
            const a = sin(life * PI);
            this.d.mix(k.tangent, next.tangent, s);
            const reach = 0.26 + 0.082 * cos(seed + 2 * j);
            const phase = k.phase + (next.phase - k.phase) * s;
            for (let i = 0; i <= 10; i++) {
                const u = i * 0.1,
                    t = u * a;
                this.p
                    .mix(k.point, next.point, s)
                    .add(this.d, t * reach)
                    .add(k.normal, side * (0.38 * k.radius + 0.115 * t));
                this.p.y = max(this.floor + 0.032, this.p.y + t * (0.41 - 0.35 * u));
                const w = 0.032 * a * (1 - u) * (0.7 + 0.34 * sin(7 * u + seed));
                const opacity = a * (1 - u * u) * 0.94;
                this.a.copy(this.p).add(k.normal, -w);
                this.b.copy(this.p).add(k.normal, w);
                this.g.pair(
                    i,
                    this.a,
                    this.b,
                    0x133346,
                    opacity,
                    0xd6eeee,
                    opacity,
                    FLOW,
                    sin(phase + u),
                    sin(phase + 4 * u),
                    cos(phase + 4 * u),
                );
            }
        }
    }

    private spray(n: number, seed: number) {
        const count = SPRAY[this.lod],
            { right, up } = this.view;
        for (let j = 0; j < count; j++) {
            const a = seed + j * 2.39996;
            const age = fract(this.clock * (1.45 + 0.23 * cos(a)) + j * 0.618 + seed);
            const index = (0.15 + 0.51 * (0.5 + 0.5 * sin(3 * a)) + 0.28 * age) * n;
            const k = this.path[Math.floor(index)],
                next = this.path[Math.floor(index) + 1];
            const vel = this.d.mix(k.tangent, next.tangent, fract(index)).unit();
            const side = (j % 2 ? 1 : -1) * (0.38 + 0.19 * sin(a));
            const flight = 0.36 * age;
            const p = this.p
                .mix(k.point, next.point, fract(index))
                .add(vel, 0.85 * flight)
                .add(k.normal, side * (k.radius * 1.8 + flight));
            const rise = 1.08 + 0.51 * cos(2 * a);
            p.y += flight * (rise - 4.9 * flight);
            if (p.y < this.floor + 0.012) continue;
            vel.times(0.85).add(k.normal, side).y += rise - 9.8 * flight;
            const r = (0.006 + 0.013 * sin(a * 4) ** 4) * (0.52 + 0.48 * sin(PI * age));
            this.g.sprite(
                p,
                right,
                up,
                r * (1.3 + 0.75 * vel.length()),
                r,
                Math.atan2(vel.dot(up), vel.dot(right)),
                j % 4 === 1 ? 0xe1f4f3 : 0x163949,
                0.86 * sin(age * PI),
                BEAD,
            );
        }
    }
}
