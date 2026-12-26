// All dimensions are metres, +Y up. The opaque, two-sided ink pass uses the
// normal channel for (surface, pigment, variation), not for lighting vectors.
export const Surface = {
  earth: 0, solid: 1, water: 2, cascade: 3, glow: 4, cliff: 5,
  leaf: 6, paving: 7, foam: 8, flag: 9,
} as const;
export type XYZ = [number, number, number];
export const tau = Math.PI * 2;
export const sides = [-1, 1];
export interface Section {
  name: string;
  first: number;
  start: number;
}

type Part = { offset: number; vertices: number; triangles: number };

// YJS1 stores the optional sculpted pieces of the private edition. Their
// vertices are local metres, quantised to 1/512 m. Never sent to a server.
export class StageMesh {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly indices: number[] = [];
  readonly sections: Section[] = [];
  private seed: number;
  private parts = new Map<string, Part>();
  private data?: DataView;

  constructor(seed: number, bytes?: ArrayBuffer) {
    this.seed = seed;
    if (!bytes) return;
    const data = this.data = new DataView(bytes);
    if (data.getUint32(0) !== 0x594a5331) throw Error('Invalid ink geometry');
    let cursor = 4;
    while (cursor < data.byteLength) {
      const length = data.getUint8(cursor++);
      let key = '';
      for (let i = 0; i < length; i++) key += String.fromCharCode(data.getUint8(cursor++));
      const vertices = data.getUint16(cursor, true), triangles = data.getUint16(cursor + 2, true);
      cursor += 4;
      this.parts.set(key, { offset: cursor, vertices, triangles });
      cursor += 7 * vertices + 6 * triangles;
    }
    if (cursor !== data.byteLength) throw Error('Incomplete ink geometry');
  }

  between(low: number, high: number) {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return low + (high - low) * this.seed / 4294967296;
  }

  section(name: string) {
    this.sections.push({ name, first: this.positions.length / 3, start: this.indices.length });
  }

  vertex(x: number, y: number, z: number, tone: number, kind: number, detail = 0) {
    const index = this.positions.length / 3;
    if (index >= 65535) throw Error('Landscape exceeds WebGL 1 vertex budget');
    this.positions.push(x, y, z);
    this.normals.push(kind, tone, detail);
    return index;
  }

  quad(a: number, b: number, c: number, d: number) {
    this.indices.push(a,b,c, a,c,d);
  }

  face(a: XYZ, b: XYZ, c: XYZ, d: XYZ, tone: number, kind: number = Surface.solid) {
    this.quad(this.vertex(...a,tone,kind), this.vertex(...b,tone,kind),
      this.vertex(...c,tone,kind), this.vertex(...d,tone,kind));
  }

  // Join successive cross sections. Rings use matching winding and vertex counts.
  join(low: number, high: number, count: number) {
    for (let i = 0; i < count; i++) {
      const next = (i + 1) % count;
      this.quad(low+i, high+i, high+next, low+next);
    }
  }

  cap(first: number, count: number) {
    for (let j = 2; j < count; j++) this.indices.push(first, first+j-1, first+j);
  }

  // A closed timber or stone block. Vertical grain darkens towards the foot.
  box(x: number, y: number, z: number, w: number, h: number, d: number, tone: number, kind: number = Surface.solid) {
    const i = this.positions.length / 3;
    for (const top of [0,1]) for (const s of sides) for (const t of sides) {
      const light = top ? 1 - s*.08 + t*.04 : .54;
      this.vertex(x+s*w*.5,y+top*h,z+s*t*d*.5,tone*light,kind);
    }
    this.join(i,i+4,4);
    this.quad(i+4,i+5,i+6,i+7);
    this.quad(i+3,i+2,i+1,i);
  }

  // Tapered spar of arbitrary orientation. Construct an orthonormal section
  // even when the beam is vertical.
  beam(a: XYZ, b: XYZ, r: number, end: number, tone: number, count = 5, kind: number = Surface.solid) {
    const dx = b[0]-a[0], dy = b[1]-a[1], dz = b[2]-a[2];
    const len = Math.hypot(dx,dy,dz), horiz = Math.hypot(dx,dz);
    const ux = horiz ? dz/horiz : 1, uz = horiz ? -dx/horiz : 0;
    const vx = dy*uz/len, vy = (dz*ux-dx*uz)/len, vz = -dy*ux/len;
    const start = this.positions.length / 3;
    for (const p of [a,b]) for (let j=0; j<count; j++) {
      const u = Math.cos(j*tau/count), v = Math.sin(j*tau/count);
      const x = ux*u + vx*v, y = vy*v, z = uz*u + vz*v;
      const radius = p===a ? r : end;
      this.vertex(p[0]+x*radius,p[1]+y*radius,p[2]+z*radius,tone*(.82-.26*x+.26*y+.12*z),kind);
    }
    this.join(start,start+count,count);
    this.cap(start,count);
    this.cap(start+count,count);
  }

  place(key: string, x: number, y: number, z: number, sx: number, sy = sx, sz = sx) {
    const data = this.data;
    if (!data) return false;
    const part = this.parts.get(key);
    if (!part) throw Error('Missing ink geometry ' + key);
    let offset = part.offset;
    const base = this.positions.length / 3;
    for (let i=0; i<part.vertices; i++, offset+=7) {
      const px = data.getInt16(offset,true)/512, py = data.getInt16(offset+2,true)/512;
      const pz = data.getInt16(offset+4,true)/512, ink = data.getUint8(offset+6)/255;
      // A negative detail value reserves dark ink for the first bank.
      this.vertex(x+px*sx, y+py*sy, z+pz*sz, .045+ink*.95, Surface.solid, -1);
    }
    for (let i=0; i<part.triangles*3; i++, offset+=2) {
      const index = data.getUint16(offset,true);
      if (index>=part.vertices) throw Error('Bad ink index');
      this.indices.push(base+index);
    }
    return true;
  }
}
