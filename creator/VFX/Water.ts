import { Batch, Frame, V, View, Quality } from './Geometry';
import { JOINTS, PROFILE } from './RigData';
import { InkFlow } from './Flow';

export const FIELD_METRES = 7.2;
// Only the slash uses the density field (at most 162 samples × 4 lanes).
export const MAX_PARCELS = 648;
const hip = JOINTS.indexOf('Pelvis'),
    chest = JOINTS.indexOf('Chest'),
    palm = JOINTS.indexOf('Hand.L');
const leftFoot = JOINTS.indexOf('Foot.L'),
    rightFoot = JOINTS.indexOf('Foot.R');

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

/** Feed the world-space current and keep the original slash droplets in
 * their own cropped field. The body no longer contributes to its density. */
export class Water {
    private readonly flow: InkFlow;
    private readonly origin = new V();
    private readonly tmp = new V();
    private floorY = 0;
    get count() {
        return this.batch.vertices / 4;
    }
    constructor(
        readonly batch: Batch,
        ink: Batch,
        private readonly view: View,
    ) {
        this.flow = new InkFlow(ink, view);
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
        this.flow.reset();
        this.batch.reset();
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
        this.batch.reset();
        if (q === 'off') {
            this.flow.reset();
            return;
        }
        const p = this.flow.pose,
            { root, joints, edge } = pose;
        this.floorY = root.origin.y;
        this.origin.copy(root.origin).shift(0, 0.9, 0);
        p.yaw = Math.atan2(root.forward.x, root.forward.z);
        p.waist.copy(joints[hip].origin);
        p.chest.copy(joints[chest].origin);
        p.palm.copy(joints[palm].origin);
        p.leftFoot.copy(joints[leftFoot].origin);
        p.rightFoot.copy(joints[rightFoot].origin);
        p.bladeSide.copy(edge.right).unit();
        edgeAt(this.tmp, 0);
        edge.point(p.grip, this.tmp.x, this.tmp.y, this.tmp.z);
        edgeAt(this.tmp, 1);
        edge.point(p.tip, this.tmp.x, this.tmp.y, this.tmp.z);
        this.flow.draw(ms, clip, elapsedMs, speed, q, this.floorY, chargeAt);
    }
    /** Stretch a slash droplet along its projected tangent. The static UVs
     * and index buffer remain valid across all quality changes. */
    put(
        p: V,
        dir: V,
        radius: number,
        amount: number,
        pigment: number,
        highlight: number,
        age: number,
        stretch: number,
    ) {
        const g = this.batch,
            { right, up } = this.view;
        if (this.count >= MAX_PARCELS) throw Error('SJ08 parcel pool exhausted');
        const vx = dir.dot(right),
            vy = dir.dot(up);
        const scale = stretch / Math.sqrt(0.0001 + vx * vx + vy * vy);
        const base = this.tmp.copy(p).add(this.origin, -1);
        const y = Math.max(this.floorY + 0.024, p.y);
        base.y = y - this.origin.y;
        const bx = base.dot(right),
            by = base.dot(up);
        for (let j = 0; j < 4; j++) {
            const u = j & 2 ? 1 : -1,
                v = j & 1 ? 1 : -1;
            const dot = (vx * u + vy * v) * scale;
            const dx = (u + dot * vx) * radius,
                dy = (v + dot * vy) * radius;
            const height = y + right.y * dx + up.y * dy;
            const i = g.vertices++,
                dst = i * 3,
                colour = i * 4;
            g.positions[dst] = p.x + right.x * dx + up.x * dy;
            g.positions[dst + 1] = height;
            g.positions[dst + 2] = p.z + right.z * dx + up.z * dy;
            g.normals[dst] = 0.5 + (bx + dx) / FIELD_METRES;
            g.normals[dst + 1] = 0.5 + (by + dy) / FIELD_METRES;
            g.normals[dst + 2] = height - this.floorY;
            g.colors[colour] = amount;
            g.colors[colour + 1] = pigment;
            g.colors[colour + 2] = highlight;
            g.colors[colour + 3] = age;
        }
        g.elements += 6;
    }
}
