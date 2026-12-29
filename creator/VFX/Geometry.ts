/** Metres, Y up, local +Z forward and +X actor-left. No engine imports in the simulation. */
export type Quality = 'high' | 'medium' | 'low' | 'off';
export type Point = { x: number; z: number };
export const PI = Math.PI,
    TAU = 2 * PI;
export const clamp = (t: number, lo = 0, hi = 1) => (t < lo ? lo : t > hi ? hi : t);
export const fract = (v: number) => v - Math.floor(v);
export const hash = (i: number) => fract(Math.sin(i * 173.574 + 34.718) * 13284.743);
export function smooth(t: number, lo = 0, hi = 1) {
    t = clamp((t - lo) / (hi - lo));
    return t * t * (3 - 2 * t);
}
export const pulse = (t: number, start: number, rise: number, fall: number, end: number) =>
    smooth(t, start, rise) * (1 - smooth(t, fall, end));

export class V {
    constructor(
        public x = 0,
        public y = 0,
        public z = 0,
    ) {}
    set(x: number, y: number, z: number) {
        this.x = x;
        this.y = y;
        this.z = z;
        return this;
    }
    copy(a: V) {
        return this.set(a.x, a.y, a.z);
    }
    shift(x: number, y: number, z: number) {
        this.x += x;
        this.y += y;
        this.z += z;
        return this;
    }
    add(a: V, k = 1) {
        return this.shift(a.x * k, a.y * k, a.z * k);
    }
    mix(a: V, b: V, t: number) {
        return this.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
    }
    times(k: number) {
        this.x *= k;
        this.y *= k;
        this.z *= k;
        return this;
    }
    dot(a: V) {
        return this.x * a.x + this.y * a.y + this.z * a.z;
    }
    length() {
        return Math.sqrt(this.dot(this));
    }
    unit() {
        return this.times(1 / (this.length() || 1));
    }
    load(data: Float32Array, i: number) {
        return this.set(data[i], data[i + 1], data[i + 2]);
    }
    save(data: Float32Array, i: number) {
        data[i] = this.x;
        data[i + 1] = this.y;
        data[i + 2] = this.z;
    }
}
export class Frame {
    readonly origin = new V();
    readonly right = new V(1, 0, 0);
    readonly up = new V(0, 1, 0);
    readonly forward = new V(0, 0, 1);
    set(x = 0, y = 0, z = 0, yaw = 0) {
        const c = Math.cos(yaw),
            s = Math.sin(yaw);
        this.origin.set(x, y, z);
        this.right.set(c, 0, -s);
        this.up.set(0, 1, 0);
        this.forward.set(s, 0, c);
        return this;
    }
    axis(out: V, x: number, y: number, z: number) {
        return out.set(0, 0, 0).add(this.right, x).add(this.up, y).add(this.forward, z);
    }
    point(out: V, x: number, y: number, z: number) {
        return this.axis(out, x, y, z).add(this.origin);
    }
    localAxis(out: V, v: V) {
        return out.set(this.right.dot(v), this.up.dot(v), this.forward.dot(v));
    }
}
export class View extends Frame {
    /** Half vertical span of the orthographic camera, and metres per 640-design pixel. */
    halfHeight = 640 / 48;
    get pixel() {
        return this.halfHeight / 320;
    }
    /** tan(vertical FOV / 2), or zero for the orthographic camera. */
    perspective = 0;
    groundPixel(x: number, z: number) {
        if (!this.perspective) return this.pixel;
        const o = this.origin, d = this.forward;
        const depth = (o.x-x)*d.x + o.y*d.y + (o.z-z)*d.z;
        return Math.max(.01, depth) * this.perspective / 320;
    }
    angle(yaw: number, elevation: number) {
        const s = Math.sin(yaw),
            c = Math.cos(yaw),
            u = Math.sin(elevation),
            v = Math.cos(elevation);
        this.right.set(c, 0, -s);
        this.up.set(-s * u, v, -c * u);
        this.forward.set(s * v, u, c * v);
        return this;
    }
}
export const identity = new Frame();
export const INK = 0x0a1720,
    PAPER = 0xfffcea;
export const FLAT = 0,
    WARNING = 1,
    BRUSH = 2,
    MIST = 3,
    BEAD = 4,
    UNDER = 5,
    FLOW = 6;

/** Fixed capacity SOA. One strip emits two vertices per knot, six indices per span.
 *  In the colour pass the 'normal' stream carries kind and two paint parameters.
 *  In the water pass it is the cropped field coordinate and height above the floor.
 */
export class Batch {
    readonly positions: Float32Array;
    readonly normals: Float32Array;
    readonly uvs: Float32Array;
    readonly colors: Float32Array;
    readonly indices16: Uint16Array;
    vertices = 0;
    elements = 0;
    frame = identity;
    private readonly p = new V();
    constructor(
        readonly capacity: number,
        maxIndices = capacity * 3,
    ) {
        if (capacity > 65535) throw Error('16-bit VFX batch overflow');
        this.positions = new Float32Array(3 * capacity);
        this.normals = new Float32Array(3 * capacity);
        this.uvs = new Float32Array(2 * capacity);
        this.colors = new Float32Array(4 * capacity);
        this.indices16 = new Uint16Array(maxIndices);
    }
    reset() {
        this.vertices = 0;
        this.elements = 0;
        this.frame = identity;
    }
    get triangles() {
        return this.elements / 3;
    }
    get bytes() {
        return (
            this.positions.byteLength +
            this.normals.byteLength +
            this.uvs.byteLength +
            this.colors.byteLength +
            this.indices16.byteLength
        );
    }
    raw(
        x: number,
        y: number,
        z: number,
        nx: number,
        ny: number,
        nz: number,
        u: number,
        v: number,
        r: number,
        g: number,
        b: number,
        a: number,
    ) {
        const i = this.vertices++;
        if (i >= this.capacity) throw Error('VFX vertex limit ' + this.capacity);
        const p = 3 * i,
            c = 4 * i;
        this.positions[p] = x;
        this.positions[p + 1] = y;
        this.positions[p + 2] = z;
        this.normals[p] = nx;
        this.normals[p + 1] = ny;
        this.normals[p + 2] = nz;
        this.uvs[i * 2] = u;
        this.uvs[i * 2 + 1] = v;
        this.colors[c] = r;
        this.colors[c + 1] = g;
        this.colors[c + 2] = b;
        this.colors[c + 3] = a;
    }
    span() {
        const a = this.vertices - 4,
            i = this.elements,
            idx = this.indices16;
        if (i + 6 > idx.length) throw Error('VFX span limit');
        idx[i] = a;
        idx[i + 1] = a + 1;
        idx[i + 2] = a + 2;
        idx[i + 3] = a + 2;
        idx[i + 4] = a + 1;
        idx[i + 5] = a + 3;
        this.elements += 6;
    }
    // Store fractional arguments once per strip knot / quad. Short emitters
    // keep V8 from boxing each colour, alpha and UV across non-inlined calls.
    private readonly brush = new Float64Array(5);
    pair(i: number, p: V, q: V, c: number, a: number, d = c, b = a, kind = FLAT, u = 0, k = 0, l = 0) {
        const t = this.brush;
        t[0] = a;
        t[1] = b;
        t[2] = u;
        t[3] = k;
        t[4] = l;
        this.writePair(p, q, c, d, kind);
        if (i) this.span();
    }
    private writePair(p: V, q: V, c: number, d: number, kind: number) {
        const t = this.brush;
        for (let j = 0; j < 2; j++) {
            const v = j ? q : p,
                col = j ? d : c;
            const pos = this.frame === identity ? v : this.frame.point(this.p, v.x, v.y, v.z);
            this.raw(
                pos.x,
                pos.y,
                pos.z,
                kind,
                t[3],
                t[4],
                t[2],
                j ? 1 : -1,
                (col >> 16) / 255,
                ((col >> 8) & 255) / 255,
                (col & 255) / 255,
                clamp(t[j]),
            );
        }
    }
    tri(p: V, q: V, r: V, col: number, a: number, b = a, c = a, kind = FLAT) {
        const t = this.brush;
        t[0] = a;
        t[1] = b;
        t[2] = c;
        this.writeTriangle(p, q, r, col, kind);
    }
    private writeTriangle(p: V, q: V, r: V, col: number, kind: number) {
        const first = this.vertices,
            i = this.elements;
        for (let j = 0; j < 3; j++) {
            const v = j === 0 ? p : j === 1 ? q : r;
            const pos = this.frame === identity ? v : this.frame.point(this.p, v.x, v.y, v.z);
            this.raw(
                pos.x,
                pos.y,
                pos.z,
                kind,
                0,
                0,
                0,
                0,
                (col >> 16) / 255,
                ((col >> 8) & 255) / 255,
                (col & 255) / 255,
                clamp(this.brush[j]),
            );
        }
        if (i + 3 > this.indices16.length) throw Error('VFX triangle limit');
        this.indices16[i] = first;
        this.indices16[i + 1] = first + 1;
        this.indices16[i + 2] = first + 2;
        this.elements += 3;
    }
    /** A camera-facing quad. Both basis vectors must be expressed in the batch frame. */
    sprite(
        p: V,
        right: V,
        up: V,
        rx: number,
        ry: number,
        angle: number,
        col: number,
        a: number,
        kind: number,
        k = 0,
        l = 0,
    ) {
        const t = this.quad;
        t[0] = rx;
        t[1] = ry;
        t[2] = angle;
        t[3] = a;
        t[4] = k;
        t[5] = l;
        this.writeSprite(p, right, up, col, kind);
    }
    private readonly quad = new Float64Array(6);
    private writeSprite(p: V, right: V, up: V, col: number, kind: number) {
        const t = this.quad,
            rx = t[0],
            ry = t[1],
            angle = t[2],
            a = t[3],
            k = t[4],
            l = t[5];
        const s = Math.sin(angle),
            c = Math.cos(angle);
        for (let i = 0; i < 4; i++) {
            const x = i & 2 ? 1 : -1,
                y = i & 1 ? 1 : -1;
            this.tmp
                .copy(p)
                .add(right, rx * x * c - ry * y * s)
                .add(up, rx * x * s + ry * y * c);
            const v = this.tmp,
                q = this.frame === identity ? v : this.frame.point(this.p, v.x, v.y, v.z);
            this.raw(
                q.x,
                q.y,
                q.z,
                kind,
                k,
                l,
                x,
                y,
                (col >> 16) / 255,
                ((col >> 8) & 255) / 255,
                (col & 255) / 255,
                clamp(a),
            );
        }
        this.span();
    }
    private readonly tmp = new V();
}
