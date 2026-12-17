import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {shapes,qualities,sides,moments,visiblePixels,checkWarnings} from '../qa-suite/warnings.mjs';

export async function run({page,output,dest,capture}) {
  await mkdir(resolve(dest,'rgba'),{recursive:true});
  const index={schema:1,cases:[]},extended={schema:1,cases:[]};
  const metrics=[];
  await page.evaluate(()=>{
    const {stage,run}=entry;
    entry.journey.update=()=>{};
    const fx=stage.vfx;
    const draw=fx.render.bind(fx);
    const gl=cc.director.root.device.gl;
    const drawElements=gl.drawElements.bind(gl);
    let raw=false,visible=false,drawn=false,tells=[];
    gl.drawElements=(mode,n,type,offset)=>{
      // Counterfactual only. Alter the depth function for the single warning IA
      // and restore it before any subsequent actor or HUD draw.
      if(raw && n===fx.system.geometry.elements && n>0) {
        const func=gl.getParameter(gl.DEPTH_FUNC);
        gl.depthFunc(gl.ALWAYS);
        drawElements(mode,n,type,offset);
        gl.depthFunc(func);
        drawn=true;
        return;
      }
      drawElements(mode,n,type,offset);
    };
    const meshes=stage.hero.node.getComponentsInChildren('cc.SkinnedMeshRenderer').filter(m=>m.enabled);
    fx.render=f=>draw({...f,enemies:undefined,warnings:visible?tells:undefined});
    window.pose=async ({quality,side,moment,level})=>{
      qaReset(run,3,level);
      const b=run.battle;
      run.ink=quality==='medium'?'mid':quality==='low'?'high':quality;
      run.reducedEffects=quality==='low';
      b.startedMoving=true;
      run.camera.follow(b.player);
      b.enemies.forEach((e,i)=>{
        e.recovery=90000;
      });
      b.advance(180);
      if(!b.roll({x:b.player.x+(side==='left'?-4:4),z:b.player.z-1}))throw Error('Roll refused');
      b.advance(moment==='during-flash'?110:240);
      run.camera.follow(b.player);
      // Place the crowd after following the roll. Perspective projects the
      // near and far ranks differently; all 24 feet must stay in frame.
      b.enemies.forEach((e,i)=>{
        e.pos=run.camera.ground({x:40+(i%6)*56,y:i<12?176+Math.floor(i/6)*46:459+Math.floor((i-12)/6)*46});
      });
      do {
        await new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>ok()));
      } while(!entry.failed && (entry.loading || entry.lastBattle!==b));
      if(entry.failed || entry.scenery.model!==b.stage.model) throw Error('Landscape '+level);
      const visibleEnemies=b.enemies.filter(e=>{
        const p=run.camera.project(e.pos);
        return p.x>0 && p.x<360 && p.y>0 && p.y<640 && stage.units.get(e.id)?.node.activeInHierarchy;
      });
      if(fx.quality!==quality || stage.units.size!==24 || visibleEnemies.length!==24) throw Error('Quality or crowd');
    };
    window.expose=async shape=>{
      const b=run.battle;
      const {x,z}=b.player;
      const common={start:b.ms-300,impact:b.ms+250};
      const ring={...common,pos:{x:x-1.1,z:z-.7},radius:1.1};
      const line={...common,pos:{x:x-.32,z:z-3.6},direction:{x:0,z:1},radius:.32,reach:6.4};
      const byShape={
        'double-ring':[ring,{...ring,pos:{x:x+.98,z:z-.3},impact:b.ms+490}],
        circle:[ring],sweep:[{...ring,move:'sweep'}],
        sector:[{...common,pos:{x,z:z+1.2},direction:{x:0,z:-1},radius:1.88,degrees:105,move:'fan'}],
        line:[{...line,move:'line'}],push:[{...line,move:'push'}],shot:[{...line,move:'shot'}],
        'parallel-lines':[{...line,move:'volley',side:'L'},
          {...line,pos:{x:line.pos.x+2.84,z:line.pos.z},move:'volley',side:'R',impact:b.ms+700}],
      };
      tells=byShape[shape];
      const width=168,height=156;
      const center=run.camera.project(b.player,.6);
      const x0=Math.round(center.x-width/2), y0=Math.round(640-center.y-height/2);
      function read() {
        const pixels=new Uint8Array(width*height*4);
        gl.readPixels(x0,y0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        let s='';
        for(let i=0;i<pixels.length;i+=8192)s+=String.fromCharCode(...pixels.subarray(i,i+8192));
        return btoa(s);
      }
      const shot=()=>new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>ok(read())));
      raw=false;visible=false;
      for(const mesh of meshes) mesh.enabled=false;
      const background=await shot();
      for(const mesh of meshes) mesh.enabled=true;
      const noWarning=await shot();
      visible=true;raw=true;drawn=false;
      const rawWarning=await shot();
      if(!drawn) throw Error('Missing depth control');
      raw=false;
      const real=await shot();
      return {background,noWarning,rawWarning,real,width,height,x0,y0,enemyCount:stage.units.size,warningCount:fx.system.warnings.drawn};
    };
  });
  for (let level=1;level<=5;level++) {
    index.cases=[];extended.cases=[];
    const prefix=level===1?'':'stage'+level+'-';
    for (const quality of qualities) for(const side of sides) for(const moment of moments) {
      await page.evaluate(args=>pose(args),{quality,side,moment,level});
      for(const shape of [...shapes,'sweep','push','shot']){
        const data=await page.evaluate(s=>expose(s),shape);
        const {width,height,x0,y0,enemyCount,warningCount}=data;
        const key=prefix+[shape,quality,side,moment].join('-');
        const row={level,shape,quality,side,moment,width,height,x0,y0,enemyCount,warningCount};
        const pixels={};
        for(const label of ['background','noWarning','rawWarning','real']) {
          const file='rgba/'+key+'-'+label+'.rgba';
          row[label]=file;
          pixels[label]=Buffer.from(data[label],'base64');
          await writeFile(resolve(dest,file),pixels[label]);
        }
        const m=visiblePixels(pixels.real,pixels.noWarning,pixels.background);
        const raw=visiblePixels(pixels.rawWarning,pixels.noWarning,pixels.background);
        if(m.overlap || m.actor<=100 || m.warning<=150 || !raw.overlap)console.log('Mismatch',key,m,raw);
        metrics.push({key,level,...m,rawOverlap:raw.overlap});
        (shapes.includes(shape)?index:extended).cases.push(row);
        if(shape==='double-ring' && side==='right' && moment==='during-flash')await capture(prefix+'rings-'+quality);
      }
    }
    await output(prefix+'warning-index.json',index);
    await output(prefix+'extra-index.json',extended);
    await output('warning-metrics.json',metrics);
    checkWarnings(dest,index);
    console.log('Landscape',level,'128 real + 384 control exposures OK');
  }
  assert.equal(metrics.length,640);
  assert.ok(metrics.every(m=>m.actor>100 && m.warning>150 && m.rawOverlap>0 && m.overlap===0));
  console.log('640 real + 1920 control exposures OK');
}
