import { Batch, Frame, Quality, View } from './Geometry';
import { HeroPose, Water, MAX_PARCELS } from './Water';
import { Slash, Crescent } from './Slash';
import { LaneLayout, Warden } from './Warden';
import { Tell, Warnings, EnemyTells } from './Warnings';

export function selectQuality(preference: Quality, webGL1: boolean, reduced = false): Quality {
    if (preference === 'off') return 'off';
    if (webGL1 || reduced) return 'low';
    return preference;
}
export interface HeroState {
    pose: HeroPose;
    clip: string;
    elapsedMs: number;
    speed: number;
}
export interface WardenState {
    root: Frame;
    clip: string;
    elapsedMs: number;
    layout?: Readonly<LaneLayout>;
    /** Opt-in demo indicators. Do not enable with actual battle warnings. */
    guides?: boolean;
    /** bit 0 suppresses left, bit 1 suppresses right after an interrupt. */
    disabledSides?: number;
    sockets?: readonly import('./Geometry').V[];
}
export interface DrawFrame {
    /** Monotonic, pausable battle clock. All timestamps and clip positions in ms. */
    ms: number;
    hero?: HeroState | null;
    warden?: WardenState | null;
    crescent?: Crescent | null;
    enemies?: readonly EnemyTells[];
    warnings?: readonly Tell[];
}
/** One instance per battle camera. Does not own any combat timers or apply hits. */
export class InkSystem {
    readonly view = new View();
    readonly geometry = new Batch(28672);
    readonly field = new Batch(4 * MAX_PARCELS, 6 * MAX_PARCELS);
    readonly warnings = new Warnings(this.geometry, this.view);
    readonly warden = new Warden(this.geometry, this.view);
    readonly water = new Water(this.field, this.geometry, this.view);
    readonly slash = new Slash(this.geometry, this.water, this.view);
    quality: Quality = 'high';
    reset() {
        this.geometry.reset();
        this.warnings.reset();
        this.water.reset();
        this.warden.eventMask = this.slash.beat = 0;
    }
    draw(f: DrawFrame) {
        if (!Number.isFinite(f.ms)) throw Error('Invalid battle time');
        const g = this.geometry,
            q = this.quality,
            w = this.warnings,
            h = f.hero,
            b = f.warden;
        g.reset();
        w.reset();
        this.warden.eventMask = this.slash.beat = 0;
        if (f.enemies) w.enemies(f.enemies, f.ms);
        if (f.warnings) for (let i = 0; i < f.warnings.length; i++) w.add(f.warnings[i], f.ms, i);
        if (b?.guides) this.warden.guides(b.clip, b.elapsedMs, f.ms, b.root, w, b.layout, b.disabledSides);
        if (h) {
            this.water.begin(h.pose, f.ms, h.clip, h.elapsedMs, h.speed, q);
            this.slash.hero(h.pose, h.clip, h.elapsedMs, q);
            this.water.emit();
        } else this.water.reset();
        if (f.crescent) this.slash.crescent(f.crescent, q);
        if (b) this.warden.draw(b.clip, b.elapsedMs, b.root, q, b.layout, b.disabledSides, b.sockets);
        w.flush(f.ms);
    }
}
