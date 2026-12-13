import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';

// Same inputs and fixed 10 ms steps in both live engines. Capture the normal
// composited game at the stock orthographic angle. No pose or entity overrides.
export async function captureSteps({send,evalPage,screenshots,creator}) {
  const scale=2;
  await send('Emulation.setDeviceMetricsOverride',{width:360*scale,height:640*scale,deviceScaleFactor:2,mobile:true});
  const frames=[0,90,180,300,400,420,430,500,550,600,670,730,810,980,1140,1250,
    1260,1300,1330,1360,1370,1390,1400,1420,1430,1460,1500,1520,1560,1640,1800];
  const log=[];
  for(let t=0;t<=1800;t+=10) {
    const data=await evalPage(`(async()=>{
      const run=replay.run;
      if(${t}===0) run.restart(); else run.update(10);
      const tap=x=>{const p={x,y:367};run.press(1,p);run.release(1,p);};
      if([10,840,1160,1260].includes(${t})) tap(301);
      if(${t}===430) tap(59);
      await new Promise(requestAnimationFrame);
      const b=run.battle;
      return {ms:b.ms,player:{...b.player},facing:b.facing,walking:b.walking,hp:b.health,
        action:b.action?.kind,at:b.action?.at,kills:b.kills,focus:run.camera.focus,yaw:run.camera.yaw};
    })()`);
    assert.equal(data.ms,t);
    log.push(data);
    if(!frames.includes(t) && !process.env.YANJIN_FILM) continue;
    const rect={x:102*scale,y:274*scale,width:156*scale,height:128*scale,scale:1};
    const take=async(label,clip)=>{
      const {data}=await send('Page.captureScreenshot',{format:'png',fromSurface:true,clip});
      await writeFile(join(screenshots,label+'.png'),Buffer.from(data,'base64'));
    };
    await take('t'+t,rect);
    if([180,550,1400,1520].includes(t)) await take('view'+t);
  }
  assert.equal(log[126].action,'roll');
  assert.equal(log[126].at,1260);
  assert.equal(log[151].walking,true);
  await writeFile(join(screenshots,'steps.json'),JSON.stringify(log,null,2));
  console.log((await send('Browser.getVersion')).product,log.length,'samples',log[126],log[150],log[151]);
}
