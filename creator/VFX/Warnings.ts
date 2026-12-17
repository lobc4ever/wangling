import { Batch, Point, View, V, PI, TAU, clamp, WARNING, UNDER, identity } from './Geometry';

export type Shape = 'circle' | 'sweep' | 'fan' | 'line' | 'push' | 'shot' | 'volley';
/** Structural superset of game/battle.ts Warning. Times use the battle clock in ms.
 * Pass both live volley records. No inference of a second hit after cancellation. */
export interface Tell {
    pos: Point;
    radius: number;
    start: number;
    impact: number;
    direction?: Point;
    reach?: number;
    move?: Shape;
    degrees?: number;
    side?: 'L' | 'R';
    reverse?: boolean;
}
export interface EnemyTells {
    id: number;
    warning?: Tell | null;
    secondWarning?: Tell | null;
}

const MAX_TELLS = 64;
const GOLD = 0xffc051,
    JADE = 0x5debdc,
    BRIGHT = 0xfffff4;
const rim = 4.6;
export class Warnings {
    private readonly a = new V();
    private readonly b = new V();
    private readonly slots: (Tell | undefined)[] = new Array(MAX_TELLS);
    private readonly ids = new Float64Array(MAX_TELLS);
    private count = 0;
    drawn = 0;
    constructor(
        private readonly batch: Batch,
        private readonly view: View,
    ) {}
    reset() {
        for (let i = 0; i < this.count; i++) this.slots[i] = undefined;
        this.count = this.drawn = 0;
    }
    /** Queue by reference until flush. Later hits paint first. */
    add(t: Tell | null | undefined, ms: number, id = 0) {
        if (
            !t ||
            !(t.start <= ms && ms < t.impact) ||
            !(t.radius > 0) ||
            !Number.isFinite(t.radius) ||
            !Number.isFinite(t.pos.x + t.pos.z + t.start + t.impact)
        )
            return false;
        if (this.count >= MAX_TELLS) throw Error('Over 64 simultaneous warning paths');
        let i = this.count++;
        for (; i > 0; i--) {
            const prev = this.slots[i - 1]!;
            if (prev.impact > t.impact || (prev.impact === t.impact && this.ids[i - 1] >= id)) break;
            this.slots[i] = prev;
            this.ids[i] = this.ids[i - 1];
        }
        this.ids[i] = id;
        this.slots[i] = t;
        return true;
    }
    enemies(enemies: readonly EnemyTells[], ms: number) {
        for (let i = 0; i < enemies.length; i++) {
            const e = enemies[i];
            this.add(e.warning, ms, e.id);
            this.add(e.secondWarning, ms, e.id);
        }
    }
    flush(ms: number) {
        this.batch.frame = identity;
        const limit = this.count > 32 ? 60 : 120;
        for (let i = 0; i < this.count; i++) {
            const t = this.slots[i]!;
            this.paint(t, clamp((ms - t.start) / (t.impact - t.start)), i < this.count - 1, limit);
        }
    }
    private paint(t: Tell, p: number, later: boolean, n: number) {
        const { x, z } = t.pos,
            r = t.radius,
            d = t.direction;
        const directed = t.move === 'fan' || t.reach !== undefined;
        const dx = directed ? (d?.x ?? 0) : 0,
            dz = directed ? (d?.z ?? 1) : 1,
            len = Math.sqrt(dx * dx + dz * dz);
        if (!(len > 1e-6) || !Number.isFinite(len)) return;
        const fx = dx / len,
            fz = dz / len;
        const shot = t.move === 'shot' || t.move === 'volley';
        const hue = t.side === 'R' ? JADE : t.side === 'L' ? GOLD : p > 0.78 ? 0xffe5a6 : BRIGHT;
        const half = Math.min(r * 0.42, Math.max(0.012, this.view.pixel * rim * 0.5));
        if (t.move !== 'fan' && t.reach !== undefined) {
            if (!(t.reach > 0) || !Number.isFinite(t.reach)) return;
            const reach = t.reach,
                neck = shot ? reach : Math.max(0, reach - Math.min(0.5, reach * 0.35));
            for (let s = -1; s <= 1; s += 2) {
                const bx = x + s * r * fz,
                    bz = z - s * r * fx;
                const k = shot ? 2 : 0;
                this.line(bx, bz, bx + fx * neck, bz + fz * neck, half, hue, p, k, neck / 0.85);
                if (!shot)
                    this.line(bx + fx * neck, bz + fz * neck, x + reach * fx, z + reach * fz, half, hue, p, 0);
            }
            if (!shot) {
                const m = Math.min(0.24, r * 0.74);
                for (let u = 0.65 + p * 0.65; u < Math.min(16, reach - 0.15); u++) {
                    const bx = x + fx * u,
                        bz = z + fz * u;
                    for (let s = -1; s <= 1; s += 2)
                        this.line(
                            bx - fx * 0.28 + s * fz * m,
                            bz - fz * 0.28 - s * fx * m,
                            bx,
                            bz,
                            half * 0.59,
                            hue,
                            p,
                            0,
                        );
                }
            } else if (t.side) {
                // Warden's gold/jade core remains readable with all decorative effects disabled.
                this.line(x, z, x + fx * reach, z + fz * reach, half * 0.6, hue, p, 3);
            }
        } else {
            const fan = t.move === 'fan';
            if (fan && !Number.isFinite(t.degrees ?? 90)) return;
            const arc = fan ? (clamp(t.degrees ?? 90, 1, 360) * PI) / 180 : TAU;
            const start = fan
                ? Math.atan2(fz, fx) - arc * 0.5
                : Math.atan2(-this.view.forward.z, -this.view.forward.x);
            const steps = fan ? Math.max(8, Math.ceil((arc * n) / TAU)) : n;
            const boss = t.move === 'sweep';
            for (let i = 0; i <= steps; i++) {
                const u = i / steps,
                    theta = start + arc * u,
                    vx = Math.cos(theta),
                    vz = Math.sin(theta);
                const w = half * (boss ? 1.38 : 1);
                this.a.set(x + (r - w) * vx, 0, z + (r - w) * vz);
                this.b.set(x + (r + w) * vx, 0, z + (r + w) * vz);
                this.batch.pair(i, this.a, this.b, hue, 1, hue, 1, WARNING, u, p, later ? 1 : 0);
            }
            if (fan) {
                for (let j = 0; j <= 1; j++) {
                    const theta = start + j * arc;
                    this.line(x, z, x + r * Math.cos(theta), z + r * Math.sin(theta), half, hue, p, 0);
                }
            }
            if (boss)
                for (let j = 0; j < 16; j++) {
                    const theta = start + (TAU * j) / 16,
                        vx = Math.cos(theta),
                        vz = Math.sin(theta);
                    this.a.set(x + (r - half) * vx - 0.07 * vz, 0, z + (r - half) * vz + 0.07 * vx);
                    this.b.set(x + (r - half) * vx + 0.07 * vz, 0, z + (r - half) * vz - 0.07 * vx);
                    this.tooth.set(x + (r - 0.24) * vx, 0, z + (r - 0.24) * vz);
                    this.batch.tri(this.a, this.b, this.tooth, j / 16 < p ? GOLD : hue, 0.96, 0.96, 0.4, UNDER);
                }
        }
        this.drawn++;
    }
    private readonly tooth = new V();
    private line(
        x: number,
        z: number,
        ex: number,
        ez: number,
        w: number,
        col: number,
        p: number,
        pattern: number,
        u = 1,
    ) {
        const dx = ex - x,
            dz = ez - z,
            l = Math.sqrt(dx * dx + dz * dz);
        if (l < 0.0001) return;
        const nx = (w * dz) / l,
            nz = (-w * dx) / l;
        for (let i = 0; i < 2; i++) {
            const cx = i ? ex : x,
                cz = i ? ez : z;
            this.a.set(cx + nx, 0, cz + nz);
            this.b.set(cx - nx, 0, cz - nz);
            this.batch.pair(i, this.a, this.b, col, 1, col, 1, WARNING, i * u, p, pattern);
        }
    }
}
