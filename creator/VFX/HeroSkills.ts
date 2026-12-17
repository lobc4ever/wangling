import {
    Batch, View, Frame, V, Point, Quality, identity, INK, PAPER, PI, TAU, BRUSH, BEAD, MIST,
    clamp, smooth, hash, pulse,
} from './Geometry';
import type { Crescent, Slash } from './Slash';

const { sin, cos, max, min } = Math;
const GILT = 0xe6b761, RUST = 0xaf3926;

/** Structural subset of battle.Effect. For linear hits radius is reach and amount is half-width. */
export interface SkillEffect {
    kind: string;
    at: number;
    pos: Point;
    angle: number;
    radius: number;
    amount?: number;
    degrees?: number;
    from?: Point;
    hold?: number;
    beat?: number;
    contacts?: readonly {pos: Point}[];
}
export type ShockImpact = (at: number, freezeMs: number, shakeMetres: number) => void;

/** Analytic timelines. All positions except the charging vortex are locked to the cast.
 * No emitter timer, engine objects, materials or particle allocation per draw. */
export class HeroSkills {
    private readonly a = new V();
    private readonly b = new V();
    private readonly p = new V();
    private readonly crescent: Crescent = {root: new Frame(), elapsedMs: 0, radius: 0};
    private lod = 0;
    private lastShock = -Infinity;

    constructor(private readonly g: Batch, private readonly view: View, private readonly slash: Slash) {}

    reset() {
        this.lastShock = -Infinity;
    }
    private detail(q: Quality) {
        return q === 'high' ? 3 : q === 'medium' ? 2 : q === 'low' ? 1 : 0;
    }
    draw(ms: number, q: Quality, effects: readonly SkillEffect[] | undefined, charging: number | null | undefined,
        hero: Frame | undefined, onImpact: ShockImpact | undefined, limit: number) {
        this.g.frame = identity;
        const detail = this.detail(q);
        if (hero && charging != null && ms >= charging && limit - this.g.vertices > 1100) {
            this.lod = detail;
            this.gather(hero.origin, ms - charging);
        }
        if (!effects) return;
        // Newest casts first. Leave room for danger boundaries even in a 64-tell stress scene.
        for (let i = effects.length - 1; i >= 0; --i) {
            const e = effects[i], t = ms - e.at, r = e.radius, o = e.pos;
            if (!(t >= 0 && t < 650 && r > 0) || !Number.isFinite(o.x + o.z + r + e.angle)) continue;
            if (e.kind === 'shock' && t >= 112 && onImpact && e.at > this.lastShock) {
                this.lastShock = e.at;
                onImpact(e.at + 112, 32, .085);
            }
            const free = limit - this.g.vertices;
            if (free < 400) continue;
            this.lod = free >= 3600 ? detail : free >= 1600 ? min(1, detail) : 0;
            switch (e.kind) {
                case 'auto':
                    if (e.beat === 2 && e.contacts && t < 195 && this.lod) {
                        for (let j = 0; j < min(4, e.contacts.length); ++j)
                            this.spray(e.contacts[j].pos, .84, 1.12, t/195, 7*this.lod, true);
                    }
                    break;
                case 'return':
                case 'crescent': {
                    const c = this.crescent;
                    c.root.set(o.x, 0, o.z, PI/2 - e.angle);
                    c.radius = r;
                    c.reverse = e.kind === 'return';
                    c.degrees = e.degrees;
                    c.elapsedMs = t;
                    c.holdMs = e.hold;
                    c.durationMs = c.reverse ? 295 : 350;
                    this.slash.crescent(c, this.lod === detail ? q : this.lod ? 'low' : 'off');
                    break;
                }
                case 'shock':
                case 'echo':
                case 'charge':
                    this.wave(o, r, t, e.kind);
                    break;
                case 'fracture':
                case 'blade':
                    if (t < 405) this.split(o, e.angle, r, e.amount ?? .65, t / 405);
                    break;
                case 'execute':
                    if (t < 430) this.execute(o, e.from, t);
                    break;
            }
        }
    }

    /** Radial strips are drawn wet first, then a much thinner lit ridge. */
    private rim(o: Point, radius: number, width: number, height: number, rise: number,
        start: number, arc: number, opacity: number, seed: number, edge: number) {
        const n = Math.ceil((40 + 18 * this.lod) * Math.abs(arc) / TAU);
        for (let k = 0; k < 2; ++k) {
            for (let i = 0; i <= n; ++i) {
                const u = i/n, a = start + u*arc, x = cos(a), z = sin(a);
                const feather = Math.abs(arc) < TAU ? sin(PI*u)**.55 : 1;
                const weight = feather * (.81 + .16*sin(5*a + seed) + .12*sin(13*a) + .09*cos(29*a+seed));
                const w = width * weight * (this.lod ? 1 : .51), y = height + u*rise;
                const outer = radius + w * (k ? 0 : .25);
                const inner = radius - w * (k ? .25 : 1.4);
                this.a.set(o.x + x*inner, y + w * (k ? .05 : .38), o.z + z*inner);
                this.b.set(o.x + x*outer, y + w * (k ? .18 : 0), o.z + z*outer);
                const wash = !k && !this.lod;
                this.g.pair(i, this.a, this.b, k ? edge : INK, wash ? .06*opacity : opacity,
                    k ? PAPER : INK, wash ? .8*opacity : opacity,
                    !k && this.lod ? BRUSH : 0, u, seed);
            }
        }
    }
    private gather(o: Point, ms: number) {
        const progress = clamp(ms / 820), full = progress === 1;
        const beat = full ? (.5 + .5*cos((ms-820)*.022)) : 0;
        const spin = ms*.006 + 1.5*progress;
        for (let k=0; k < (this.lod ? 3 : 2); ++k) {
            this.rim(o, 1.67 - .88*progress + k*.12 + beat*.13, .17 + progress*.14, .05,
                .28 + .66*progress, spin + k*2.24, 2.83, .68 + beat*.26, k, full ? GILT : 0x999886);
        }
        if (full) this.rim(o, 1.48-.42*beat, .25, .1, 0, spin, TAU, .28+.66*beat, 5, GILT);
        for (let j=0; j<12*this.lod; ++j) {
            const age = (ms/610 + hash(j)) % 1;
            const a = j*2.4 + age*1.86;
            const r = 2.8-2.19*age;
            this.p.set(o.x+r*cos(a), .04 + age*age*1.18, o.z+r*sin(a));
            this.g.sprite(this.p,this.view.right,this.view.up,.095,.031,a,full ? GILT : INK,sin(age*PI),BEAD);
        }
    }
    private wave(o: Point, r: number, ms: number, kind: 'charge'|'shock'|'echo') {
        const shock = kind === 'shock', echo = kind === 'echo';
        const wind = shock ? 112 : echo ? 0 : 64;
        const end = shock ? 640 : echo ? 446 : 405;
        if (ms >= end) return;
        if (ms < wind) {
            const h = ms/wind, rad = 2.22-1.8*smooth(h);
            for (let j=0; j < 3; ++j)
                this.rim(o, rad+j*.13, .39, .05, .51, j*TAU/3 + 2.6*h, 2.38, .65+.33*h, j, GILT);
            return;
        }
        const u = (ms-wind)/(end-wind);
        const advance = 1 - (1-clamp(u/(echo ? .72 : .65)))**2;
        const radius = .46 + (r-.46)*advance;
        const fade = 1 - smooth(u,.68,1);
        const height = shock || echo ? .065 : .48 + .22*sin(PI*u);
        const tone = echo ? 0xa1b8b3 : GILT;
        if (shock && this.lod) this.cracks(o,r,u,fade);
        this.rim(o,radius,echo ? .38 : shock ? .71 : .55,height,0,0,TAU,fade,2,tone);
        if (this.lod && !echo) {
            for (let i=0; i<3; ++i) {
                const start = i * TAU/3 + u*(shock ? .81 : 5.1);
                this.rim(o, radius*.84, .36, height+.09, shock ? .16 : .46,
                    start, 1.83, fade*.83, i, i === 0 ? RUST : tone);
            }
        }
        if (shock && this.lod) {
            const crest = pulse(u,0,.21,.36,.93);
            if (crest > 0) {
                for (let i=0; i < 5*this.lod; ++i) {
                    const angle = i*2.39996 + .21;
                    const stretch = crest * (.64 + 2.26*hash(i+17));
                    this.plume(o, angle, radius*(.77+.2*hash(i)), stretch, fade, i);
                }
            }
        }
        if (!echo && this.lod) this.spray(o, height, r, u, 31*this.lod, false);
        if (u < .41) this.flash(o,1.1,2.64*(1-u),1-smooth(u,0,.41), .16+u);
    }

    private cracks(o: Point, r: number, age: number, fade: number) {
        const lead = clamp(age*3.9);
        for (let j=0; j<4*this.lod; ++j) {
            const angle = j*2.4+.36, x = cos(angle), z = sin(angle);
            const length = r*(.68 + .31*hash(j+1));
            for (let i=0; i<=10; ++i) {
                const u = min(lead, i*.1), seed = j*13;
                const d = u*length;
                const zig = .41*(hash(seed+i)-.5)*min(1,u*6);
                const w = (.032+.067*hash(seed+2*i))*(1-u);
                this.a.set(o.x+x*d-z*zig, .019, o.z+z*d+x*zig);
                this.b.copy(this.a).shift(-z*w,0,x*w);
                this.g.pair(i,this.a,this.b,INK,fade,j%3 ? INK : RUST,fade*.76);
                if (u === lead) break;
            }
        }
    }
    private plume(o: Point, angle: number, r: number, height: number, fade: number, seed: number) {
        const x = cos(angle), z = sin(angle);
        // A curled, leaning strip with a dry inner seam. Root stays on the wave.
        for (let k=0; k<2; ++k) {
            for (let i=0; i<=8; ++i) {
                const v=i/8, bend = v*v*.43 + .11*sin(6*v+seed);
                const d=r + v*(.32 + .4*hash(seed));
                const w=(1-v)**.72 * (.28+.4*hash(seed+2));
                const y=.045 + height*v;
                const drift = bend - (k ? .27 : .58)*w;
                this.a.set(o.x+x*d-z*drift,y,o.z+z*d+x*drift);
                const breadth = w * (k ? .23 : 1);
                this.b.copy(this.a).shift(-z*breadth,.021,x*breadth);
                this.g.pair(i,this.a,this.b,k ? PAPER : INK,fade,k ? GILT : INK,fade*.78,k ? 0 : BRUSH,v,seed);
            }
        }
        if (this.lod >= 2) {
            this.p.set(o.x+x*r,.31*height,o.z+z*r);
            this.g.sprite(this.p,this.view.right,this.view.up,.72,.63*height,0,INK,.64*fade,MIST,.47,seed);
        }
    }

    /** Ballistic, deterministic splatter. The third beat originates at real contact positions. */
    private spray(o: Point, y: number, r: number, t: number, n: number, sparks: boolean) {
        const alpha = 1-smooth(t,.43,1);
        for (let i=0; i<n; ++i) {
            const a = i*2.39996;
            const d = r*(.28+.81*hash(i+41))*(1-(1-t)**3);
            const rise = (sparks ? .87 : 1.93) * hash(i+7);
            this.p.set(o.x+cos(a)*d,max(.04,y+4*t*(rise-t*(rise+.16))),o.z+sin(a)*d);
            const w = .021 + .092*hash(i)**2;
            const colour = i%5===0 ? RUST : i%4===0 ? PAPER : sparks || i%3===0 ? GILT : INK;
            const tilt = Math.atan2(-sin(a)*this.view.forward.z-cos(a)*this.view.forward.x,
                cos(a)*this.view.right.x+sin(a)*this.view.right.z);
            this.g.sprite(this.p,this.view.right,this.view.up,w*(sparks ? 3 : 2),w*.57,tilt,colour,alpha,BEAD);
        }
    }
    private split(o: Point, angle: number, reach: number, half: number, u: number) {
        const x=cos(angle), z=sin(angle);
        const lead = 1-(1-clamp(u*1.63))**2, fade = 1-smooth(u,.56,1);
        for (let k=0; k<(this.lod ? 4 : 2); ++k) {
            const lip = k===1;
            const side = k<2 ? 0 : k===2 ? 1 : -1;
            for (let i=0; i<=24; ++i) {
                const s=i/24, d=reach*s*lead;
                const w=half * (side ? .18 : lip ? .12 : .68) * (.31 + .69*sin(PI*s)**.38);
                const offset = half*(side*.73 + .34*(hash(i)-.5));
                const y = .038 + (side ? 0 : .32*hash(i+1)*s);
                this.a.set(o.x+x*d-z*(offset-w),y,o.z+z*d+x*(offset-w));
                this.b.copy(this.a).shift(-2*z*w,0,2*x*w);
                this.g.pair(i,this.a,this.b,lip ? PAPER : INK,fade,lip ? GILT : INK,fade,
                    !lip && this.lod ? BRUSH : 0, s, k);
            }
        }
        if (this.lod) this.plume(o, angle, lead*reach, 1.6*sin(PI*u), fade, 6);
    }
    private execute(o: Point, from: Point | undefined, t: number) {
        if (from && t < 285) {
            const h = smooth(t,0,68), fade = 1-smooth(t,68,285);
            const dx=o.x-from.x, dz=o.z-from.z;
            const len = Math.hypot(dx,dz) || 1;
            for (let i=0; i<=16; ++i) {
                const u = i/16, w=.56*sin(PI*u)**.51;
                this.a.set(from.x+dx*h*u, .54+.33*sin(u*PI), from.z+dz*h*u);
                this.b.copy(this.a).shift(w*dz/len, w, -w*dx/len);
                this.g.pair(i,this.a,this.b,INK,fade,INK,fade,this.lod ? BRUSH : 0,u,9);
                if (this.lod && !(i%4) && i<16) {
                    const opacity=fade*(.38+.58*u);
                    this.g.sprite(this.a,this.view.right,this.view.up,.55,.96,-.24,INK,opacity,MIST,u,i);
                    this.a.y+=.56;
                    this.g.sprite(this.a,this.view.right,this.view.up,.36,.13,0,INK,opacity,BEAD);
                }
            }
        }
        if (t < 38) return;
        const v=(t-38)/392;
        this.flash(o,.9, .53+1.47*smooth(v,0,.22),1-smooth(v,.33,1),.69);
        if (this.lod) this.spray(o,.86,2.18,v,19*this.lod,true);
    }
    private flash(o: Point, y: number, size: number, alpha: number, angle: number) {
        this.p.set(o.x,y,o.z);
        for (let k=0; k<2; ++k) {
            const a=angle + k*1.62;
            for (let j=0; j<2; ++j) {
                for (let i=0; i<=10; ++i) {
                    const u=i/10, d=(2*u-1)*size;
                    const w=(j ? .078 : .24)*sin(PI*u)**1.6*(.73+.43*hash(i+6*k));
                    this.a.copy(this.p).add(this.view.right,cos(a)*d+sin(a)*w).add(this.view.up,sin(a)*d-cos(a)*w);
                    this.b.copy(this.a).add(this.view.right,-2*sin(a)*w).add(this.view.up,2*cos(a)*w);
                    this.g.pair(i,this.a,this.b,j ? PAPER : INK,alpha,j ? (k ? GILT : PAPER) : RUST,alpha,
                        !j && this.lod ? BRUSH : 0,u,k);
                }
            }
        }
    }
}
