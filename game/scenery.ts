import type { CourtyardRun } from './controls.ts';
import type { Painting } from './overlay.ts';
import type { ScreenPoint } from './field.ts';
import { HEIGHT, WIDTH } from './field.ts';

// An intermediate wash between scenery and figures. All strokes are in portrait points.
const themes = {
  Stage01: ['#498f952a', '#ecdfbc36', '#21464c'],
  Stage02: ['#a666322d', '#ffe5b338', '#603e2a'],
  Stage03: ['#49723a3b', '#deefab45', '#224333'],
  Stage04: ['#22637c47', '#b0e1e94c', '#123f53'],
  Stage05: ['#56405340', '#f5cb974a', '#493735'],
};
const stroke = (p: Painting, x: number, y: number, dx: number, dy: number, ink: string, width: number) =>
  p.path([{x,y},{x:x+dx,y:y+dy}], ink, width);

function weather(p: Painting, run: CourtyardRun, sec: number, shade: string) {
  const model = run.battle.stage.model;
  if (model === 'Stage05') {
    for (let i=0; i<7; i++) {
      const x = ((sec * 21 + 340 - i * 23) % 540) - 60;
      const y = 167 + Math.abs(i - 3) * 14, lift = Math.sin(sec * 4 + i) * 7;
      p.polygon?.([{x:x-12,y:y-lift},{x:x-5,y:y-4},{x,y},{x:x+4,y:y-6},{x:x+13,y:y-lift-4},
        {x:x+6,y:y-3},{x,y:y+2},{x:x-6,y:y-2}],shade+'af');
      stroke(p,x-3,y+2,7,-2,shade+'ca',1.4);
    }
  }
  const rain = model === 'Stage04';
  for (let i = 0; i < (rain ? 54 : 17); i++) {
    const x = ((i*157 + sec * (rain ? 29 : 11) + 16*Math.sin(i+sec)) % 410) - 25;
    const y = ((i*89 + sec * (rain ? 353 : 16+i)) % 680) - 30;
    if (rain) {
      stroke(p,x,y,2,15+i%10,'#f5ffffb3',0.86);
      if (i%5 === 0) {
        const t = (sec * 1.35 + i * 0.13) % 1;
        const pts = Array.from({length:13},(_,j)=>({x:i*131%360+Math.sin(j*Math.PI/6)*12*t,
          y:135+i*73%390+Math.cos(j*Math.PI/6)*4*t}));
        p.path(pts, '#e0fffaba', (1-t)*1.8+0.2);
      }
    } else {
      stroke(p,x,y,6*Math.cos(i+sec*1.7),3,model === 'Stage03' ? '#406636b4' : '#bc772cb0',1.8);
    }
  }
}

export function landscape(p: Painting, run: CourtyardRun) {
  const b = run.battle;
  const [tint, light, shade] = themes[b.stage.model as keyof typeof themes];
  p.rect({x:0,y:0,w:WIDTH,h:HEIGHT},tint.slice(0,7)+'0c');
  if (!run.reducedEffects) weather(p,run,b.ms/1000,shade);
  // Cool perimeter, light paper around the fight. Figures render after these two washes.
  for (let i=0;i<7;i++) {
    const h = 76 + i*18;
    p.rect({x:0,y:0,w:WIDTH,h},shade+'05');
    p.rect({x:0,y:HEIGHT-h,w:WIDTH,h},shade+'05');
    for (const x of [0,WIDTH-4-i*6]) p.rect({x,y:0,w:4+i*6,h:HEIGHT},shade+'03');
  }
  const shadow = (q: ScreenPoint) => {
    if (q.x < -30 || q.x > WIDTH+30 || q.y < 0 || q.y > HEIGHT+45) return;
    const r = 18;
    p.rect({x:q.x-r,y:q.y-r*1.45,w:2*r,h:2*r},light.slice(0,7)+'19',r);
    p.rect({x:q.x-r*0.8,y:q.y-r*1.3,w:r*1.6,h:r*1.6},light.slice(0,7)+'1b',r*0.8);
    p.rect({x:q.x-r*0.64,y:q.y-4,w:r*1.28,h:8},'#11252050',4);
    p.rect({x:q.x-7,y:q.y-2.2,w:14,h:4.4},'#0919176a',2);
  };
  shadow(run.camera.project(b.player));
  for (const e of b.enemies) shadow(run.camera.project(e.pos));
}
