import {
    _decorator,
    Camera,
    Color,
    Component,
    director,
    Director,
    EffectAsset,
    gfx,
    Layers,
    Material,
    Mesh,
    MeshRenderer,
    Node,
    RenderTexture,
    utils,
    Vec4,
} from 'cc';
import { Batch, Quality } from './Geometry';
import { readFrame } from './Binding';
import { InkSystem, DrawFrame, selectQuality } from './System';
import { FIELD_METRES } from './Water';

const { ccclass, property } = _decorator;
const DRAW = 0,
    GATHER = 1,
    WATER = 2,
    DYE = 3;
const SIDE = 384;
const AABB_MIN = { x: -1024, y: -1024, z: -1024 },
    AABB_MAX = { x: 1024, y: 1024, z: 1024 };

/** Prepared views prevent buffer.slice on the 3.8.7 WebGL upload path. The last
 * partial page is padded for upload only. The IA draws the exact index count. */
class Stream {
    readonly mesh: Mesh;
    private disposed = false;
    private readonly pages: ArrayBuffer[][] = [];
    private readonly indexPages: ArrayBuffer[] = [];
    private readonly renderers: MeshRenderer[] = [];
    private uploadTopology: boolean;
    constructor(readonly batch: Batch, private readonly fixedQuads = false) {
        const b = batch;
        this.uploadTopology = fixedQuads;
        this.mesh = utils.MeshUtils.createDynamicMesh(
            0,
            {
                positions: b.positions.subarray(0, 12),
                normals: b.normals.subarray(0, 12),
                uvs: b.uvs.subarray(0, 8),
                colors: b.colors.subarray(0, 16),
                indices16: b.indices16.subarray(0, 6),
                minPos: AABB_MIN,
                maxPos: AABB_MAX,
            },
            undefined,
            { maxSubMeshes: 1, maxSubMeshVertices: b.capacity, maxSubMeshIndices: b.indices16.length },
        );
        for (let t = 0; t < b.capacity; t += 128) {
            const n = Math.min(t + 128, b.capacity);
            this.pages.push([
                bytes(b.positions, n * 3),
                bytes(b.normals, n * 3),
                bytes(b.uvs, n * 2),
                bytes(b.colors, n * 4),
            ]);
        }
        if (!fixedQuads) {
            for (let i = 0; i < b.indices16.length; i += 384)
                this.indexPages.push(bytes(b.indices16, Math.min(i + 384, b.indices16.length)));
        }
    }
    renderer(root: Node, name: string, layer: number, mat: Material) {
        const n = new Node(name);
        n.layer = layer;
        root.addChild(n);
        const mr = n.addComponent(MeshRenderer);
        mr.setSharedMaterial(mat, 0);
        mr.mesh = this.mesh;
        this.renderers.push(mr);
        return mr;
    }
    invalidateTopology() { this.uploadTopology = this.fixedQuads; }
    upload() {
        const b = this.batch;
        if (!b.elements) return;
        const sm = this.mesh.renderingSubMeshes[0],
            buffers = sm.vertexBuffers;
        const sets = this.pages[(b.vertices - 1) >> 7];
        buffers[0].update(sets[0]);
        buffers[1].update(sets[1]);
        buffers[3].update(sets[3]);
        if (!this.fixedQuads) {
            buffers[2].update(sets[2]);
            sm.indexBuffer!.update(this.indexPages[Math.floor((b.elements - 1) / 384)]);
        } else if (this.uploadTopology) {
            buffers[2].update(bytes(b.uvs, b.uvs.length));
            sm.indexBuffer!.update(bytes(b.indices16, b.indices16.length));
            this.uploadTopology = false;
        }
        if (sm.drawInfo) {
            sm.drawInfo.indexCount = b.elements;
            sm.drawInfo.vertexCount = b.vertices;
        }
        for (let i = 0; i < this.renderers.length; i++) {
            const mr = this.renderers[i];
            if (!mr.enabled) continue;
            const ia = mr.model!.subModels[0].inputAssembler;
            ia.indexCount = b.elements;
            ia.vertexCount = b.vertices;
        }
    }
    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        for (const mr of this.renderers) {
            mr.enabled = false;
            mr.mesh = null;
            mr.setSharedMaterial(null, 0);
        }
        this.mesh.destroy();
    }
}
// 3.8.7's public gfx.BufferSource declaration omits the Uint8Array view used by
// Mesh.updateSubMesh itself. Keep this WebGL-only type bridge in one place.
function bytes(data: Float32Array | Uint16Array, count: number) {
    return new Uint8Array(data.buffer, data.byteOffset, count * data.BYTES_PER_ELEMENT) as unknown as ArrayBuffer;
}
function activate(mr: MeshRenderer | null, on: boolean) {
    if (mr && mr.enabled !== on) mr.enabled = on;
}
function afterDraw() {
    return new Promise<void>((ok) => director.once(Director.EVENT_AFTER_DRAW, () => ok()));
}

/** World-space VFX for one battle camera. All draws are explicitly driven by the caller. */
@ccclass('YanjinInkVfx')
export class InkVfx extends Component {
    @property(EffectAsset) ink: EffectAsset | null = null;
    readonly system = new InkSystem();
    readonly materials: Material[] = [];
    private main: Camera | null = null;
    private lens: Camera | null = null;
    private rt: RenderTexture | null = null;
    private container: Node | null = null;
    private inkStream!: Stream;
    private splats!: Stream;
    private art!: MeshRenderer;
    private gather: MeshRenderer | null = null;
    private colour: MeshRenderer | null = null;
    private dye!: MeshRenderer;
    private webgl1 = false;
    private preferred: Quality = 'high';
    private reduced = false;
    private restoreBit = 0;
    private warming: Promise<void> | null = null;
    private generation = 0;
    get quality() {
        return this.system.quality;
    }
    get usesField() {
        return this.quality === 'high' || this.quality === 'medium';
    }
    get fallback() {
        return this.webgl1;
    }
    /** Rebind immutable buffers on the first visible frame after resuming. */
    resume() { this.splats?.invalidateTopology(); }
    get drawCalls() {
        return (
            (this.system.geometry.elements ? 1 : 0) + (this.system.field.elements ? (this.usesField ? 2 : 1) : 0)
        );
    }
    get triangles() {
        return this.system.geometry.triangles + this.system.field.triangles * (this.usesField ? 2 : 1);
    }
    initialize(camera: Camera, asset = this.ink, fieldLayer = 1 << 18) {
        if (this.container) throw Error('VFX already initialized. Call shutdown before rebinding.');
        if (!asset) throw Error('Assign assets/VFX/Ink.effect');
        if (
            !Number.isInteger(fieldLayer) ||
            !fieldLayer ||
            fieldLayer & (fieldLayer - 1) ||
            fieldLayer < 0 ||
            fieldLayer > 1 << 19
        )
            throw Error('Use a single reserved user layer in [0,19]');
        if (!(camera.visibility & Layers.Enum.DEFAULT)) throw Error('Battle camera needs DEFAULT visibility');
        this.ink = asset;
        this.main = camera;
        const device = director.root!.device;
        this.webgl1 = device.gfxAPI === gfx.API.WEBGL || device.capabilities.maxTextureSize < SIDE;
        const root = (this.container = new Node('YJ_VFX'));
        this.node.scene!.addChild(root);
        root.active = this.enabledInHierarchy;
        try {
            for (let i = 0; i < 4; i++) {
                if (this.webgl1 && (i === GATHER || i === WATER)) continue;
                const mat = new Material();
                this.materials[i] = mat;
                mat.initialize({ effectAsset: asset, technique: i });
                if (!mat.passes[0].tryCompile() || !mat.passes[0].getShaderVariant())
                    throw Error('VFX shader compile error, technique ' + i);
            }
            this.inkStream = new Stream(this.system.geometry);
            this.splats = new Stream(this.system.field, true);
            const layer = Layers.Enum.DEFAULT;
            this.art = this.inkStream.renderer(root, 'Ink and warnings', layer, this.materials[DRAW]);
            this.dye = this.splats.renderer(root, 'Single-pass dye', layer, this.materials[DYE]);
            if (!this.webgl1) {
                this.restoreBit = camera.visibility & fieldLayer;
                camera.visibility &= ~fieldLayer;
                const lensNode = new Node('Ink density camera');
                root.addChild(lensNode);
                lensNode.setPosition(0, 0, 10);
                const cam = (this.lens = lensNode.addComponent(Camera));
                cam.projection = Camera.ProjectionType.ORTHO;
                cam.orthoHeight = FIELD_METRES * 0.5;
                cam.visibility = fieldLayer;
                cam.priority = camera.priority - 10;
                cam.clearColor = new Color(0, 0, 0, 0);
                cam.clearFlags = Camera.ClearFlag.SOLID_COLOR;
                cam.enabled = false;
                const rt = (this.rt = new RenderTexture());
                rt.reset({ width: SIDE, height: SIDE });
                cam.targetTexture = rt;
                const paint = this.materials[WATER];
                paint.setProperty('fieldMap', rt);
                paint.setProperty('fieldInfo', new Vec4(1 / SIDE, 1 / SIDE, FIELD_METRES / SIDE, 1));
                this.gather = this.splats.renderer(root, 'Density', fieldLayer, this.materials[GATHER]);
                this.colour = this.splats.renderer(root, 'Water', layer, paint);
            }
            this.setQuality(this.preferred, this.reduced);
            this.reset();
        } catch (err) {
            this.shutdown();
            throw err;
        }
        return this;
    }
    setQuality(q: Quality, reduced = false) {
        this.preferred = q;
        this.reduced = reduced;
        this.system.quality = selectQuality(q, this.webgl1, reduced);
        return this.quality;
    }
    /** Call during loading. Optional posed input primes the same CPU emitters
     * without submitting visible geometry. All techniques submit one invisible
     * draw to their real targets, including the one-pass fallback on GL2. */
    prewarm(sample?: DrawFrame) {
        if (!this.container || !this.enabledInHierarchy) throw Error('Initialize and enable before prewarm');
        if (!this.warming) {
            if (sample) this.system.draw(sample);
            this.warming = this.prime(this.generation);
        }
        return this.warming;
    }
    private async prime(epoch: number) {
        const s = this.system;
        s.reset();
        for (const b of [s.geometry, s.field]) {
            for (let i = 0; i < 4; i++) {
                const x = i & 2 ? 0.01 : -0.01,
                    y = i & 1 ? 0.01 : -0.01;
                const uvScale = b === s.field ? 100 : 1;
                b.raw(x, y, 0, 0, 0, 0, x * uvScale, y * uvScale, 0, 0, 0, 0);
            }
            b.span();
        }
        this.submit(!this.webgl1, true);
        await afterDraw();
        if (epoch !== this.generation) return;
        this.reset();
        this.warming = null;
    }
    render(f: DrawFrame) {
        if (!this.main || !this.container) throw Error('VFX not initialized');
        if (this.warming) throw Error('Await prewarm before battle');
        if (!this.enabledInHierarchy) return;
        const s = this.system;
        readFrame(s.view, this.main.node);
        s.view.halfHeight = this.main.orthoHeight;
        s.view.perspective = this.main.projection === Camera.ProjectionType.ORTHO ? 0 :
            Math.tan(this.main.fov * Math.PI / 360) /
            (this.main.fovAxis === Camera.FOVAxis.VERTICAL ? 1 : this.main.camera.aspect);
        s.draw(f);
        this.submit(this.usesField, false);
    }
    private submit(field: boolean, warm: boolean) {
        const s = this.system,
            hasWater = !!s.field.elements,
            active = hasWater && field;
        activate(this.art, !!s.geometry.elements);
        activate(this.gather, active);
        activate(this.colour, active);
        activate(this.dye, hasWater && (!field || warm));
        if (this.lens && this.lens.enabled !== active) this.lens.enabled = active;
        this.inkStream.upload();
        this.splats.upload();
    }
    reset() {
        this.system.reset();
        if (this.container) {
            activate(this.art, false);
            activate(this.gather, false);
            activate(this.colour, false);
            activate(this.dye, false);
            if (this.lens) this.lens.enabled = false;
        }
    }
    protected onDisable() {
        if (this.container) {
            this.reset();
            this.container.active = false;
        }
    }
    protected onEnable() {
        if (this.container) this.container.active = true;
    }
    protected onDestroy() {
        this.shutdown();
    }
    shutdown() {
        this.generation++;
        this.warming = null;
        if (this.main?.isValid) this.main.visibility |= this.restoreBit;
        this.restoreBit = 0;
        if (this.lens?.isValid) {
            this.lens.enabled = false;
            this.lens.targetTexture = null;
        }
        if (this.container?.isValid) {
            this.inkStream?.dispose();
            this.splats?.dispose();
            this.container.active = false;
            this.container.destroy();
        }
        for (const mat of this.materials) mat?.destroy();
        this.materials.length = 0;
        this.rt?.destroy();
        this.container = null;
        this.rt = null;
        this.main = null;
        this.lens = null;
        this.colour = null;
        this.gather = null;
        this.system.reset();
    }
}
