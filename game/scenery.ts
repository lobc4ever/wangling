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

function ferry(p: Painting, run: CourtyardRun, sec: number) {
  const { camera } = run;
  const project = (x: number, z: number) => camera.project({x,z});
  // A sinuous waterline anchored in the map, with broken lines of foam.
  const bank = (z: number) => -6.35 + 1.12 * Math.sin(z * 0.61) + 0.28 * Math.cos(z * 1.65) - (z + 5) * 0.19 + 1.1*Math.exp(-((z+13.2)**2)/6);
  const wave = (offset: number) => Array.from({ length: 65 }, (_, i) => {
    const z = camera.focus.z - 20 + i * 0.625;
    return project(bank(z) + offset + 0.06 * Math.sin(sec * 2 + i), z);
  });
  const fill = (edge: number, ink: string) => p.polygon?.([...wave(edge),
    project(-36,camera.focus.z+20),project(-36,camera.focus.z-20)],ink);
  fill(0.05,'#539b9a4d');
  fill(-0.21,'#286a7454');
  fill(-1.06,'#15495655');
  fill(-2.5,'#173d4944');
  p.path(wave(-0.55), '#faffee78', 2);
  p.path(wave(0), '#fffce897', 2);
  for (let i = 0; i < 64; i++) {
    const z = i * 0.71 - 25 + 0.16 * Math.sin(i + sec);
    const x = bank(z) - 0.38 - (i * 3.67 % 6);
    const q = project(x, z);
    if (q.x > -40 && q.x < 380 && q.y > 0 && q.y < HEIGHT)
      p.path([q, project(x + 0.1, z + 0.16), project(x - 0.06, z + 0.54 + i % 4 * 0.13)], '#efffedaa', i % 2 + 0.65);
  }
  const boat = (x: number, z: number) => project(-5.6 + x, -13.2 + z + 0.05 * Math.sin(sec * 1.5));
  const hull = [boat(-0.36,-1.79),boat(-0.49,-1.3),boat(-0.4,-0.2),boat(0.06,1.3),
    boat(0.6,1.86),boat(0.69,1.38),boat(0.5,0.18),boat(0.12,-1.32)];
  p.polygon?.(hull,'#302e26');
  p.path(hull,'#182922',1.3,true);
  const boards = [boat(-0.31,-1.38),boat(-0.23,-0.28),boat(0.17,1.11),
    boat(0.52,1.48),boat(0.35,0.13),boat(0.04,-1.1)];
  p.polygon?.(boards,'#a0855f');
  p.path(boards,'#e9c48d',0.9,true);
  for (let i=0; i<8; i++) {
    const z = -0.98 + i * 0.17, x = -0.13 + i * 0.047;
    p.path([boat(x-0.39,z+0.14),boat(x-0.26,z-0.08),boat(x+0.14,z-0.21),boat(x+0.39,z-0.12)],
      i%3 ? '#675641' : '#433a2c',4.3);
    p.path([boat(x-0.26,z-0.08),boat(x+0.14,z-0.21),boat(x+0.39,z-0.12)],'#cbb082',1);
  }
  p.path([boat(0.86,0.13),boat(-0.29,1.84)], '#514332', 1.65);
  p.path([boat(0.6,1.86),boat(0.81,1.57),boat(1.29,1.61)],'#403d2c',0.72);
  for (let i = 0; i < 12; i++) {
    const z = -22 + i * 3.1;
    const q = project(bank(z) + 0.08, z);
    if (q.x < -20 || q.x > 380 || q.y < 0 || q.y > HEIGHT) continue;
    for (let j = -2; j < 3; j++) {
      const sway = 3 * Math.sin(i + sec);
      p.path([q,{x:q.x+j*3,y:q.y-9},{x:q.x+j*8+sway,y:q.y-24+5*Math.abs(j)}], '#304a3ac4', 1.5);
    }
  }
}

function weather(p: Painting, run: CourtyardRun, sec: number, shade: string) {
  const model = run.battle.stage.model;
  if (model === 'Stage01') return ferry(p, run, sec);
  if (model === 'Stage02') {
    for (const side of [-1,1]) {
      const x = side < 0 ? 0 : WIDTH;
      const cord = Array.from({length: 13}, (_,i) => ({x:x-side*i*12, y:180-i*i*0.61}));
      p.path(cord, '#422e245e', 1.5);
      for (const i of [2,5,8]) {
        const q = cord[i], dx = Math.sin(sec * 1.4 + side + i * 0.24) * 3;
        stroke(p,q.x,q.y,dx,11,'#473322aa',1);
        const cx = q.x + dx, cy = q.y + 20;
        p.rect({x:cx-15,y:cy-15,w:30,h:30},'#ffe49748',15);
        p.rect({x:cx-6,y:cy-10,w:12,h:20},'#684324cc',6);
        p.rect({x:cx-5,y:cy-8,w:10,h:16},'#f6be65',5);
        stroke(p,cx,cy+9,dx,7,'#945e2b',1.8);
      }
    }
  }
  if (model === 'Stage03') {
    for (let i=0; i<5; i++) stroke(p,60+i*58,85,-170,420,'#fff5b51b',i%2?8:33);
    for (const side of [-1,1]) {
      const root = side < 0 ? 0 : WIDTH;
      const y0 = side < 0 ? 262 : 190;
      const branch = Array.from({length:10},(_,i)=>({
        x:root-side*(i*8-12), y:y0-i*6-9*Math.sin(i*0.4)+3*Math.sin(sec*1.5+i*0.22),
      }));
      p.path(branch,shade+'a0',1.6);
      for (let j=1;j<9;j+=2) {
        const {x,y} = branch[j];
        for (let i=0;i<5;i++) {
          const a = j*0.5 + i*1.21 + 0.14*Math.sin(sec*2+j);
          const dx = -side * (12 + 15 * Math.sin(a)), dy = Math.cos(a) * (16 + j);
          p.polygon?.([{x,y},{x:x+dx*0.32+dy*0.1,y:y+dy*0.3-dx*0.1},
            {x:x+dx*0.61+dy*0.12,y:y+dy*0.58-dx*0.12},{x:x+dx,y:y+dy+4},
            {x:x+dx*0.46-dy*0.08,y:y+dy*0.48+dx*0.08}],i%2?shade+'94':'#47603385');
        }
      }
    }
  }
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
  p.rect({x:0,y:0,w:WIDTH,h:HEIGHT},tint);
  if (!run.reducedEffects) weather(p,run,b.ms/1000,shade);
  // Cool perimeter, light paper around the fight. Figures render after these two washes.
  for (let i=0;i<14;i++) {
    const h = 76 + i*9;
    p.rect({x:0,y:0,w:WIDTH,h},shade+'05');
    p.rect({x:0,y:HEIGHT-h,w:WIDTH,h},shade+'05');
    for (const x of [0,WIDTH-4-i*3]) p.rect({x,y:0,w:4+i*3,h:HEIGHT},shade+'03');
  }
  const shadow = (q: ScreenPoint, hero=false) => {
    if (q.x < -30 || q.x > WIDTH+30 || q.y < 0 || q.y > HEIGHT+45) return;
    const r = hero ? 24 : 18;
    p.rect({x:q.x-r,y:q.y-r*1.45,w:2*r,h:2*r},light.slice(0,7)+'19',r);
    p.rect({x:q.x-r*0.8,y:q.y-r*1.3,w:r*1.6,h:r*1.6},light.slice(0,7)+'1b',r*0.8);
    p.rect({x:q.x-r*0.64,y:q.y-4,w:r*1.28,h:8},'#11252050',4);
    p.rect({x:q.x-7,y:q.y-2.2,w:14,h:4.4},'#0919176a',2);
  };
  for (const e of b.enemies) shadow(run.camera.project(e.pos));
  shadow(run.camera.project(b.player),true);
}
