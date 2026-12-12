// Companion to campaign-smoke. Runs only in the isolated test browser, never bundled in either game.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

async function pressure() {
  const { director, Director } = await System.import('cc');
  const run = entry.run;
  run.restart();
  const b = run.battle;
  // Same 24 real actors on both builds. Suppress attrition only in this benchmark.
  for (let n = 0; n < 650; n++) {
    for (const e of b.enemies) e.recovery = 90000;
    run.update(100);
  }
  if (b.enemies.length !== 24 || b.pending !== 42) throw Error('pressure fixture');
  b.startedMoving = true;
  b.health = 100;
  b.enemies.forEach((e,i) => {
    e.pos = run.camera.ground({ x: 45 + i%6*54, y: [194,272,334,454][Math.floor(i/6)] });
    e.recovery = b.ms;
    e.maxHp = e.hp = 100000;
  });
  const gl = document.querySelector('#GameCanvas').getContext('webgl2');
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  const renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
  const origin = {...b.player}, ticks = [], threats = new Set(), hits = new Set();
  let frame = -60;
  return new Promise(resolve => {
    function sample() {
      if (frame >= 0) ticks.push(performance.now());
      if (frame === 3600) {
        director.off(Director.EVENT_AFTER_DRAW, sample);
        const frames = ticks.slice(1).map((v,i)=>+(v-ticks[i]).toFixed(3));
        const sorted = [...frames].sort((a,b)=>a-b);
        resolve({ renderer, width:gl.drawingBufferWidth, height:gl.drawingBufferHeight, count:b.enemies.length,
          ms:b.ms - 65000, threats:threats.size, attacks:hits.size, hpSum:b.enemies.reduce((s,e)=>s+e.hp,0),
          fps:1000*frames.length/(ticks.at(-1)-ticks[0]), p95:sorted[Math.ceil(sorted.length*0.95)-1],
          over33:frames.filter(v=>v>33.334).length, frames });
        return;
      }
      if (frame >= 0) {
        if (frame % 9 === 0) {
          const a = frame * 0.026;
          b.move({ x:origin.x + 2.5*Math.cos(a), z:origin.z + 2.5*Math.sin(a) });
        }
        if (frame % 150 === 25) b.crescent(b.heading);
        if (frame % 180 === 94) b.roll(origin);
        if (frame % 240 === 176) b.shock();
        run.update((frame+1)*1000/60 - frame*1000/60);
        b.health = 100;
        for (const e of b.enemies) if (e.warning) threats.add(e.id+':'+e.warning.start);
        for (const e of b.effects) if (['auto','crescent','shock'].includes(e.kind)) hits.add(e.kind+e.at);
      }
      frame++;
    }
    director.on(Director.EVENT_AFTER_DRAW, sample);
  });
}

export function turnSequence(run,frame) {
  if(!frame) run.restart();
  else run.update(20);
  const b=run.battle;
  const redirect = (x,z)=>b.move({x:b.player.x+x,z:b.player.z+z});
  if(frame===0) redirect(2,0);
  if(frame===9) redirect(0,-3);
  if(frame===16) redirect(-2,0);
  if(frame===24) redirect(0,2);
  if(frame===32) redirect(1,0);
  if(frame===41) redirect(-1,0);
  if(frame===45) run.press(1,{x:180,y:393});
  if(frame===47) run.drag(1,{x:180,y:262});
  if(frame===50) run.release(1,{x:180,y:262});
  if(frame===67) redirect(1,1);
  if(frame===80) redirect(0,-2);
}

async function setupFilm() {
  const { director, Director } = await System.import('cc');
  // The unmodified game schedules its own sounds. Render the same Web Audio nodes against
  // the capture clock, not against the time the PNG encoder or disk happened to take.
  const audio = new OfflineAudioContext(1,48000*26,48000);
  const clock = { time:0 };
  const virtual = new Proxy(audio,{get(target,k) {
    if (k === 'currentTime') return clock.time;
    const value = target[k];
    return typeof value === 'function' ? value.bind(target) : value;
  }});
  window.AudioContext = class { constructor(){return virtual;} };
  entry.journey.settings.vibrate = false;
  const run = entry.run, start = {x:180,y:390};
  const tap = p => { run.press(1,p); run.release(1,p); };
  window.grabFrame = async index => {
    const part = Math.floor(index/100), frame = index%100;
    clock.time = index/50;
    if (part>=8) {
      if (!frame) {
        const sound=entry.journey.host.feedback;
        entry.journey.host.feedback=undefined;
        run.restart();
        for(let n=8;n<part;n++) {
          while(run.battle.phase==='battle' && run.battle.ms<130000) {
            replay.playStep(run.battle); run.update(20);
          }
          if(!run.offer || !run.claimOffer(run.offer,0)) throw Error('no stage for film');
        }
        entry.journey.host.feedback=sound;
        const b=run.battle;
        const x=part===8 || part===10 ? -20 : 20;
        b.move({x,z:b.player.z});
      } else run.update(20);
      if(frame===82) run.activate('turn');
    } else if (part===7) turnSequence(run,frame);
    else if (!frame) {
      run.restart();
      if (part === 5 || part === 6) {
        // Pre-roll real enemies and acquire rage through gameplay, without adding any stats.
        const sound = entry.journey.host.feedback;
        entry.journey.host.feedback = undefined;
        for (let n=0; n<(part===5 ? 96 : 471); n++) {
          replay.playStep(run.battle);
          run.update(20);
        }
        entry.journey.host.feedback = sound;
      }
    } else advanceJourney(20);
    const b = run.battle;
    if (part === 0 && frame === 0) tap({x:190,y:233});
    if (part === 5) replay.playStep(b);
    if (part === 6) {
      if (frame === 40) run.activate('shock');
      else if (frame < 40) replay.playStep(b);
    }
    if (part === 1 || part === 2) {
      const end = {x:180,y:part === 1 ? 510 : 260};
      if (frame === 45) run.press(1,start);
      if (frame === 47) run.drag(1,end);
      if (frame === 50) run.release(1,end);
    }
    if (part === 3 && frame === 15) run.press(1,start);
    if (part === 3 && frame === 70) run.release(1,start);
    if (part === 4 && (frame === 22 || frame === 29)) tap({x:58,y:331});
    const canvas = document.querySelector('#GameCanvas');
    return new Promise(resolve => director.once(Director.EVENT_AFTER_DRAW, () =>
      resolve({ png:canvas.toDataURL('image/png').split(',')[1], ms:b.ms, kills:b.kills, hp:b.health,
        stage:b.stage.number, player:{...b.player}, yaw:run.camera.yaw, focus:{...run.camera.focus},
        effects:b.effects.filter(e=>e.at>=b.ms-10).map(e=>e.kind) })));
  };
  window.grabAudio = async () => {
    const wave = (await audio.startRendering()).getChannelData(0);
    const raw = new Uint8Array(Int16Array.from(wave,v=>Math.max(-32767,Math.min(32767,v*32767))).buffer);
    let s = '';
    for(let i=0;i<raw.length;i+=16384) s += String.fromCharCode(...raw.subarray(i,i+16384));
    return btoa(s);
  };
  return true;
}

export async function measure({evalPage,screenshots,send,mode}) {
  const save = (name,data) => writeFile(join(screenshots,name),data);
  if (mode === 'fps') {
    const report = await evalPage('('+pressure.toString()+')()');
    report.browser = (await send('Browser.getVersion')).product;
    await save('dynamic.json',JSON.stringify(report));
    const {frames,...summary} = report;
    console.log(summary);
    if (report.count !== 24 || report.ms !== 60000 || !report.attacks || !report.threats) throw Error('pressure sample');
  } else if (mode === 'film') {
    await evalPage('window.turnSequence = ('+turnSequence.toString()+'); true;');
    await evalPage('('+setupFilm.toString()+')()');
    const log = [];
    for(let n=0;n<1300;n++){
      const {png,...record} = await evalPage('grabFrame('+n+')');
      await save('f'+String(n).padStart(4,'0')+'.png',Buffer.from(png,'base64'));
      log.push(record);
    }
    const pcm = await evalPage('grabAudio()');
    await save('sound.pcm',Buffer.from(pcm,'base64'));
    await save('frames.json',JSON.stringify(log));
    console.log('1300 frames at 50 Hz', log.filter(r=>r.effects.length));
  } else throw Error('use YANJIN_CAPTURE=film or fps');
}
