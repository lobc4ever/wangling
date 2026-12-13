// Launch only a local copy of the Creator Web candidate. Pass a local
// playwright-core module path, directory, duration (s), number of rounds.
import {createServer} from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {reset,command} from './folio-scenes.mjs';
const [lib,folder,duration='60',rounds='3',out='dist/bench.json']=process.argv.slice(2);
const {chromium}=await import(pathToFileURL(resolve(lib)).href);
const root=resolve(folder);
const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.wasm':'application/wasm','.json':'application/json','.png':'image/png'};
const server=createServer(async(req,res)=>{
  try {
    const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const file=resolve(root,'.'+(name==='/'?'/index.html':name));
    if(!file.startsWith(root+sep))throw Error();
    const bytes=await readFile(file);
    res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream'});res.end(bytes);
  }catch{res.writeHead(404);res.end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const br=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--disable-background-timer-throttling']});
try{
  const page=await br.newPage({viewport:{width:360,height:640},hasTouch:true,isMobile:true,deviceScaleFactor:1,
    userAgent:'Mozilla/5.0 (Linux; Android 12; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error' && !m.text().includes('404'))errors.push(m.text().slice(0,400));});
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.waitForFunction(()=>globalThis.cc?.director?.getScene()?.name==='01_CourtyardBattle');
  await page.waitForTimeout(800);
  await page.touchscreen.tap(180,389);
  await page.waitForTimeout(430);
  await page.addScriptTag({content:reset.toString()+'\n'+command.toString()});
  const meta=await page.evaluate(()=>{
    const gl=document.querySelector('canvas').getContext('webgl2');
    const ext=gl?.getExtension('WEBGL_debug_renderer_info');
    const controller=cc.director.getScene().getChildByName('Main Camera').getComponent('CourtyardEntry');
    const r=controller.run;
    if(r.battle.phase!=='battle') throw Error('No active run');
    r.reducedEffects=true;
    globalThis.probe=duration=>new Promise(ok=>{
      let commandAt=0,prev,start,flashes=0,peakWarnings=0,visible=24,replays=0,first=0;
      const samples=[],during=[];
      const restart=()=>{reset(r,3);replays++;commandAt=0;};
      restart();
      const loop=()=>{
        const now=performance.now();
        const b=r.battle;
        if(!start)start=now;
        if(prev) {
          const delta=now-prev;
          samples.push(delta);
          if(b.rollStart!==undefined||b.ms-(b.action?.at??-200)<150) during.push(delta);
          if(!first && b.rollStart!==undefined)first=delta;
        }
        prev=now;
        if(b.ms>=2040){restart();}
        else {
          while(commandAt<=b.ms){
            const last=b.rollStart;
            command(r,commandAt,3);commandAt+=10;
            if(last===undefined && b.rollStart!==undefined)flashes++;
          }
          peakWarnings=Math.max(peakWarnings,b.enemies.filter(e=>e.warning).length);
          visible=Math.min(visible,b.enemies.filter(e=>{const q=r.camera.project(e.pos);return q.x>0&&q.x<360&&q.y>0&&q.y<640;}).length);
        }
        if(now-start<duration*1000)return;
        cc.director.off(cc.Director.EVENT_AFTER_DRAW,loop);
        function stats(a){
          const v=[...a].sort((a,b)=>a-b);
          const q=f=>Math.round(v[Math.ceil(v.length*f)-1]*100)/100;
          return {frames:a.length,p50:q(.5),p95:q(.95),p99:q(.99),over50:a.filter(x=>x>50).length};
        }
        ok({duration:(now-start)/1000,replays,flashes,peakWarnings,visible,first,all:stats(samples),action:stats(during),samples,during});
      };
      cc.director.on(cc.Director.EVENT_AFTER_DRAW,loop);
    });
    return {clock:'Director.EVENT_AFTER_DRAW, performance.now (ms)',engine:cc.ENGINE_VERSION,scene:cc.director.getScene().name,gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unavailable',width:innerWidth,height:innerHeight,low:r.reducedEffects};
  });
  console.log(meta);
  const result={...meta,browser:br.version(),errors,runs:[]};
  await page.evaluate(()=>globalThis.probe(3));
  for(let i=0;i<Number(rounds);i++){
    const data=await page.evaluate(d=>globalThis.probe(d),Number(duration));
    result.runs.push(data);
    console.log(i+1,data.all,data.action,data.flashes,data.visible,data.peakWarnings);
    await writeFile(out,JSON.stringify(result));
  }
  if(errors.length || result.runs.some(r=>!r.flashes||!r.peakWarnings))throw Error('Unexpected playback: '+JSON.stringify(errors.slice(0,3)));
}finally{await br.close();server.close();}
