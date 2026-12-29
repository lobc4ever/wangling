import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname,sep,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {reset} from './folio-scenes.mjs';
const [folder,pw,dest,mode='smoke',manifest,wxDir]=process.argv.slice(2);
const root=resolve(folder);
const recovery=['recovery','recovery-gl1','recovery-baseline'].includes(mode);
const hearing=mode==='audio'||mode==='audio-pairs';
const paired=mode==='pairs'||mode==='pairs-gl1'||mode==='audio-pairs'||recovery;
const freeze=mode==='freeze'||mode==='freeze-gl1';
const forceGL1=mode==='gl1'||mode==='pairs-gl1'||mode==='recovery-gl1'||mode==='freeze-gl1'||mode==='flow-gl1';
const packages=paired?JSON.parse(await readFile(resolve(wxDir,'game.json'),'utf8')).subpackages:[];
const requested=new Set();
await mkdir(dest,{recursive:true});
const output=(file,data)=>writeFile(resolve(dest,file),JSON.stringify(data,null,2)+'\n');
const {chromium}=await import(pathToFileURL(resolve(pw)));
const types={'.js':'text/javascript','.json':'application/json','.css':'text/css','.html':'text/html','.png':'image/png','.jpg':'image/jpeg'};
const server=createServer(async(req,res)=>{
  try {
    const path=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
    if(path==='/favicon.ico') return res.writeHead(204).end();
    const base=paired && /^\/(assets\/(act\d{2}|mountains)|audio)\//.test(path)?resolve(wxDir):root;
    const f=resolve(base,'.'+(path==='/'?'/index.html':path));
    if(!f.startsWith(base+sep)) throw Error('path');
    if(base!==root)requested.add(path);
    const data=await readFile(f);
    res.writeHead(200,{'Content-Type':types[extname(f)]??'application/octet-stream'}).end(data);
  } catch {console.log('Missing',req.url);res.writeHead(404).end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
let browser,freezeSession;
const errors=[];
try {
  if(freeze)freezeSession=await (await import('./integration/freeze.mjs')).openPlayer(chromium);
  browser=freezeSession?.browser??await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
  const page=freezeSession?.page??await browser.newPage({viewport:{width:360,height:640},hasTouch:true,isMobile:true,deviceScaleFactor:['visual','ink-ui','flow','flow-reel'].includes(mode)?2:1});
  const log=[];
  page.on('pageerror',e=>{if(errors.length<10)console.log('EXCEPTION',e.stack?.slice(0,950));errors.push(String(e));});
  page.on('console',m=>{
    if(log.length<65) {log.push(m.text());if(m.type()!=='log') console.log(m.type(),m.text().slice(0,260));}
    if(m.type()==='error') errors.push(m.text());
  });
  page.on('response',r=>{if(r.status()>=400) console.log('HTTP',r.status(),r.url());});
  if(forceGL1) await page.addInitScript(()=>{
    const old=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(k,...args){return k==='webgl2'?null:old.call(this,k,...args);};
  });
  if(freeze)await page.addInitScript(()=>{
    // Observe the actual browser AudioContext. No wx emulation in this test.
    const Context=window.AudioContext;
    window.AudioContext=class extends Context{
      constructor(...args){super(...args);window.lastAudio=this;}
    };
  });
  if(paired) await page.addInitScript(({groups,recovery,hearing})=>{
    window.calls=[];
    window.GameGlobal={yanjin:{paired:true}};
    window.wx={
      getStorageSync(){return '';},setStorageSync(){},
      onMemoryWarning(fn){window.pressure=fn;},
      triggerGC(){window.collected=(window.collected||0)+1;},
      loadSubpackage({name,success,fail}) {
        calls.push(name);
        const g=groups.find(s=>s.name===name);
        if(!g)return fail(Error(name));
        fetch('/'+g.root+'game.js').then(r=>r.ok?success():fail(Error(name)),fail);
      },
    };
    if(hearing) {
      wx.createWebAudioContext=()=>new AudioContext();
      wx.getFileSystemManager=()=>({
        readFile({filePath,success,fail}) {
          const group=groups.find(g=>filePath.startsWith(g.root));
          if(!group || !calls.includes(group.name))return fail(new Error('Unloaded audio '+filePath));
          fetch('/'+filePath).then(async r=>{
            if(!r.ok)throw Error(filePath);
            success({data:await r.arrayBuffer()});
          }).catch(fail);
        }
      });
    }
    if(recovery) {
      const events={Hide:new Set(),Show:new Set(),NetworkStatusChange:new Set()};
      for(const [name,listeners] of Object.entries(events)) {
        wx['on'+name]=fn=>listeners.add(fn);
        wx['off'+name]=fn=>listeners.delete(fn);
      }
      window.signal=(name,event)=>events[name].forEach(fn=>fn(event));
      window.listenerCounts=()=>Object.values(events).map(set=>set.size);
      window.network=online=>signal('NetworkStatusChange',{isConnected:online});
      window.rates=[];
      wx.setPreferredFramesPerSecond=fps=>rates.push(fps);
      window.addEventListener('offline',()=>network(false));
      window.addEventListener('online',()=>network(true));
      wx.getNetworkType=({success})=>success({networkType:navigator.onLine?'wifi':'none'});
      wx.createWebAudioContext=()=>window.audio=new AudioContext();
    }
  },{groups:packages,recovery,hearing});
  const audioTest=hearing?await import('./integration/audio.mjs'):null;
  if(hearing)await audioTest.observe(page);
  await page.goto('http://127.0.0.1:'+server.address().port);
  const capture=name=>page.screenshot({path:resolve(dest,name+'.png')});
  try {
    await page.waitForFunction(()=>{
      const c=globalThis.cc?.director?.getScene()?.getChildByName('Main Camera')?.getComponent('CourtyardEntry');
      if(c?.failed) throw Error('Loading failed');
      if(!c?.stage?.hero || c.loading || !c.lastBattle) return false;
      window.entry=c;
      return true;
    },null,{timeout:18000});
    await page.addScriptTag({content:'window.qaReset='+reset.toString()});
    if(mode==='ink-ui') await page.evaluate(()=>{
      entry.journey.fixedSeed=186;
      // Verify that the real painting is decoded, not just the vector fallback.
      window.uiSamples=[];
      const ctx=entry.paint.pen, draw=ctx.drawImage.bind(ctx);
      const fill=ctx.fillRect.bind(ctx);
      window.fades={draftIn:[],draftOut:[],recordIn:[],recordOut:[]};
      ctx.fillRect=(...args)=>{
        if (ctx.globalCompositeOperation==='destination-in') {
          const t=entry.book.turn;
          const key=(Array.isArray(t.exit?.token ?? t.token)?'draft':'record')+(t.exit?'Out':'In');
          fades[key].push(ctx.globalAlpha);
        }
        return fill(...args);
      };
      ctx.drawImage=(im,...args)=>{
        if(im.width===900 && im.height===1000 && uiSamples.length<10)uiSamples.push(args);
        return draw(im,...args);
      };
    });
    if(mode==='ink-ui') {
      await page.waitForFunction(()=>uiSamples.length>0,null,{timeout:4000});
    }
    if(hearing)await page.evaluate(()=>{entry.journey.fixedSeed=199;});
    await capture(mode+'-hall');
    if(freezeSession)await freezeSession.tap(180,469);
    else await page.touchscreen.tap(180,469);
    await page.waitForFunction(()=>entry.run.battle.ms>=150 && !entry.loading,null,{timeout:9000});
    const stats=await page.evaluate(()=>{
      const d=cc.director.root.device,gl=d.gl;
      const a=entry.stage;
      return {gl:d.gfxAPI,renderer:gl?.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL??gl.RENDERER),
        fps:cc.game.frameRate,quality:a.vfx.quality,ms:entry.run.battle.ms,draw:d.numDrawCalls,tris:d.numTris,
        actor:a.hero.clip,foes:a.units.size,skin:[...a.units.values()][0]?.rig.useBakedAnimation,
        instancing:[...a.variants.get('soldier').values()].map(m=>m.passes.map(p=>p.batchingScheme)),
        layout:cc.settings.querySettings('animation','customJointTextureLayouts')};
    });
    console.log(stats);
    await output(mode+'-stats.json',stats);
    await capture(mode+'-game');
    if(forceGL1)assert.equal(stats.quality,'low');
    if(mode==='smoke'||mode==='gl1'){
      await page.evaluate(()=>{qaReset(entry.run,3);entry.run.battle.startedMoving=true;});
      await page.waitForFunction(()=>entry.run.battle.ms>310);
      await capture(mode+'-crowd');
      await page.touchscreen.tap(298,300);
      await page.waitForTimeout(95);
      await page.touchscreen.tap(298,300);
      await page.waitForTimeout(110);
      await capture(mode+'-flash');
      await page.waitForTimeout(900);
      await capture(mode+'-cut');
    }
    if(['trace','warnings','bench','campaign','reel','visual','ink-ui'].includes(mode)) {
      const task=await import('./integration/'+(mode==='reel'?'trace':mode)+'.mjs');
      await task.run({page,manifest,output,capture,stats,dest,browser,reel:mode==='reel'});
    }
    if(['flow','flow-reel','flow-gl1'].includes(mode)) {
      const {run}=await import('./integration/flow.mjs');
      await run({page,output,capture,dest,reel:mode==='flow-reel'});
    }
    if(hearing) {
      await audioTest.run({page,output,capture,paired,mode});
    } else if(recovery) {
      const {run}=await import('./integration/recovery.mjs');
      await run({page,output,capture,errors,baseline:mode==='recovery-baseline'});
    } else if(freeze) {
      const {run}=await import('./integration/freeze.mjs');
      await run({page,output,capture});
    } else if(paired) {
      assert.deepEqual(await page.evaluate(()=>calls),['mountains','act01','ink0']);
      const {run}=await import('./integration/trace.mjs');
      await run({page,manifest,output,capture});
      const result=await page.evaluate(async()=>{
        const j=entry.journey;
        j.settings.diagnostics=true;
        await tick();await tick();
        const panel=!!entry.hudNode.getChildByName('PerfTelemetry');
        const before=collected;
        const pool=entry.stage.pool.size;
        pressure();
        await tick();
        return {calls,panel,pool,remaining:entry.stage.pool.size,quality:entry.stage.vfx.quality,
          background:entry.scenery.quality,gc:collected-before};
      });
      // Let the 500 ms panel refresh before recording the new quality.
      await page.waitForTimeout(600);
      await capture('memory');
      result.models=await page.evaluate(async()=>{
        const r=entry.run, models=[];
        for(let n=1;n<=5;n++) {
          r.stageIndex=n-1;
          r.enterBattle();
          do { await tick(); } while(!entry.failed && (entry.loading || entry.lastBattle!==r.battle));
          if(entry.failed || entry.scenery.model!==r.battle.stage.model) throw Error('Landscape '+n);
          models.push(entry.scenery.model);
        }
        return models;
      });
      const textures=[...requested].filter(p=>/\.(png|astc)$/.test(p));
      await output('pairs.json',{...result,textures,host:'Web + simulated wx API, actual WeChat actor and scenery files'});
      const scenePacks=packages.filter(p=>!p.name.startsWith('snd_'));
      assert.equal(scenePacks.length,13);
      assert.equal(result.background,'low');
      assert.equal(result.calls.filter(n=>n==='mountains').length,1);
      assert.deepEqual(new Set(result.calls),new Set(scenePacks.map(p=>p.name)));
      for(let i=1;i<result.calls.length;i+=2) {
        const p=packages.findIndex(g=>g.name===result.calls[i]);
        assert.equal(p%2,0);
        assert.equal(result.calls[i+1],packages[p+1].name);
      }
      assert.ok(result.panel && result.pool>0 && result.remaining===0 && result.gc===1 && result.quality==='low');
      assert.equal(textures.length,18);
    }
  } catch(e) {
    await capture(mode+'-error');
    console.log(log.slice(-5).map(v=>v.slice(0,400)));
    throw e;
  } finally {await output(mode+'-console.json',{log,errors:errors.slice(0,20),count:errors.length});}
  // A deliberately refused getContext('webgl2') emits Creator's 16405 before WebGL 1.
  if(forceGL1 && errors[0]?.startsWith('Error 16405,')) errors.shift();
  assert.deepEqual(errors.slice(0,4),[]);
} finally {
  if(freezeSession)await freezeSession.close();
  else await browser?.close();
  server.closeAllConnections();
  server.close();
}
