import assert from 'node:assert/strict';

// Rehearsal only. Use the packaged scene, its HUD and its actual action inputs.
// No custom shader, DrawFrame replacement or externally rendered particles.
export async function run({page,output,capture}) {
  const current=await page.evaluate(()=>{
    const r=entry.run;
    entry.journey.update=()=>{};
    const first=r.battle.enemies[0];
    const current=!!entry.scenery;
    const tick=()=>new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>ok()));
    window.drawn=async()=>{await tick();await tick();};
    window.setup=async(n,units=[],skills={},heroX=0)=>{
      r.restart();
      r.draft.stars={...r.ranks,...skills};
      r.stageIndex=n-1;
      r.enterBattle();
      const b=r.battle;
      b.startedMoving=true;
      b.lessonDone=true;
      b.ms=1700;
      b.player={x:heroX,z:-4};
      b.facing={x:Math.sin(1.83),z:Math.cos(1.83)};
      b.arrivals.slice(b.cursor).forEach(a=>a.due+=30000);
      b.enemies=units.map(([kind,x,z,mark=false,ang=-1.15],i)=>({...first,id:i+101,kind,warning:null,
        pos:{x,z:z-4},facing:{x:Math.sin(ang),z:Math.cos(ang)},hp:500,maxHp:500,
        recovery:99999,walking:false,markUntil:mark?b.ms+2600:0,spawnedAt:0}));
      r.camera.follow(b.player);
      do {await tick();} while(!entry.failed && (entry.loading || entry.lastBattle!==b));
      if(entry.failed || (current && entry.scenery.model!==b.stage.model)) throw Error('Load '+n);
      await drawn();
    };
    window.snapshot=async(ms)=>{
      const b=r.battle;
      if(ms<0 || ms>100 || ms%10!==0)throw Error('Bad frame increment');
      r.update(ms);
      await drawn();
      const frame=entry.stage.frame;
      if(current && (!entry.paint.worldSkills || frame.skills!==b.effects || frame.chargeAt!==b.chargeAt))
        throw Error('Stale or missing world skill channel');
      const hero=entry.stage.hero, binding=hero.binding.pose;
      const origin=binding.root.origin;
      if(Math.abs(origin.y)>.001 || Math.hypot(origin.x-b.player.x,origin.z-b.player.z)>.001)
        throw Error('Actor detached');
      const clip=hero.clip;
      return {ms:b.ms,clip,poseMs:hero.elapsed,skill:frame.hero.skillPose,focus:r.camera.focus,
        action:b.action?.kind,chargeAt:b.chargeAt,impact:r.impact?.start,
        effects:b.effects.map(e=>({kind:e.kind,t:b.ms-e.at,radius:e.radius,beat:e.beat,hits:e.contacts?.length})),
        vertices:entry.stage.vfx.system.geometry.vertices,draw:cc.director.root.device.numDrawCalls};
    };
    return current;
  });
  const scene=async (n,units=[],cards={},x=0)=>page.evaluate(args=>setup(...args),[n,units,cards,x]);
  const tick=()=>page.evaluate(()=>drawn());
  const hud=async show=>page.evaluate(async value=>{entry.hudNode.active=value;await drawn();},show);
  const proof={current,stages:[],sequences:{}};
  for(let n=1;n<=5;n++){
    await scene(n,[['soldier',-1.75,-3,false,.6],['soldier',1.62,-2.13,false,-.45],['soldier',.4,-4.6,false,.2]]);
    await capture('map-'+n);
    await hud(false);await capture('scroll-'+n);await hud(true);
    await page.touchscreen.tap(39,37);await tick();
    const record=await page.evaluate(()=>({yaw:entry.run.camera.yaw,model:entry.run.battle.stage.model,
      active:entry.scenery?.model,quality:entry.scenery?.quality}));
    assert.ok(Math.abs(record.yaw-Math.PI/4)<.001);
    proof.stages.push(record);
    await capture('turn-'+n);
  }
  await scene(1,[['soldier',1.17,0,false,-1.9]]);
  await capture('scale-ink');
  await page.evaluate(()=>{entry.run.ink='off';});
  await tick();
  await capture('scale');
  await page.evaluate(()=>{entry.run.ink='high';});
  await scene(20,[['soldier',-1.5,0,false,.7],['spear',1.4,0],['general',-2.3,-2.9,false,.65],['lord',2,-3.4,false,-.35]]);
  const sizes=await page.evaluate(()=>{
    const s=entry.stage, h=s.hero;
    return {hero:h.node.scale.x,head:h.head?.scale.x,foes:[...s.units.values()].map(u=>[u.kind,u.node.scale.x]),
      edge:h.binding.pose.edge.origin,root:h.binding.pose.root.origin,groundY:h.node.worldPosition.y};
  });
  if(current) {
    assert.ok(Math.abs(sizes.hero*1.963-1.36)<.0001 && sizes.head>.519 && sizes.head<.521);
    assert.ok(sizes.foes.every(([,scale])=>scale===1) && sizes.groundY===0);
  }
  proof.sizes=sizes;
  await capture('roster');
  await hud(false);await capture('roster-clean');await hud(true);

  for(const name of ['crescent','shock','charge','execute','auto','return','echo']) {
    const foes={execute:[['soldier',1.45,-2.45,true]],auto:[['soldier',.6,-1.2]],return:[['soldier',.11,-2.45]]};
    const cards={charge:{fracture:3},return:{return:3,sigil:2},echo:{echo:3}};
    await scene(name==='auto'?2:4,foes[name],cards[name]);
    await page.evaluate(name=>{
      const r=entry.run,b=r.battle;
      const tap=(x,y)=>{r.press(71,{x,y});r.release(71,{x,y});};
      if(name==='crescent'||name==='return'){
        if(name==='return')b.enemies[0].crackedUntil=b.ms+2000;
        r.press(71,{x:180,y:372});r.drag(71,{x:185,y:216});r.release(71,{x:185,y:216});
      } else if(name==='shock'||name==='echo') {
        b.rage=100;tap(180,598);
      } else if(name==='charge'){
        r.press(71,{x:164,y:331});
        for(let i=0;i<9;i++)r.update(100);
      } else if(name==='execute')tap(65,593);
      else if(name==='auto') b.move({x:0,z:-17});
    },name);
    if(name==='charge') {
      const pose=await page.evaluate(()=>snapshot(0));
      assert.ok(pose.chargeAt!=null);
      await capture('gather');
      await page.evaluate(()=>entry.run.release(71,{x:164,y:331}));
    }
    const sequences={crescent:440,shock:640,charge:440,execute:400,auto:760,return:560,echo:1000};
    const frames=proof.sequences[name]=[];
    const step=current?20:80;
    for(let t=0;t<=sequences[name];t+=step) {
      const frame=await page.evaluate(dt=>snapshot(dt),t===0?0:step);
      frames.push(frame);
      if(name==='auto'||name==='return'||name==='echo'){
        if(!current || t%40!==0)continue;
      }
      await capture(name+'-'+String(t).padStart(3,'0'));
    }
    const effects=frames.flatMap(f=>f.effects);
    assert.ok(effects.some(e=>e.kind===name),'No '+name);
    if(name==='charge')assert.ok(effects.some(e=>e.kind==='fracture'));
    if(name==='return')assert.ok(effects.some(e=>e.kind==='blade'));
    if(name==='auto')assert.deepEqual([...new Set(effects.filter(e=>e.kind==='auto').map(e=>e.beat))],[0,1,2]);
    if(name==='shock' && current) {
      const i=frames.findIndex(f=>f.impact);
      assert.equal(i,6);
      assert.equal(frames[i].poseMs,frames[i+1].poseMs);
      assert.ok(frames[i+2].poseMs>frames[i].poseMs && frames[i+1].focus.x!==frames[i].focus.x);
      assert.ok(effects.every(e=>!e.hits));
    }
    console.log(name,'frames',frames.length,'vertices',Math.max(...frames.map(f=>f.vertices)));
    await output('visual.json',proof);
  }
  if(!current)return;

  // Read every pixel at the four limits of every map at each 45 degree stop.
  // A magenta clear exposes scenery seams. Hide actors and UI for this check only.
  const matrix=[];
  for(let n=1;n<=5;n++) {
    await scene(n);
    const checks=await page.evaluate(async()=>{
      const gl=cc.director.root.device.gl, w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
      const pixels=new Uint8Array(w*h*4), control=new Uint8Array(pixels.length);
      const r=entry.run,b=r.battle,c=entry.scenery.camera;
      entry.actors.active=false;
      entry.hudNode.active=false;
      const bars=entry.barsNode.getComponent(cc.Camera);
      const original=c.clearColor.clone(),matte=bars.clearColor.clone();
      const expose=(color,target)=>{
        c.clearColor=color;
        bars.clearColor=color;
        return new Promise(ok=>cc.director.once(cc.Director.EVENT_AFTER_DRAW,()=>{
          gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,target);ok();
        }));
      };
      const results=[];
      const bounds=b.stage.bounds;
      for(let k=0;k<4;k++) {
        b.player={x:k&1?bounds.right:bounds.left,z:k&2?bounds.north:bounds.south};
        for(let i=0;i<8;i++){
          r.camera.yaw=i*Math.PI/4;r.camera.follow(b.player);
          await expose(new cc.Color(255,0,255,255),pixels);
          await expose(new cc.Color(0,255,0,255),control);
          let seam=0,black=0,error=0,blackBorder=0,uncovered=0;
          for(let j=0;j<pixels.length;j+=4) {
            if(pixels[j]!==control[j] || pixels[j+1]!==control[j+1] || pixels[j+2]!==control[j+2])uncovered++;
            if(pixels[j]>240 && pixels[j+1]<20 && pixels[j+2]>240)seam++;
            if(pixels[j]<2 && pixels[j+1]<2 && pixels[j+2]<2){
              black++;
              const x=(j/4)%w,y=Math.floor(j/4/w);
              if(x===0 || x===w-1 || y===0 || y===h-1)blackBorder++;
            }
          }
          for(const x of [60,180,310])for(const y of [185,390,522]) {
            const world=r.camera.ground({x,y});
            for(const lens of [entry.battleCamera,c]){
              const v=lens.worldToScreen(new cc.Vec3(world.x,0,world.z));
              error=Math.max(error,Math.hypot(v.x*360/w-x,(h-v.y)*640/h-y));
            }
          }
          // A brush stroke can be black, even on the perimeter. A hole
          // changes colour when the two backing colours change.
          results.push({model:b.stage.model,k,yaw:i*45,w,h,seam,black,blackBorder,uncovered,error});
        }
      }
      entry.hudNode.active=true;entry.actors.active=true;c.clearColor=original;bars.clearColor=matte;
      return results;
    });
    matrix.push(...checks);
    await output('edge-check.json',matrix);
    assert.ok(checks.every(m=>m.seam===0 && m.uncovered===0 && m.error<.01),'Coverage '+n);
  }
  assert.equal(matrix.length,160);
}
