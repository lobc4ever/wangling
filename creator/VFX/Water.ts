import { Batch, Frame, V, View, Quality, PI, TAU, MIST, identity, clamp, fract, smooth } from './Geometry';
import { SITES, JOINTS, TURNS, PROFILE } from './RigData';
import { InkFlow } from './Flow';

const hip = JOINTS.indexOf('Pelvis'),
    chest = JOINTS.indexOf('Chest');

const { sin, cos, max, min, sqrt } = Math;
const STREAMS = [
    // source ring, number of sites, radius, concentration
    [44, 10, 0.179, 0.82],
    [44, 10, 0.166, 0.72],
    [36, 8, 0.148, 0.78],
    [36, 8, 0.159, 0.8],
    [58, 4, 0.118, 0.93],
    [80, 4, 0.104, 0.86],
    [68, 4, 0.104, 0.87],
    [90, 4, 0.111, 0.79],
    [0, 16, 0.099, 0.56],
    [0, 16, 0.099, 0.56],
];
const NS = 98,
    GRIP = NS + STREAMS.length,
    TIP = GRIP + 1,
    SOURCES = TIP + 1,
    STRIDE = SOURCES * 3,
    SAMPLES = 128;
const WATER_STEPS = [48, 144, 252],
    EDGE_STEPS = [24, 60, 100];
export const FIELD_METRES = 7.2;
export const MAX_PARCELS = 4360;

// Phase and pigment vary by particle, but not by pose or by time. Compute
// their harmonics once per LOD, shared by every view of SJ08.
const SEED_SIZE = 16;
const SEEDS = WATER_STEPS.map((n) => {
    const a = new Float64Array(n * STREAMS.length * SEED_SIZE);
    for (let j = 0; j < STREAMS.length; j++)
        for (let k = 0; k < n; k++) {
            const at = (n * j + k) * SEED_SIZE,
                lane = k % 4,
                phi = j * 2.39996;
            const phase = (k + 0.11 * sin(k * 73 + j)) / n,
                seed = phase * TAU;
            const beat = phi - seed * (j >= 4 && j <= 7 ? 1 : 2);
            a[at] = phase;
            a[at + 1] = sin(beat) + 0.48 * cos(beat * 2 + phi);
            a[at + 2] = smooth(0.5 + 0.5 * cos(phi - seed + 0.22 * sin(beat)));
            a[at + 3] = 0.12 * sin(beat * 2 + phi);
            a[at + 4] = 0.072 * cos(seed + phi);
            a[at + 5] = 0.86 + 0.14 * sin(beat + 0.36);
            a[at + 6] = lane === 2 ? 0.68 + 0.28 * cos(3 * beat) : 0.08;
            a[at + 7] =
                lane === 3
                    ? 0.87
                    : STREAMS[j][3] *
                      (lane === 0
                          ? 0.95 + 0.2 * sin(beat + phi)
                          : lane === 1
                            ? 0.25 + 0.2 * sin(beat + phi)
                            : 0.09);
            a[at + 8] = sin(k * 111.13 + phi);
            a[at + 9] = sin(seed * 14 + phi);
            a[at + 10] = cos(seed * 16 + phi);
            a[at + 11] = 0.07 + 0.23 * sin(seed * 17) ** 4;
            a[at + 12] = 0.006 + 0.016 * sin(seed * 11 + phi) ** 6;
            // Preserve the original single-precision seeds, including their phase.
            for (let i = 0; i < 13; i++) a[at + i] = Math.fround(a[at + i]);
            const phaseBeat = phi - a[at] * TAU * (j >= 4 && j <= 7 ? 1 : 2);
            a[at + 13] = phaseBeat;
            a[at + 14] = sin(phaseBeat + 0.9);
            a[at + 15] = cos(phaseBeat);
        }
    return a;
});

const DROP_SEEDS = new Float64Array(NS * 4 * 4);
for (let i = 0; i < NS; i++) {
    for (let k = 0; k < 4; k++) {
        const seed = i * 7.11 + k * 57.29, at = (i * 4 + k) * 4;
        DROP_SEEDS[at] = seed;
        DROP_SEEDS[at + 1] = 0.12 + 0.19 * sin(seed) ** 2;
        DROP_SEEDS[at + 2] = 0.21 + 0.34 * cos(seed);
        DROP_SEEDS[at + 3] = k > 0 ? 0.008 + 0.015 * cos(seed) ** 8 :
            (i < 16 ? 0.03 : 0.022) + 0.017 * cos(seed) ** 2;
    }
}

export class HeroPose {
    readonly root = new Frame();
    readonly joints = JOINTS.map(() => new Frame());
    /** Edge and Wash axes are expressed in the original prop's rest frame. */
    readonly edge = new Frame();
    readonly wash = Array.from({ length: 26 }, () => new Frame());
    washCount = 0;
}
export function edgeAt(out: V, u: number) {
    const d = PROFILE[0][0] + (PROFILE[PROFILE.length - 1][0] - PROFILE[0][0]) * u;
    let j = 1;
    while (j < PROFILE.length - 1 && d > PROFILE[j][0]) j++;
    const p = PROFILE[j - 1],
        q = PROFILE[j];
    const c = p[1] + ((q[1] - p[1]) * (d - p[0])) / (q[0] - p[0]);
    return out.set(0.766 * c, 0.643 * c, d);
}

/** 760 ms of posed world positions, sampled by time and indexed without shifting arrays. */
class History {
    readonly current = new Float32Array(STRIDE);
    private readonly data = new Float32Array(STRIDE * SAMPLES);
    private readonly times = new Float64Array(SAMPLES);
    private readonly speed = new Float32Array(SAMPLES);
    private readonly facing = new Float32Array(SAMPLES * 2);
    private readonly tmp = new V();
    private head = 0;
    private length = 0;
    private time = 0;
    private x = 0;
    private z = 0;
    run = 0;
    surge = 0;
    readonly front = new V();
    readonly right = new V();
    reset() {
        this.length = 0;
        this.head = 0;
        this.run = this.surge = 0;
    }
    record(pose: HeroPose, now: number, velocity: number) {
        const { root, joints, edge } = pose,
            p = this.tmp,
            a = this.current;
        for (let i = 0; i < NS; i++) {
            const k = i * 9;
            joints[SITES[k]].point(p, SITES[k + 1], SITES[k + 2], SITES[k + 3]).save(a, 3 * i);
        }
        for (let j = 0; j < STREAMS.length; j++) {
            const row = STREAMS[j],
                n = row[1];
            p.set(0, 0, 0);
            for (let i = 0; i < n; i++) {
                const k = (row[0] + i) * 3;
                p.shift(a[k], a[k + 1], a[k + 2]);
            }
            p.times(1 / n).save(a, (NS + j) * 3);
        }
        for (let j = 0; j < 2; j++) {
            edgeAt(p, j);
            edge.point(p, p.x, p.y, p.z).save(a, (GRIP + j) * 3);
        }
        const dt = now - this.time;
        const dx = root.origin.x - this.x,
            dz = root.origin.z - this.z;
        if (dt < 0 || dt > 0.12 || dx * dx + dz * dz > 16) this.reset();
        if (this.length && dt > 0) this.head = (this.head + 1) & 127;
        if (!this.length || dt > 0) this.length = min(SAMPLES, this.length + 1);
        const h = this.head;
        this.x = root.origin.x;
        this.z = root.origin.z;
        this.time = now;
        this.data.set(a, h * STRIDE);
        this.times[h] = now;
        this.speed[h] = velocity;
        this.facing[2 * h] = root.forward.x;
        this.facing[2 * h + 1] = root.forward.z;
        this.run = smooth(velocity, 0, 5);
        this.surge = smooth(this.speed[this.before(now - 0.32)], 0.3, 4.7) * (1 - this.run);
    }
    private before(t: number) {
        let lo = 0,
            hi = this.length - 1;
        const s = this.head - hi;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (this.times[(s + mid) & 127] <= t) lo = mid;
            else hi = mid - 1;
        }
        return (s + lo) & 127;
    }
    private age = 0;
    private drag = 0;
    lag(out: V, i: number, age: number, drag: number) {
        // Store fractional arguments on the reusable sampler. The small
        // wrapper inlines even in the long procedural stream loop on V8.
        this.age = age;
        this.drag = drag;
        return this.solve(out, i);
    }
    private solve(out: V, i: number) {
        const age = this.age,
            drag = this.drag;
        const t = this.time - age,
            h = this.before(t),
            j = h === this.head ? h : (h + 1) & 127;
        const q = h === j ? 0 : clamp((t - this.times[h]) / (this.times[j] - this.times[h]));
        const k = i * 3,
            m = h * STRIDE + k,
            n = j * STRIDE + k,
            a = this.data,
            b = this.current;
        out.set(
            a[m] + (a[n] - a[m]) * q - b[k],
            a[m + 1] + (a[n + 1] - a[m + 1]) * q - b[k + 1],
            a[m + 2] + (a[n + 2] - a[m + 2]) * q - b[k + 2],
        ).times(drag);
        const len = out.length();
        if (len > 0.95) out.times((0.95 + 1.1 * (1 - Math.exp(-0.91 * (len - 0.95)))) / len);
        const f = this.facing;
        this.front.set(f[2 * h] + (f[2 * j] - f[2 * h]) * q, 0, f[2 * h + 1] + (f[2 * j + 1] - f[2 * h + 1]) * q);
        if (this.front.dot(this.front) < 1e-6) this.front.set(f[2 * h], 0, f[2 * h + 1]);
        this.front.unit();
        this.right.set(this.front.z, 0, -this.front.x);
        return out;
    }
}

/** The same centre, tangent and mass feed the RGBA8 field and the one-pass dye fallback. */
export class Water {
    private readonly sites = new Float32Array(3 * MAX_PARCELS);
    private readonly axes = new Float32Array(3 * MAX_PARCELS);
    private readonly paint = new Float32Array(6 * MAX_PARCELS);
    private readonly origin = new V();
    private readonly delta = new V();
    private readonly tmp = new V();
    private readonly tmp2 = new V();
    private readonly tmp3 = new V();
    private readonly anchor = new V();
    private readonly pos = new V();
    private readonly dir = new V();
    private readonly history = new History();
    private readonly flow: InkFlow;
    private roll = 0;
    private impact = 0;
    private seconds = 0;
    private floorY = 0;
    private lod = 2;
    count = 0;
    mistCount = 0;
    constructor(
        readonly batch: Batch,
        private readonly ink: Batch,
        private readonly view: View,
    ) {
        this.flow = new InkFlow(view);
        // Every field parcel, including slash droplets, is one independent quad.
        // Topology and UVs are constant across all LODs, even at birth seams.
        if (batch.capacity < 4 * MAX_PARCELS || batch.indices16.length < 6 * MAX_PARCELS)
            throw Error('Insufficient SJ08 field capacity');
        for (let i = 0; i < MAX_PARCELS; i++) {
            for (let j = 0; j < 4; j++) {
                batch.uvs[i * 8 + j * 2] = j & 2 ? 1 : -1;
                batch.uvs[i * 8 + j * 2 + 1] = j & 1 ? 1 : -1;
            }
            batch.vertices += 4;
            batch.span();
        }
        batch.reset();
    }
    reset() {
        this.history.reset();
        this.flow.reset();
        this.clear();
    }
    clear() {
        this.batch.reset();
        this.count = this.mistCount = 0;
    }
    begin(
        pose: HeroPose,
        ms: number,
        clip: string,
        elapsedMs: number,
        speed: number,
        q: Quality,
        chargeAt?: number | null,
    ) {
        this.clear();
        this.seconds = ms / 1000;
        this.history.record(pose, this.seconds, speed);
        this.floorY = pose.root.origin.y;
        this.origin.copy(pose.root.origin).shift(0, 0.9, 0);
        this.ink.frame = identity;
        if (q === 'off') {
            // Keep the original drop history across a quality toggle, but
            // never draw a new current back to a previously hidden pose.
            this.flow.reset();
            return;
        }
        this.lod = q === 'high' ? 2 : q === 'medium' ? 1 : 0;
        this.roll = clip === 'Roll' ? smooth(elapsedMs, 75, 180) * (1 - smooth(elapsedMs, 340, 560)) : 0;
        this.impact = clip === 'Recoil' ? smooth(elapsedMs, 25, 90) * (1 - smooth(elapsedMs, 103, 530)) : 0;
        for (let j = 0; j < STREAMS.length; j++) this.stream(j);
        this.drops(pose);
        this.edge(pose.edge);
        // Mist samples original emission positions and tangents. Redirect
        // the connected streams only after the last free particle is born.
        this.mist(pose);

        const p = this.flow.pose;
        p.yaw = Math.atan2(pose.root.forward.x, pose.root.forward.z);
        p.waist.copy(pose.joints[hip].origin);
        p.chest.copy(pose.joints[chest].origin);
        p.grip.load(this.history.current, GRIP * 3);
        p.tip.load(this.history.current, TIP * 3);
        this.flow.update(ms, clip, elapsedMs, speed, q, this.floorY, chargeAt);
        this.followCurrent();
    }
    private followCurrent() {
        const n = WATER_STEPS[this.lod];
        for (let j = 0; j < 4; j++) {
            for (let i = j * n; i < (j + 1) * n; i++) {
                const lane = i % 4;
                if (lane === 3) continue; // airborne, already on a ballistic path
                const k = i * 6;
                const sample = this.flow.sample(j, lane, this.paint[k + 4]);
                sample.point.save(this.sites, i * 3);
                sample.tangent.save(this.axes, i * 3);
                // Narrow the two branches and stretch along the tangent.
                // Leave mass, pigment, reflection and age untouched.
                const width = this.paint[k] * (0.72 + 3.4 * sample.radius);
                this.paint[k] = j & 1 ? 0.31 * width + 0.11 * sample.radius : 0.55 * width + 0.16 * sample.radius;
                this.paint[k + 5] = (j & 1 ? 5 : 2.8) * (this.lod ? 1 : 1.6);
            }
        }
    }
    put(
        p: V,
        d: V,
        size: number,
        amount: number,
        pigment: number,
        highlight: number,
        age: number,
        stretch: number,
    ) {
        const id = this.count++,
            k = id * 6,
            a = this.paint;
        if (id >= MAX_PARCELS) throw Error('SJ08 parcel pool exhausted');
        p.y = max(this.floorY + 0.024, p.y);
        p.save(this.sites, id * 3);
        d.save(this.axes, id * 3);
        a[k] = size;
        a[k + 1] = amount;
        a[k + 2] = pigment;
        a[k + 3] = highlight;
        a[k + 4] = age;
        a[k + 5] = stretch;
    }
    private stream(j: number) {
        const h = this.history,
            anchor = this.anchor.load(h.current, (NS + j) * 3);
        const n = WATER_STEPS[this.lod],
            idx = this.count,
            s = j % 2 ? 1 : -1,
            params = STREAMS[j];
        const isHand = j === 4 || j === 5,
            foot = j === 6 || j === 7,
            high = j > 7,
            major = j < 4,
            crest = j === 2 || j === 3;
        const memory = high ? 0.38 : isHand ? 0.305 : foot ? 0.34 : 0.565,
            life = foot || isHand ? 0.5 : 1;
        const clock = this.seconds * PI,
            phi = j * 2.39996,
            wave = clock + phi,
            force = 0.85 + 0.15 * cos(wave * 2),
            waveSin = sin(wave),
            depth = anchor.dot(this.view.forward),
            space = 1 - 0.39 * this.roll;
        const spill = h.surge * (0.85 + 0.15 * s),
            seeds = SEEDS[this.lod];
        for (let k = 0; k < n; k++) {
            const lane = k % 4,
                drop = lane === 3,
                l = lane === 1 ? -1 : lane === 2 ? 1 : 0;
            const at = (j * n + k) * SEED_SIZE,
                phase = seeds[at];
            const age = fract(this.seconds / life + phase),
                drift = age * (1 + 0.11 * l),
                q = TAU * drift;
            const beat = seeds[at + 13],
                amp = seeds[at + 1];
            const arc = sin(PI * age),
                launch = wave - PI * age * life;
            const swell = seeds[at + 2];
            const delta = h.lag(
                this.delta,
                NS + j,
                age * memory * (1 + 0.09 * l),
                high ? 0.4 : isHand ? 0.72 : 0.595,
            );
            const moving = smooth(delta.length(), 0.035, 0.75);
            let x: number, y: number, z: number;
            if (j < 2) {
                const a = drift * 4.1 - 0.65 + 0.3 * sin(launch);
                const r = 0.219 + (0.202 + 0.149 * swell) * arc + 0.045 * cos(wave - q) + 0.093 * spill;
                x = s * r * cos(a);
                z = s * r * sin(a) * (1 - 0.72 * moving) + spill * (0.48 * arc + 0.2 * age);
                y =
                    -0.245 +
                    0.77 * age -
                    0.064 * sin(q + 0.22) +
                    0.093 * sin(wave - q) +
                    0.068 * s +
                    0.11 * spill * sin(q - 1);
            } else if (crest) {
                const curl = drift * 5.18 + 0.26 * sin(launch);
                const r = (0.276 + 0.056 * sin(launch * 2) + 0.04 * spill + 0.099 * swell) * (1 - 0.54 * moving);
                x = s * (0.11 + 0.18 * arc + 0.135 * age + 0.09 * sin(q - wave));
                y =
                    -0.025 +
                    0.22 * age -
                    r * 0.82 * sin(curl) +
                    0.09 * sin(wave - 1.9 * drift) +
                    0.18 * spill * age;
                z = -0.04 - r * (1 - cos(curl)) - 0.105 * age;
            } else if (isHand) {
                x = s * (0.058 + 0.135 * arc + 0.071 * age);
                y = 0.065 * sin(0.76 * q + wave) - 0.21 * age + 0.156 * arc + 0.075 * age * cos(launch);
                z = 0.036 * waveSin + s * (0.33 * age - 0.08 * sin(q)) * (1 - 0.73 * moving);
            } else if (foot) {
                x = s * (0.022 + 0.126 * arc + 0.134 * age);
                y = 0.049 + 0.072 * arc + 0.06 * sin(q - wave) + 0.23 * age - 0.214 * age * h.run;
                z = s * (0.043 + 0.31 * age + 0.053 * sin(q + wave)) * (1 - 0.85 * moving);
            } else {
                const a = drift * 3.14 - 1.46 + 0.18 * sin(launch);
                x = s * (0.84 + 0.071 * arc) * cos(a);
                y = -0.019 + 0.067 * arc + 0.058 * cos(q - wave) - 0.49 * age ** 4;
                z = -0.91 * sin(a) - 0.048 * age;
            }
            const width =
                params[2] *
                (major ? 0.57 : 0.48) *
                (1 + 0.12 * amp + 0.1 * sin(q * 2 - wave)) *
                (1 + 0.15 * spill) *
                (high ? 0.91 + 0.27 * swell : 0.63 + 0.58 * swell) *
                (1 - 0.19 * moving);
            const off = width * ((l ? l * (0.58 + 0.35 * cos(beat + q)) : 0) + seeds[at + 3] + 0.08 * sin(beat * 3 - q));
            y += off + 0.03 * arc * seeds[at + 14] + 0.026 * age * sin(q * 1.6 + wave);
            x += s * off * 0.65;
            z += off * cos(q) + 0.043 * age * seeds[at + 15];
            if (drop) {
                const rand = seeds[at + 8],
                    hop = age * (0.105 + 0.132 * rand);
                x += hop * seeds[at + 9];
                y += hop * (1.4 - 1.14 * age) - 0.12 * age ** 2 + 0.062 * rand;
                z += hop * seeds[at + 10];
            }
            if (major && age > 0.43) {
                const twist = s * smooth(age, 0.43, 0.99) * (3.8 + 0.7 * sin(launch + phi)) * (1 - 0.49 * moving);
                const rad = (crest ? 0.135 : 0.144) * smooth(age, 0.39, 0.72);
                y += rad * (cos(twist) - 1) * 0.8;
                z += rad * sin(twist);
            }
            const pos = this.pos
                .copy(anchor)
                .add(delta)
                .add(h.right, space * x)
                .add(h.front, space * z - this.impact * age * 0.76);
            pos.y += space * y + 0.33 * this.impact * age + 0.14 * this.roll * arc;
            if (major) {
                const a = sin(age * TAU - wave) * 0.036 + sin(beat + age * TAU) * 0.025;
                pos.y += a * sin(3 * age * TAU + wave) + arc * seeds[at + 4];
                pos.add(h.front, a * cos(3 * age * TAU + wave));
            }
            const taper = smooth(age, 0, 0.12) * (1 - smooth(age, 0.68, 1));
            const front = smooth(pos.dot(this.view.forward) - depth, 0.09, 0.52);
            const power = crest
                ? 0.87 + 0.21 * waveSin
                : high
                  ? 0.72
                  : isHand
                    ? 0.32 + 0.5 * moving
                    : foot
                      ? 0.49 + 0.26 * moving
                      : 1;
            const density =
                force *
                power *
                (high ? 0.67 + 0.44 * swell : 0.19 + 1.12 * swell) *
                seeds[at + 5] *
                (1 - 0.43 * front);
            const vol = lane === 0 ? 0.278 : lane === 1 ? 0.085 : 0.105;
            // Thin the connected sleeve and heel traces along their own
            // motion. The detached lane keeps the original radius and drag.
            const limb = isHand || foot;
            const r = width * (0.27 + 0.73 * sqrt(taper)) * (high ? 0.92 : limb ? 0.45 : 1);
            const highlight = seeds[at + 6],
                pigment = seeds[at + 7];
            const amount = drop
                ? seeds[at + 11] * power
                : vol * density * (this.lod === 2 ? 1 : this.lod ? 1.64 : 1.92);
            this.put(
                pos,
                this.dir,
                drop
                    ? seeds[at + 12] * (0.38 + 0.62 * arc)
                    : r * (lane === 0 ? 0.75 : lane === 1 ? 1.24 : 0.43) * (this.lod ? 1 : 1.32),
                amount * taper,
                pigment,
                highlight,
                age,
                drop ? 0.85 : limb ? 3.15 : 1.29,
            );
        }
        // Never connect across a birth seam.
        for (let k = 0; k < n; k++) {
            const id = k + idx,
                b = idx + ((k - 4 + n) % n),
                c = idx + ((k + 4) % n),
                t = this.paint[id * 6 + 4];
            this.tmp.load(this.sites, 3 * (t < this.paint[6 * b + 4] ? id : b));
            this.dir
                .load(this.sites, 3 * (t > this.paint[6 * c + 4] ? id : c))
                .add(this.tmp, -1)
                .unit()
                .save(this.axes, id * 3);
        }
    }
    private drops(pose: HeroPose) {
        const h = this.history,
            clock = this.seconds * PI;
        for (let i = 0; i < NS; i++) {
            const j = i * 9;
            const anchor = this.anchor.load(h.current, i * 3);
            const dir = pose.joints[SITES[j]].axis(this.dir, SITES[j + 4], SITES[j + 5], SITES[j + 6]).unit();
            const near = smooth(dir.dot(this.view.forward), 0.16, 0.88);
            for (let k = 0; k < 1 << this.lod; k++) {
                const offset = (i * 4 + k) * 4,
                    seed = DROP_SEEDS[offset],
                    age = fract(this.seconds * (1.5 + 0.5 * (k % 2)) + seed),
                    rise = sin(PI * age);
                const delta = h.lag(this.delta, i, 0.37 * age, 0.48);
                const out = DROP_SEEDS[offset + 1] * age * (1 + 0.55 * h.surge);
                const p = this.pos
                    .copy(anchor)
                    .add(delta)
                    .add(dir, out)
                    .add(h.right, 0.12 * age * cos(clock + seed))
                    .add(h.front, 0.13 * age * sin(clock + seed) - this.impact * age * 0.44);
                p.y += age * DROP_SEEDS[offset + 2] - 0.46 * age * age;
                const brim = i < 16;
                const density =
                    (k > 0 || brim ? 0.43 : 0.17) *
                    SITES[j + 8] *
                    (1 - 0.69 * near) *
                    rise *
                    (brim ? 0.81 + 0.19 * cos(clock + seed * 3) : 0.42 + 0.42 * cos(clock + seed * 3));
                this.put(
                    p,
                    dir,
                    DROP_SEEDS[offset + 3] * (0.65 + 0.35 * rise),
                    density,
                    0.86,
                    0.17,
                    age,
                    0.36,
                );
            }
        }
    }
    private edge(bone: Frame) {
        const h = this.history,
            n = EDGE_STEPS[this.lod],
            clock = PI * this.seconds;
        if (this.count + n * (this.lod ? 8 : 4) > MAX_PARCELS) throw Error('SJ08 edge pool exhausted');
        const root = h.lag(this.tmp, GRIP, 0.038, 1),
            tip = h.lag(this.tmp2, TIP, 0.038, 1);
        const lanes = this.lod ? 4 : 2;
        for (let strand = 0; strand < 2; strand++) {
            // The three continuous lanes share the profile, drift and flow
            // harmonics. Evaluate once at each u, keeping the original draw order.
            const start = this.count;
            for (let sample = 0; sample < (this.lod ? 2 : 1); sample++) {
                const drop = sample === 1;
                for (let j = 0; j < n; j++) {
                    const t = drop ? fract(this.seconds * 1.5 + j * 0.618) : (j + 0.5) / n,
                        age = drop ? t : 0;
                    const u = drop ? clamp(0.055 + 0.78 * fract(j * 0.73205) + 0.2 * age) : t;
                    const turn = TAU * u * TURNS[strand] - clock + 2.04 * strand;
                    const swell = clamp(
                        0.48 +
                            0.31 * sin(12 * u - 2 * clock + 2.1 * strand) +
                            0.28 * cos(22 * u - clock + 1.35 * strand) +
                            0.18 * sin(37 * u - 3 * clock - 2 * strand),
                    );
                    const twist =
                        turn +
                        0.84 * sin(7 * u + 1.4 * strand - 0.51 * sin(clock)) +
                        0.49 * cos(15 * u + 1.8 * strand - clock) +
                        0.16 * sin(23 * u + clock);
                    const arc = sin(u * PI), span = arc ** 0.47;
                    const width = drop ? 0 : (strand ? 0.073 : 0.092) * (0.22 + 0.92 * swell ** 1.38) * (0.31 + 0.69 * span);
                    const offset = drop ? 0 : 0.26 + 0.17 * cos(16 * u - clock);
                    const base = 0.068 + span * (0.027 + 0.102 * swell);
                    const ripple = 0.024 * sin(24 * u - 2 * clock + 3 * strand);
                    const drift = this.delta.mix(root, tip, u);
                    const speed = drop ? smooth(drift.length(), 0.05, 0.8) : 0;
                    const profile = edgeAt(this.tmp3, u);
                    if (!drop) bone.point(this.anchor, profile.x, profile.y, profile.z);
                    const z = profile.z + 0.043 * sin(17 * u - clock + 2 * strand) * arc + 0.09 * age;
                    const power = drop ? 0 : 0.065 + 1.22 * smooth(swell, 0.11, 0.85);
                    const fade = !drop && strand ? 0.58 + 0.24 * sin(13 * u + 2 * clock) : 1;
                    const end = drop ? 4 : min(lanes, 3);
                    for (let lane = drop ? 3 : 0; lane < end; lane++) {
                        const side = lane === 1 ? 1 : lane === 2 ? -1 : 0,
                            a = twist + side * offset;
                        const radius = base + 0.013 * sin(a * 2 + 0.39) + ripple;
                        const r = radius + 0.024 * side + (drop ? age * (0.035 + 0.072 * cos(j * 5.9) ** 2) : 0);
                        const p = bone.point(this.pos, profile.x + r * cos(a), profile.y + r * sin(a), z);
                        p.add(drift, drop ? age * (0.45 + 0.4 * sin(7 * j) ** 2) : (0.015 + 0.068 * max(0, side)) * span);
                        if (drop) p.y += 0.13 * age - 0.31 * age * age;
                        const size = drop
                            ? (0.005 + 0.014 * sin(j * 5) ** 6) * (0.71 + 0.29 * speed)
                            : width * (lane === 0 ? 0.91 : lane === 1 ? 1.33 : 0.59);
                        const amount = drop
                            ? (0.28 + 0.21 * speed) * sin(PI * age) ** 2
                            : (lane === 0 ? 0.2 : lane === 1 ? 0.074 : 0.085) * span * power * fade *
                              (this.lod === 2 ? 1 : this.lod ? 1.58 : 2.6);
                        const id = start + lane * n + j,
                            k = id * 6,
                            data = this.paint;
                        data[k] = size * (this.lod ? 1 : 1.16);
                        data[k + 1] = amount * smooth(p.y - this.floorY, -0.035, 0.041);
                        data[k + 2] = drop
                            ? 0.88
                            : lane === 0
                              ? (strand ? 0.58 : 0.76) + 0.16 * sin(3 * turn)
                              : lane === 1
                                ? 0.23
                                : 0.078;
                        data[k + 3] = lane === 2 ? 0.92 : 0.08;
                        data[k + 4] = u;
                        data[k + 5] = drop ? 0.46 : 3.16;
                        if (!drop) {
                            // Keep a narrow helix close to the moving edge.
                            // Free spray keeps its full ballistic departure.
                            p.mix(p, this.anchor, 0.58);
                            data[k] *= 0.38;
                        }
                        p.y = max(this.floorY + 0.024, p.y);
                        p.save(this.sites, id * 3);
                    }
                }
            }
            this.count += lanes * n;
            for (let offset = start; offset < this.count; offset += n) {
                for (let k = offset; k < offset + n; k++) {
                    this.dir
                        .load(this.sites, 3 * min(offset + n - 1, k + 1))
                        .add(this.tmp3.load(this.sites, 3 * max(offset, k - 1)), -1)
                        .unit()
                        .save(this.axes, k * 3);
                }
            }
        }
    }
    private mist(pose: HeroPose) {
        const h = this.history,
            clock = this.seconds * PI,
            n = this.lod === 2 ? 2 : 1;
        const per = this.lod === 2 ? 12 : this.lod ? 6 : 2,
            steps = WATER_STEPS[this.lod];
        const center = pose.joints[3].origin;
        for (let i = 0; i < NS * n + 4 * per; i++) {
            if (this.lod === 0 && i < NS && i % 3 !== 0) continue;
            const p = this.pos;
            let seed: number, r: number, a: number, age: number;
            if (i < NS * n) {
                const k = Math.floor(i / n),
                    j = k * 9;
                seed = k * 2.399963 + (i % n) * 1.92;
                age = fract(this.seconds * 0.5 * (k % 3 === 0 ? 3 : 2) + k * 0.413 + (i % n) * 0.5);
                const phase = seed + age * 3.14 + 0.69 * sin(clock + seed);
                const upper = k < 36,
                    fade = smooth(age, 0, 0.19) * (1 - smooth(age, 0.32, 1));
                const delta = h.lag(this.delta, k, age * 0.52, 0.43 + 0.18 * cos(2 * seed));
                p.load(h.current, 3 * k).add(delta);
                const dir = pose.joints[SITES[j]].axis(this.dir, SITES[j + 4], SITES[j + 5], SITES[j + 6]).unit();
                const side = this.tmp.set(dir.z, 0, -dir.x).unit();
                r = (0.68 + age * 1.72) * SITES[j + 7] * (n === 1 ? 1.17 : 1.07);
                p.add(dir, 0.097 + age * (0.355 + 0.161 * cos(phase)) * (1 + 0.52 * h.surge));
                p.add(side, 0.31 * age * sin(phase) + 0.075 * cos(seed));
                p.y += age * (0.45 + 0.225 * cos(phase + 1.3)) * (upper ? 0.63 : 1);
                const facing = smooth(dir.dot(this.view.forward), 0.12, 0.92);
                a =
                    (0.71 + 0.29 * sin(clock + 4 * p.y + 2 * (p.z - center.z))) *
                    (1 - 0.83 * facing) *
                    fade *
                    SITES[j + 8] *
                    (n === 1 ? 0.84 : 0.55) *
                    (upper ? 0.92 : 1) *
                    (1 - 0.16 * h.run);
            } else {
                const k = i - NS * n,
                    at = Math.floor(k / per) * steps + 4 * Math.floor((((k % per) + 0.5) * steps) / (4 * per)) + 1;
                age = this.paint[6 * at + 4];
                seed = k * 2.4 + age * PI;
                const wave = sin(seed - clock),
                    spread = 0.072 + 0.22 * age;
                p.load(this.sites, 3 * at).shift(
                    spread * 0.41 * cos(seed),
                    spread * (0.89 + 0.42 * wave),
                    0.081 * sin(seed),
                );
                r = 0.138 + 0.215 * age + 0.058 * wave;
                a = 0.34 * sin(age * PI) ** 2 * (0.69 + 0.31 * wave) * (n === 1 ? 1.54 : 1);
                this.delta.load(this.axes, 3 * at).times(0.57);
            }
            const local = this.tmp2.copy(p).add(center, -1),
                z = local.dot(pose.root.forward);
            const phase =
                clock +
                3.3 * local.dot(pose.root.right) -
                4.1 * local.y +
                2.8 * z +
                0.69 * sin(5.2 * z + clock + 4.5 * local.y);
            a *= (0.025 + 1.39 * smooth(sin(phase), -0.52, 0.64)) * smooth(p.y - this.floorY, 0.01, 0.16);
            const dx = this.delta.dot(this.view.right),
                dy = this.delta.dot(this.view.up);
            const pull = min(1.45, sqrt(dx * dx + dy * dy) * 1.26);
            this.ink.sprite(
                p,
                this.view.right,
                this.view.up,
                r * (1.19 + pull),
                r * 0.89,
                pull > 0.16 ? Math.atan2(dy, dx) : seed * 0.56 + 0.76 * age,
                age < 0.54 ? 0x1e2831 : 0x68757b,
                a * (this.lod ? 0.78 : 0.5),
                MIST,
                age,
                seed % TAU,
            );
            this.mistCount++;
        }
    }
    /** Stretch each splat along its own projected tangent. The field is an orthographic
     * crop in metres, independent of the render target or the game's safe area. */
    emit() {
        const g = this.batch,
            right = this.view.right,
            up = this.view.up;
        const a = this.paint, xyz = g.positions, nrm = g.normals, rgba = g.colors;
        g.vertices = this.count * 4;
        g.elements = this.count * 6;
        for (let i = 0; i < this.count; i++) {
            const k = i * 6,
                p = this.pos.load(this.sites, 3 * i),
                dir = this.dir.load(this.axes, 3 * i);
            const vx = dir.dot(right),
                vy = dir.dot(up),
                length = sqrt(0.0001 + vx * vx + vy * vy);
            const stretch = a[k + 5] / length,
                base = this.tmp.copy(p).add(this.origin, -1);
            const bx = base.dot(right),
                by = base.dot(up);
            const radius = a[k];
            for (let j = 0; j < 4; j++) {
                const u = j & 2 ? 1 : -1,
                    v = j & 1 ? 1 : -1;
                const dot = (vx * u + vy * v) * stretch;
                const x = (u + dot * vx) * radius,
                    y = (v + dot * vy) * radius;
                const dst = i * 12 + j * 3, colour = i * 16 + j * 4;
                const height = p.y + right.y * x + up.y * y;
                xyz[dst] = p.x + right.x * x + up.x * y;
                xyz[dst + 1] = height;
                xyz[dst + 2] = p.z + right.z * x + up.z * y;
                nrm[dst] = 0.5 + (bx + x) / FIELD_METRES;
                nrm[dst + 1] = 0.5 + (by + y) / FIELD_METRES;
                nrm[dst + 2] = height - this.floorY;
                rgba[colour] = a[k + 1];
                rgba[colour + 1] = a[k + 2];
                rgba[colour + 2] = a[k + 3];
                rgba[colour + 3] = a[k + 4];
            }
        }
    }
}
