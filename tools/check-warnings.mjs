// Re-run the four MUT-219 / MUT-220 QA stills on a packaged Creator Web build.
// Uses the unmodified JS block in QA attachment 03. The optional diagnostic
// exposures (no HUD paths, then no solid actor) are taken AFTER each real frame.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [lib,web,markdown,dir,mode] = process.argv.slice(2);
const { chromium } = await import(pathToFileURL(resolve(lib)).href);
const file = await readFile(markdown);
const digest = createHash('sha256').update(file).digest('hex');
assert.equal(digest,'dce4789cb21a89f684993bd3cbb30af106a7119e525f07eeee2a53b0c15d68e2');
const code = file.toString('utf8').split('```js')[1].split('```')[0];
const cases = [['01-right-300',298,300,false],['02-right-off-300',298,300,true],
  ['03-left-280',62,280,false],['04-left-400',62,400,false]];
await mkdir(dir,{recursive:true});
const child = spawn(process.execPath,['serve.mjs'],{
  cwd:resolve(web),windowsHide:true,stdio:['ignore','pipe','inherit']
});
let browser;
try {
  const [ready] = await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('server failed');})]);
  const url = String(ready).trim().split(' ')[0];
  assert.equal(url,'http://127.0.0.1:4217/');
  browser = await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']});
  const page = await browser.newPage({viewport:{width:360,height:640},hasTouch:true,isMobile:true,deviceScaleFactor:1});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error' && !m.text().includes('404'))errors.push(m.text().slice(0,300));});
  await page.goto(url);
  await page.waitForFunction(()=>globalThis.cc?.director?.getScene()?.getChildByName('Main Camera')?.getComponent('CourtyardEntry')?.journey?.screen==='hall');
  await page.evaluate(()=>{globalThis.sceneEntry=cc.director.getScene().getChildByName('Main Camera').getComponent('CourtyardEntry');});
  const report = {browser:browser.version(),repro:digest,errors,frames:[]};
  const tap=(x,y)=>page.touchscreen.tap(x,y);
  await tap(282,545);
  await page.waitForFunction(()=>sceneEntry.journey.screen==='settings');
  for(let i=0;i<4 && !await page.evaluate(()=>sceneEntry.journey.settings.reduced);i++)await tap(180,174);
  await page.waitForFunction(()=>sceneEntry.journey.settings.reduced);
  await tap(180,557);
  await page.waitForFunction(()=>sceneEntry.journey.screen==='hall');
  await tap(180,469);
  await page.waitForFunction(()=>sceneEntry.run.battle.phase==='battle' && sceneEntry.run.reducedEffects);
  await tap(298,367);await tap(298,367);
  await page.waitForFunction(()=>sceneEntry.run.battle.rollStart!==undefined);
  report.touch = await page.evaluate(()=>({engine:cc.ENGINE_VERSION,scene:cc.director.getScene().name,
    viewport:[innerWidth,innerHeight,devicePixelRatio],low:sceneEntry.run.reducedEffects,roll:sceneEntry.run.battle.rollStart}));
  await page.addScriptTag({content:code});
  const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  for(const [name,x,until,off] of cases){
    const state=await page.evaluate(([x,t,off])=>{
      const result=qa(x,t,off);
      const r=sceneEntry.run,b=r.battle;
      const screen=v=>r.camera.project(v);
      const visible=b.enemies.filter(e=>{const p=screen(e.pos);return p.x>0&&p.x<360&&p.y>0&&p.y<640;}).length;
      const circles=b.enemies.filter(e=>e.warning).map(e=>({id:e.id,...e.warning,center:screen(e.warning.pos)}));
      return {...result,visible,circles,player:b.player,reduced:r.reducedEffects,ink:r.ink};
    },[x,until,off]);
    assert.deepEqual([state.ms,state.roll,state.enemies,state.visible,state.warnings,!!state.landed,state.reduced,state.ink],
      [until,180,24,24,2,until===400,true,off?'off':'high']);
    await settle();
    const real=await page.screenshot({path:join(dir,name+'.png')});
    // Isolate overpaint without removing enemy warnings or changing the pose.
    const arcs=await page.evaluate(()=>new Promise(done=>{
      const {paint,figure}=sceneEntry;
      globalThis.restorePaths=paint.path;
      globalThis.restoreFigure=figure.show;
      // Count actual submitted outer-ring chords, excluding the inner highlights.
      const chords={};
      paint.path=(points,ink,width)=>{
        if (width===4.6) chords[ink]=(chords[ink]??0)+points.length-1;
      };
      cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>{
        paint.path=()=>{};
        done(chords);
      });
    }));
    await settle();
    const clear=await page.screenshot();
    await page.evaluate(()=>{sceneEntry.figure.show=function(){restoreFigure.call(this,[]);};});
    await settle();
    const background=await page.screenshot();
    await page.evaluate(()=>{
      sceneEntry.paint.path=restorePaths;
      sceneEntry.figure.show=restoreFigure;
    });
    const delta=await page.evaluate(async urls=>{
      const canvas=document.createElement('canvas');canvas.width=360;canvas.height=640;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      const [a,b,c]=await Promise.all(urls.map(async url=>{
        const image=new Image();image.src=url;await image.decode();ctx.drawImage(image,0,0);
        return ctx.getImageData(0,0,360,640).data;
      }));
      let actor=0,lines=0,overlap=0;
      for(let y=290;y<415;y++)for(let x=75;x<285;x++){
        const k=(y*360+x)*4;
        const changed=(u,v)=>Math.max(Math.abs(u[k]-v[k]),Math.abs(u[k+1]-v[k+1]),Math.abs(u[k+2]-v[k+2]))>12;
        const body=changed(b,c),line=changed(a,b);
        if(body)actor++;
        if(line)lines++;
        if(body&&line)overlap++;
      }
      return {actor,lines,overlap};
    },[real,clear,background].map(p=>'data:image/png;base64,'+p.toString('base64')));
    assert.ok(delta.actor>100 && delta.lines>150);
    report.frames.push({name,...state,...delta,arcs});
    console.log(name, state.warnings, state.landed, delta,arcs);
  }
  console.log(report.touch,report.browser,errors);
  await writeFile(join(dir,'metrics.json'),JSON.stringify(report,null,2));
  assert.equal(errors.length,0);
  if (mode !== '--baseline') {
    assert.deepEqual(report.frames.map(f=>f.overlap), [0,0,0,0], 'HUD paths cover visible actor pixels');
    for(const {arcs} of report.frames)for(const color of ['#0a161b','#371406']){
      assert.ok(arcs[color]>60 && arcs[color]<=120, 'Each ring must retain more than half its outer arc');
    }
  }
}finally{
  if(browser)await browser.close();
  if(child.exitCode===null){child.kill();await once(child,'exit');}
}
