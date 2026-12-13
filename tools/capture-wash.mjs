import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';

// An uninterrupted run, an upward swipe and a full held attack. All three
// go through the normal input API. No edits to the units or actor transforms.
export async function captureWash({send,evalPage,screenshots}) {
  const film=!!process.env.YANJIN_FILM;
  const particles=process.env.YANJIN_CAPTURE==='particles';
  const log=[];
  const marks={
    run:[0,180,340,420,500,600,680,800,980,1260,1360,1400,1460,1500,1560,1660],
    swipe:[950,1000,1040,1080,1140,1200,1280],
    charge:[1000,1040,1080,1160,1240],
  };
  await send('Emulation.setDeviceMetricsOverride',{width:360,height:640,deviceScaleFactor:2,mobile:true});
  for(const mode of Object.keys(marks)){
    for(let t=0;t<=(mode==='run'||particles?1800:1400);t+=10){
      const row=await evalPage(`(async()=>{
        const r=replay.run, t=${t}, mode='${mode}';
        if(!t) r.restart(); else r.update(10);
        const point=(x,y=367)=>({x,y});
        if(mode==='run'){
          const tap=x=>{r.press(1,point(x));r.release(1,point(x));};
          if([10,840,1160,1260].includes(t)) tap(301);
          if(t===430) tap(59);
        }else{
          if(t===(mode==='swipe'?900:100)) r.press(1,point(180,390));
          if(t===940 && mode==='swipe') r.drag(1,point(180,257));
          if(t===1000) r.release(1,point(180,mode==='swipe'?257:390));
        }
        await new Promise(requestAnimationFrame);
        const b=r.battle;
        return {mode,ms:b.ms,player:b.player,heading:b.heading,facing:b.facing,walking:b.walking,
          hp:b.health,kills:b.kills,rage:b.rage,score:b.score.total,kind:b.action?.kind,at:b.action?.at,
          contacts:b.action?.contacts?.map(h=>[h.id,h.killed,h.pos]),hold:b.action?.hold,focus:r.camera.focus,yaw:r.camera.yaw};
      })()`);
      assert.equal(row.ms,t);
      log.push(row);
      const detail=particles && [700,1120,1180,1220,1320,1440,1540,1660,1800].includes(t);
      if(!marks[mode].includes(t) && !detail && !(film && t%20===0 && (mode==='run'||t>=800))) continue;
      async function take(name,clip){
        const {data}=await send('Page.captureScreenshot',{format:'png',fromSurface:true,clip});
        await writeFile(join(screenshots,name+'.png'),Buffer.from(data,'base64'));
      }
      await take(mode+t,{x:64,y:240,width:232,height:192,scale:1});
      if([420,600,1040,1460].includes(t) || (particles && [700,1120,1220,1320,1540].includes(t)))
        await take(mode+t+'-view');
    }
  }
  const sample=(mode,ms)=>log.find(h=>h.mode===mode&&h.ms===ms);
  assert.equal(sample('swipe',1000).contacts.length,3);
  assert.equal(sample('charge',1000).kind,'charge');
  assert.equal(sample('run',1260).kind,'roll');
  assert.equal(sample('run',1510).walking,true);
  await writeFile(join(screenshots,'events.json'),JSON.stringify(log,null,2));
  console.log((await send('Browser.getVersion')).product,log.length,'samples',log.filter((h)=>h.at===h.ms).map(h=>[h.kind,h.ms,h.kills]));
}
