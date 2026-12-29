import { View, V, Quality, PI, clamp, smooth, pulse } from './Geometry';

const { sin, cos, exp, max, min, sqrt } = Math;
const STEPS = [22, 38, 56];
const ANCHORS = ['waist', 'chest', 'grip', 'tip'] as const;
type Anchor = (typeof ANCHORS)[number];

/** World-space points after skeletal blending. The preview supplies the same
 * landmarks from its articulated stand-in, without loading the private rig. */
class Pose {
    readonly waist = new V();
    readonly chest = new V();
    readonly grip = new V();
    readonly tip = new V();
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
}

/** Two centre lines for the original four waist/shoulder streams. The
 * detached particles, ink density and colours belong to the emitter. */
export class InkFlow {
    readonly pose = new Pose();
    private readonly wake = new Wake();
    private readonly paths = [0, 1].map(() => Array.from({ length: max(...STEPS) + 1 }, () => new Knot()));
    private readonly knot = new Knot();
    private steps = 0;
    private clock = 0;
    private floor = 0;
    constructor(private readonly view: View) {}
    get resolution() {
        return this.steps;
    }
    reset() {
        this.wake.reset();
        this.steps = 0;
    }
    update(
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
        this.steps = STEPS[quality === 'high' ? 2 : quality === 'medium' ? 1 : 0];
        this.clock = ms * 0.001;
        this.floor = floor;
        const now = this.wake.record(this.pose, ms, speed, clip, elapsed, chargeAt);
        this.body(now, 'waist', 1);
        this.body(now, 'chest', -1);
    }

    private body(now: Pose, name: 'waist' | 'chest', side: number) {
        const n = this.steps,
            upper = name === 'chest',
            path = this.paths[upper ? 1 : 0];
        const seed = upper ? 3.7 : 0.32;
        const t = this.clock;
        for (let i = 0; i <= n; i++) {
            const k = path[i],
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
        }
        const { up, right } = this.view;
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
    }

    /** Sample by particle age, not by storage order. The second strand in
     * each pair lifts off at the crest, then rejoins the same moving path.
     * The returned vectors are scratch space for one sample. */
    sample(stream: number, lane: number, age: number) {
        const path = this.paths[stream >> 1];
        const at = age * this.steps,
            i = min(this.steps - 1, Math.floor(at)),
            f = at - i;
        const a = path[i],
            b = path[i + 1],
            k = this.knot;
        k.point.mix(a.point, b.point, f);
        k.normal.mix(a.normal, b.normal, f);
        k.tangent.mix(a.tangent, b.tangent, f).unit();
        k.phase = a.phase + (b.phase - a.phase) * f;
        k.radius = a.radius + (b.radius - a.radius) * f;
        const split = 0.5 + 0.5 * sin(k.phase * 0.84 + stream * 2.6);
        const bank = stream & 1 ? (stream === 1 ? 1 : -1) * (1.05 + 1.06 * split) : 0;
        const offset = lane === 0 ? 0 : lane === 1 ? -0.65 : 1.01;
        k.point.add(k.normal, k.radius * (bank + offset + 0.09 * sin(k.phase * 2 + lane)));
        k.point.y = max(this.floor + 0.024, k.point.y);
        return k;
    }
}
