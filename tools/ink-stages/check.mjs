// Run against an actual Creator build on loopback. Link/draw probes don't
// rely on the renderer's own counters. No connection to WeChat services.
import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const [dir, pw, dest, mode = 'quick', pkg] = process.argv.slice(2);
const root = resolve(dir);
const { chromium } = await import(pathToFileURL(resolve(pw)));
await mkdir(dest, {recursive:true});
const types = {'.js':'text/javascript','.json':'application/json','.css':'text/css','.html':'text/html','.png':'image/png'};
const server = createServer(async (req,res) => {
  try {
    const url = decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
    if (url === '/favicon.ico') return res.writeHead(204).end();
    const base = pkg && url.startsWith('/assets/mountains/') ? resolve(pkg) : root;
    const file = resolve(base, '.'+(url === '/' ? '/index.html' : url));
    if (!file.startsWith(base+sep)) throw Error('path');
    const data = await readFile(file);
    res.writeHead(200, {'Content-Type':types[extname(file)] ?? 'application/octet-stream'}).end(data);
  } catch { console.error('Missing',req.url); res.writeHead(404).end(); }
});
await new Promise(ok => server.listen(0,'127.0.0.1',ok));
let browser;
try {
  browser = await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']});
  for (const version of mode === 'quick' ? [2] : [2,1]) {
    const page = await browser.newPage({viewport:{width:360,height:640},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    const errors = [];
    page.on('pageerror', e => { if (errors.length < 3) console.error(e.stack); errors.push(String(e)); });
    page.on('console', m => {
      if (m.type() !== 'log' && errors.length < 6) console.log(m.type(),m.text().slice(0,800));
      if (m.type() === 'error' && !(version === 1 && m.text().includes('16405'))) errors.push(m.text());
    });
    await page.addInitScript(({version, group}) => {
      window.inkTest = true;
      window.probe = {links:[],calls:[],loads:[]};
      if (group) {
        window.GameGlobal = {yanjin:{paired:true}};
        window.wx = {getStorageSync(){return '';}, setStorageSync(){},
          loadSubpackage({name,success,fail}) {
            if (name === 'mountains') {
              probe.loads.push(name);
              return fetch('/'+group.root+'game.js').then(r => r.ok ? success() : fail(Error(name)), fail);
            }
            success();
          }};
      }
      if (version === 1) {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (key,...args) {
          return key === 'webgl2' ? null : get.call(this,key,...args);
        };
      }
      const programs = new WeakMap(), current = new WeakMap();
      for (const prototype of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
        const {linkProgram,useProgram,drawElements} = prototype;
        prototype.linkProgram = function(p) {
          linkProgram.call(this,p);
          const shaders = this.getAttachedShaders(p) ?? [];
          const source = shaders.map(s => this.getShaderSource(s)).join('\n');
          const name = source.includes('scrollMap') ? 'mountains' : source.includes('v_style') ? 'rain' : '';
          if (!name) return;
          programs.set(p,name);
          probe.links.push({name,gl:this.getParameter(this.VERSION), log:this.getProgramInfoLog(p),
            linked:this.getProgramParameter(p,this.LINK_STATUS),
            compiled:shaders.map(s => this.getShaderParameter(s,this.COMPILE_STATUS))});
        };
        prototype.useProgram = function(p) { current.set(this,programs.get(p)); useProgram.call(this,p); };
        prototype.drawElements = function(...args) {
          const name = current.get(this);
          if (name) probe.calls.push({name,count:args[1]});
          return drawElements.apply(this,args);
        };
      }
    }, {version,group:pkg && JSON.parse(await readFile(resolve(pkg,'game.json'),'utf8')).subpackages.find(g=>g.name==='mountains')});
    await page.goto('http://127.0.0.1:'+server.address().port);
    await page.waitForFunction(() => {
      const entry = window.cc?.director?.getScene()?.getChildByName('Main Camera')?.getComponent('InkStagePreview');
      if (entry?.error) throw Error(entry.error);
      if (!entry?.ready) return false;
      window.demo = entry;
      return true;
    },null,{timeout:18000});
    const shot = (name) => page.screenshot({path:resolve(dest,name+'.png')});
    const frame = (...args) => page.evaluate(async args => {
      await demo.show(...args);
      const after = () => new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,ok));
      await after(); await after();
      probe.calls.length = 0;
      await after();
      return {args,model:demo.landscape.model,quality:demo.landscape.quality,
        calls:probe.calls.slice(), total:cc.director.root.device.numDrawCalls};
    },args);
    const rows = [];
    for (let i=1;i<=5;i++) {
      rows.push(await frame(i));
      await shot('gl'+version+'-s'+i);
      if (mode !== 'quick') {
        rows.push(await frame(i,45));
        await shot('gl'+version+'-s'+i+'-45');
      }
    }
    const timings = [];
    if (mode !== 'quick' && !pkg) {
      for (const q of ['high','medium','low']) {
        await frame(4,0,q);
        timings.push(await page.evaluate(async () => {
          const times = [];
          const b = demo.battle;
          const f = {ms:b.ms,player:b.player,enemies:Array.from({length:24},(_,i)=>b.enemies[i%5])};
          for (let i=0;i<75;i++) {
            await new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,ok));
            f.ms += 16.667;
            const start = performance.now();
            demo.landscape.update(f);
            if (i>=15) times.push(performance.now()-start);
          }
          const sorted = times.slice().sort((a,b)=>a-b);
          return {effective:demo.landscape.quality,unit:'ms',metric:'CPU time in landscape.update, 25 contacts, 60 frames',
            p50:sorted[29],p95:sorted[56],samples:times};
        }));
      }
    }
    const matrix = [];
    if (mode !== 'quick') {
      for (const grade of ['high','medium','low','off']) {
        const r = await frame(4,0,grade,-1,42,44,22,2.65,true);
        rows.push(r);
        await shot('gl'+version+'-'+grade+'-warning');
        const effective = version === 1 || grade === 'off' ? 'low' : grade;
        assert.equal(r.quality,effective);
        assert.equal(r.calls[1].count,{high:1392,medium:540,low:36}[effective]);
      }
      for (const n of [6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26]) {
        rows.push(await frame(n));
      }
      await page.evaluate(() => {
        demo.hideActors();
        demo.landscape.camera.clearColor = new cc.Color(255, 0, 255, 255);
      });
      for (let stage=1; stage<=5; stage++) {
        const scores = await page.evaluate(async stage => {
          const results = [];
          const gl = cc.director.root.device.gl;
          const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
          const pixels = new Uint8Array(w*h*4);
          for (let corner=0; corner<4; corner++) for (let yaw=0; yaw<360; yaw+=45) {
            const elevation = corner & 1 ? 38 : 48, fov = corner & 2 ? 44 : 42;
            await demo.show(stage,yaw,'high',corner,elevation,fov,corner & 1 ? 26 : 18);
            await new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>{
              gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
              ok();
            }));
            let coloured=0,black=0,lo=255,hi=0;
            for (let i=0;i<pixels.length;i+=4) {
              const r=pixels[i];
              if (Math.abs(r-pixels[i+1])>1 || Math.abs(r-pixels[i+2])>1) coloured++;
              if (r<2) black++;
              if (r<lo) lo=r;
              if (r>hi) hi=r;
            }
            results.push({stage,corner,yaw,elevation,fov,w,h,coloured,black,lo,hi});
          }
          return results;
        },stage);
        matrix.push(...scores);
        await page.evaluate(()=>{demo.landscape.rain.enabled=false;});
        await shot('gl'+version+'-s'+stage+'-corner');
      }
      await page.evaluate(async () => {
        await demo.show(3,45);
        demo.landscape.release();
        const after = () => new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,ok));
        await after(); await after();
        const b = cc.assetManager.getBundle('mountains');
        const resident = () => [1,2,3,4,5].filter(n => b.get('Stage0'+n+'/texture',cc.Texture2D));
        probe.released = resident();
        const old = demo.landscape.prepare(demo.battle.stage);
        await demo.show(4);
        await old; await after(); await after();
        probe.reloaded = resident();
        probe.last = demo.landscape.model;
        demo.landscape.dispose();
        await after();
        probe.disposed = !cc.assetManager.getBundle('mountains');
      });
    }
    const stats = await page.evaluate(()=> {
      const gl=cc.director.root.device.gl;
      return {version:gl.getParameter(gl.VERSION), renderer:gl.getParameter(
        gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
        links:probe.links,loads:probe.loads,glError:gl.getError(),released:probe.released,
        reloaded:probe.reloaded,last:probe.last,disposed:probe.disposed};
    });
    console.log(stats,rows[0]);
    // Desktop exercise of the preview's public controls without the test hook.
    if (version === 2 && mode !== 'quick' && !pkg) {
      const desktop = await browser.newPage({viewport:{width:1024,height:768}});
      desktop.on('pageerror', e=>errors.push(String(e)));
      await desktop.goto('http://127.0.0.1:'+server.address().port);
      await desktop.waitForFunction(() => {
        window.preview = window.cc?.director?.getScene()?.getChildByName('Main Camera')?.getComponent('InkStagePreview');
        return preview?.ready;
      });
      await desktop.locator('#GameCanvas').focus();
      await desktop.keyboard.press('4');
      await desktop.waitForFunction(() => !preview.busy && preview.landscape.model === 'Stage04');
      await desktop.keyboard.press('r');
      await desktop.waitForFunction(() => !preview.busy && preview.degrees === 45);
      const web = await desktop.evaluate(() => {
        const {x,y,width,height} = preview.landscape.camera.rect;
        return {x,y,width,height,ms:preview.battle.ms};
      });
      assert.ok(Math.abs(web.width*1024/(web.height*768) - 9/16) < 0.001);
      await desktop.screenshot({path:resolve(dest,'desktop.png')});
      await desktop.waitForFunction(ms=>preview.battle.ms>ms+180,web.ms);
      await desktop.keyboard.press('q');
      await desktop.waitForFunction(() => !preview.busy && preview.landscape.quality === 'medium');
      await desktop.mouse.click(603,300);
      await desktop.waitForFunction(() => !preview.busy && preview.landscape.model === 'Stage05',null,{timeout:4000});
      await desktop.close();
      console.log('Verified desktop portrait, keys, touch emulation and running clock',web);
    }
    await writeFile(resolve(dest,'gl'+version+'.json'),JSON.stringify({stats,rows,matrix,timings,errors},null,2));
    await page.close();
    assert.deepEqual(errors,[]);
    assert.equal(stats.glError,0);
    assert.match(stats.version,new RegExp('WebGL '+version));
    assert.deepEqual([...new Set(stats.links.map(l=>l.name))].sort(),['mountains','rain']);
    assert.ok(stats.links.every(l=>l.linked && l.compiled.length===2 && l.compiled.every(Boolean)));
    for (const row of rows) {
      assert.deepEqual(row.calls.map(c=>c.name),['mountains','rain']);
      assert.equal(row.model,'Stage0'+((row.args[0]-1)%5+1));
    }
    if (mode !== 'quick') {
      if (pkg) assert.deepEqual(stats.loads,['mountains']);
      assert.equal(matrix.length,160);
      assert.ok(matrix.every(s=>s.coloured === 0 && s.hi>110 && s.lo<130));
      assert.deepEqual(stats.released,[]);
      assert.deepEqual(stats.reloaded,[4]);
      assert.equal(stats.last,'Stage04');
      assert.equal(stats.disposed,true);
    }
  }
} finally {
  await browser?.close();
  server.close();
}
