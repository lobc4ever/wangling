import assert from 'node:assert/strict';
import {build} from './build-label.mjs';

export async function run({page,capture,output,browser,stats}) {
  for (const quality of ['high','medium','low']) {
    await page.evaluate(async q=>{
      const r=entry.run;
      r.reducedEffects=q==='low';
      r.ink=q==='medium'?'mid':'high';
      const keep=r.camera.follow.bind(r.camera);
      window.crowd=()=>{
        qaReset(r,3);
        keep(r.battle.player);
        r.battle.startedMoving=true;
        r.battle.enemies.forEach((e,i)=>{
          e.pos=r.camera.ground({x:130+i%6*20,y:235+Math.floor(i/6)*55});
          e.recovery=90000;
        });
      };
      r.camera.follow=()=>{};
      crowd();
      window.restoreFollow=()=>{r.camera.follow=keep;};
      await new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,ok));
    },quality);
    await page.waitForFunction(q=>entry.stage.vfx.quality===q && entry.stage.units.size===24,quality);
    await capture('bench-'+quality);
    const result=await page.evaluate(async ({quality,build})=>{
      const {run,telemetry}=entry;
      const tap=()=>{const p={x:228,y:367};run.press(1,p);run.release(1,p);};
      let pending=false;
      function trigger(){
        if(pending && run.battle.ms>=180){tap();pending=false;}
      }
      cc.director.on(cc.Director.EVENT_AFTER_DRAW,trigger);
      telemetry.enable(entry.launchAt);
      telemetry.markFirstScreen();
      try {
        const sample=await telemetry.runStandard({fps:60,quality,build,source:'web'},{
          prepare(){crowd();},
          visibleEnemies(){
            let count=0;
            for(const e of run.battle.enemies){
              const p=run.camera.project(e.pos);
              if(p.x>0 && p.x<360 && p.y>0 && p.y<640 && entry.stage.units.get(e.id)?.node.activeInHierarchy) count++;
            }
            return count;
          },
          flash(){crowd();tap();pending=true;},
          dispose(){restoreFollow();}
        });
        // Probe attaches after boot; navigation/startup is outside this sample.
        sample.startupMs=null;
        return sample;
      } finally {
        cc.director.off(cc.Director.EVENT_AFTER_DRAW,trigger);
        telemetry.disable();
      }
    },{quality,build});
    await output('bench-'+quality+'.json',{...result,browser:browser.version(),renderer:stats.renderer,viewport:[360,640]});
    console.log(quality,result.valid,result.frames,result.action,result.longFrames,result.rendering);
    assert.ok(result.valid,'Invalid stress run '+quality);
  }
}
