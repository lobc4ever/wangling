import type { Node } from 'cc';
import { Frame } from './Geometry';
import { HeroPose } from './Water';
import { JOINTS } from './RigData';

/** Extract basis columns after animation blending. The Edge/Wash inverse bind
 * rotation maps authoring axes to (-X,Z,Y), for both the Lite and Full rigs. */
export function readFrame(dst: Frame, node: Node, prop = false) {
    const m = node.worldMatrix;
    dst.origin.set(m.m12, m.m13, m.m14);
    if (prop) {
        dst.right.set(-m.m00, -m.m01, -m.m02);
        dst.up.set(m.m08, m.m09, m.m10);
        dst.forward.set(m.m04, m.m05, m.m06);
    } else {
        dst.right.set(m.m00, m.m01, m.m02);
        dst.up.set(m.m04, m.m05, m.m06);
        dst.forward.set(m.m08, m.m09, m.m10);
    }
    return dst;
}
export type SocketMap = Readonly<Record<string, Node>>;

/** Resolve once on spawn. Supply socket nodes explicitly for baked animations. */
export class HeroBinding {
    readonly pose = new HeroPose();
    private readonly anchors: Node[];
    private readonly edge: Node;
    private readonly sections: Node[] = [];
    constructor(
        private readonly actor: Node,
        sockets?: SocketMap,
    ) {
        const nodes = new Map<string, Node>();
        actor.walk((child) => {
            nodes.set(child.name, child);
        });
        const find = (key: string) => sockets?.[key] ?? nodes.get(key) ?? nodes.get(key.replace('.', ''));
        const required = (key: string) => {
            const n = find(key);
            if (!n) throw Error('SJ08 VFX requires socket ' + key);
            return n;
        };
        this.anchors = JOINTS.map(required);
        this.edge = required('Edge');
        for (let i = 0; i < 26; i++) {
            const node = find('Wash.' + (i < 10 ? '0' : '') + i);
            if (!node) break;
            this.sections.push(node);
        }
        this.pose.washCount = this.sections.length;
    }
    sample() {
        const p = this.pose;
        readFrame(p.root, this.actor);
        // Root axes drive world-space facing, speed and skill radii. Joint
        // and prop matrices below must retain actor scale for bind-space
        // offsets, including the animated collapse of inactive Wash bones.
        p.root.right.unit();
        p.root.up.unit();
        p.root.forward.unit();
        for (let i = 0; i < this.anchors.length; i++) readFrame(p.joints[i], this.anchors[i]);
        readFrame(p.edge, this.edge, true);
        for (let i = 0; i < this.sections.length; i++) readFrame(p.wash[i], this.sections[i], true);
        return p;
    }
}
