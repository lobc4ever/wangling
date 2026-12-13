import type { Part, V } from '../enemy-atlas/assets/Atlas/Ink.ts';
import { rotate } from '../enemy-atlas/assets/Atlas/Ink.ts';
import type { FollowCamera, ScreenPoint } from './field.ts';
import type { Painting } from './overlay.ts';

// Logical pixels. A warning is drawn in the HUD after the 3D pass. Keep the
// surface of each posed part clear, including the half-width of the round cap.
const rim = 4.6;
const inset = rim / 2 + .85;
const diagonal = inset * Math.SQRT2;
interface Cover {
  left:number; right:number; top:number; bottom:number;
  minSum:number; maxSum:number; minDiff:number; maxDiff:number;
}

// Use the same poses as the renderer (including the pitch correction).
// Project each part onto four screen axes. This keeps gaps between the legs
// and avoids reserving a whole rectangle around a diagonally extended limb.
export function warningCover(camera: FollowCamera, parts: Part[]): Cover[] {
  const project = ([x,y,z]: V) => camera.project({x,z},y);
  const zero = project([0,0,0]);
  return parts.map(({mesh,transform:{p,q,s}}) => {
    const center = project(p);
    const axis = (v:V) => {
      const pt = project(rotate(q,v));
      return {x:pt.x-zero.x,y:pt.y-zero.y};
    };
    const a=axis([s[0],0,0]), b=axis([0,s[1],0]), c=axis([0,0,s[2]]);
    const xyz=mesh.positions;
    let left=Infinity, right=-Infinity, top=Infinity, bottom=-Infinity;
    let minSum=Infinity, maxSum=-Infinity, minDiff=Infinity, maxDiff=-Infinity;
    for(let i=0;i<xyz.length;i+=3) {
      const x=center.x+a.x*xyz[i]+b.x*xyz[i+1]+c.x*xyz[i+2];
      const y=center.y+a.y*xyz[i]+b.y*xyz[i+1]+c.y*xyz[i+2];
      left=Math.min(left,x); right=Math.max(right,x);
      top=Math.min(top,y); bottom=Math.max(bottom,y);
      minSum=Math.min(minSum,x+y); maxSum=Math.max(maxSum,x+y);
      minDiff=Math.min(minDiff,x-y); maxDiff=Math.max(maxDiff,x-y);
    }
    return {left:left-inset, right:right+inset, top:top-inset, bottom:bottom+inset,
      minSum:minSum-diagonal, maxSum:maxSum+diagonal, minDiff:minDiff-diagonal, maxDiff:maxDiff+diagonal};
  });
}

function covered({x,y}: ScreenPoint, cover: Cover[]) {
  for(const r of cover) {
    if(x>=r.left && x<=r.right && y>=r.top && y<=r.bottom &&
       x+y>=r.minSum && x+y<=r.maxSum && x-y>=r.minDiff && x-y<=r.maxDiff) return true;
  }
  return false;
}

// Keep the exact projected radius. Split the path, never connect across a
// hidden span. Mark the later impact with spaced highlights on a solid rim.
// Both clocks fill clockwise, then flash gold at the usual 78% threshold.
export function soldierRing(p:Painting, points:ScreenPoint[], cover:Cover[], progress:number, later:boolean) {
  const n = points.length-1;
  const urgent = progress > .78;
  const bright = urgent ? '#ffe5a6' : '#fffff4';
  const warm = urgent ? '#ffaf45' : '#ffc051';
  const elapsed = Math.ceil(n*progress);
  const dash = n/20;
  const draw = (from:number, end:number) => {
    if(end<=from)return;
    const section = points.slice(from,end+1);
    p.path(section,later ? '#371406' : '#0a161b',rim);
    for(let i=from;i<end;){
      const lit = i < elapsed;
      const next = Math.min(end, later ? i+dash-i%dash : end, lit ? elapsed : end);
      const mark = later && Math.floor(i/dash)%2===1;
      const ink = mark ? '#e36924' : lit ? warm : bright;
      p.path(points.slice(i,next+1),ink,mark ? 1.4 : 2.1);
      i=next;
    }
  };
  let start=0;
  for(let i=0;i<=n;i++) {
    if(!covered(points[i],cover))continue;
    draw(start,i-1);
    start=i+1;
  }
  draw(start,n);
}
