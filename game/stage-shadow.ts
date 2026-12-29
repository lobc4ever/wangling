import { StageMesh, Surface } from './stage-mesh.ts';

export const SHADOW_SIZE = 384;
export const SHADOW_SPAN = 64;

// One directional silhouette of the actual triangles, built once on load.
// No second scene render, animation clock or readback. The RGBA texture is
// bilinear on WebGL 1 too. Receivers sample in fixed world coordinates.
export function castLandscape(m: StageMesh) {
  const size=SHADOW_SIZE, scale=size/SHADOW_SPAN;
  const data=new Uint8Array(size*size*4);
  const {positions:p,indices,normals}=m;
  const uv=new Float32Array(p.length/3*2);
  for (let i=0,k=0; i<p.length; i+=3,k+=2) {
    uv[k]=size*.5+scale*(p[i]+p[i+1]*.87);
    uv[k+1]=size*.5+scale*(p[i+2]+p[i+1]*1.22);
  }
  for (let i=0; i<indices.length; i+=3) {
    const a=indices[i], b=indices[i+1], c=indices[i+2];
    const kind=normals[a*3];
    if (kind===Surface.cascade || Math.max(p[a*3+1],p[b*3+1],p[c*3+1])<.09) continue;
    const ax=uv[a*2], ay=uv[a*2+1], bx=uv[b*2], by=uv[b*2+1], cx=uv[c*2], cy=uv[c*2+1];
    const lo=Math.max(0,Math.ceil(Math.min(ax,bx,cx))), hi=Math.min(size-1,Math.max(ax,bx,cx));
    if (lo>hi) continue;
    const top=Math.max(0,Math.ceil(Math.min(ay,by,cy))), bottom=Math.min(size-1,Math.max(ay,by,cy));
    const area=(bx-ax)*(cy-ay)-(cx-ax)*(by-ay);
    if (area===0) continue;
    const sign=area<0?-1:1;
    for (let y=top; y<=bottom; y++) for (let x=lo; x<=hi; x++) {
      const u=sign*((bx-ax)*(y-ay)-(by-ay)*(x-ax));
      const v=sign*((cy-ay)*(x-ax)-(cx-ax)*(y-ay));
      if (u>=0 && v>=0 && u+v<=area*sign) data[(y*size+x)*4]=255;
    }
  }
  return data;
}
