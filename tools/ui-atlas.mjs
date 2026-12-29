// Pack the approved v2.2 paintings into the private Creator input. Nothing
// under the prototype is executed. Only the seven local PNGs enter the sheet.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [art, project, pw] = process.argv.slice(2);
if (!pw) throw Error('ui-atlas.mjs <v2.2.0/art> <private Creator> <playwright-core/index.mjs>');
const { chromium } = await import(pathToFileURL(resolve(pw)));
const pictures = {};
for (const name of ['hall-ink','01-hall','03-choice','04-action','05-record','cards-ink','record-ink']) {
  const b = await readFile(resolve(art, name + '.png'));
  pictures[name] = 'data:image/png;base64,' + b.toString('base64');
}
const target = resolve(project, 'pipeline/ink-sheet.txt');
await readFile(resolve(project, 'assets/01_CourtyardBattle.scene'));
const browser = await chromium.launch({channel:'chrome', headless:true});
try {
  const page = await browser.newPage();
  const data = await page.evaluate(async images => {
    const art = {};
    await Promise.all(Object.entries(images).map(async ([key, url]) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      art[key] = image;
    }));
    const sheet = document.createElement('canvas');
    // The logical coordinates match game/paper.ts. Leave gutters between icons.
    const scale = 1.25;
    sheet.width = 720 * scale;
    sheet.height = 800 * scale;
    const p = sheet.getContext('2d');
    p.scale(scale,scale);
    p.imageSmoothingQuality = 'high';
    p.fillStyle = '#141414';
    p.fillRect(0,0,720,800);
    function layer(key,x,y,w,h,dx,dy,dw,dh,mono=false) {
      const img = art[key];
      const width = 360, height = key === '05-record' ? 598 : 640;
      if (mono) p.filter = 'grayscale(1)';
      p.drawImage(img, x/width*img.width,y/height*img.height,w/width*img.width,h/height*img.height,dx,dy,dw,dh);
      p.filter = 'none';
    }
    function fade(x,y,w,h,from,to,vertical=true) {
      const gradient = p.createLinearGradient(x,y,vertical?x:x+w,vertical?y+h:y);
      gradient.addColorStop(0,from);
      gradient.addColorStop(1,to);
      p.fillStyle = gradient;
      p.fillRect(x,y,w,h);
    }
    const dark = '#161616', clear = '#16161600';
    p.drawImage(art['hall-ink'],0,0,360,480);
    fade(0,390,360,35,clear,dark);
    layer('01-hall',0,406,360,234,0,406,360,234,true);
    fade(0,406,360,14,dark,clear);
    // Dynamic chapter, save and resume labels replace the printed examples.
    fade(111,407,138,11,clear,dark);
    p.fillStyle = dark;
    p.fillRect(111,418,138,14);
    fade(111,432,138,8,dark,clear);
    p.fillStyle = '#f2f1ee';
    p.fillRect(114,452,136,33);
    layer('03-choice',0,0,360,155,0,640,360,155,true);
    layer('03-choice',233,54,23,23,233,694,23,23);
    fade(0,640,360,35,dark,clear);
    p.fillStyle = '#181818';
    p.fillRect(106,652,148,21);
    p.fillRect(55,773,250,17);
    p.drawImage(art['record-ink'],360,0,360,240);
    fade(360,199,360,41,clear,dark);
    layer('03-choice',0,522,360,118,360,240,360,118,true);
    fade(360,240,360,12,dark,clear);
    p.drawImage(art['cards-ink'],360,360,165,330);
    layer('05-record',0,490,360,108,360,692,360,108,true);
    fade(360,692,360,43,dark,clear);
    // The three lacquer discs are sampled without labels. Their captions,
    // timing arcs, active/locked states and hit areas are live components.
    function icon(x,y,w,h,dx,dy,dw,dh,cssWidth=360) {
      const s = 360/cssWidth;
      const v = 640/(cssWidth*art['04-action'].height/art['04-action'].width);
      layer('04-action',x*s,y*v,w*s,h*v,dx,dy,dw,dh,true);
    }
    icon(14,435,84,84,536,360,84,84,278);
    icon(109,433,84,84,628,360,84,84,278);
    icon(233,506,59,59,536,452,59,59,310);
    icon(0,0,50,49,602,452,50,49,357);
    icon(0,45,35,46,662,452,35,46,367);
    icon(178,0,70,39,536,520,70,39,362);
    [21,134,253].forEach((x,i)=>icon(x,511,31,27,612+i*36,520,31,27));
    // Limit the string in the compiled main bundle, including base64 overhead.
    for (let quality=91; quality>=58; quality--) {
      const url = sheet.toDataURL('image/jpeg',quality/100);
      if (url.length<=204000) return {url,quality};
    }
    throw Error('UI sheet exceeds budget');
  }, pictures);
  await writeFile(target,data.url);
  console.log('Ink UI 900 × 1000, quality %d, %d bytes',data.quality,data.url.length);
} finally { await browser.close(); }
