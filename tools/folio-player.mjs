// All moves go through the playable input API. Rewind recreates the run
// and replays its history so ink, gait and interrupted turns stay in sync.
const el=selector=>document.querySelector(selector);
const point=(x,y=367)=>({x,y});
const tap=(r,x,y)=>{r.press(1,point(x,y)); r.release(1,point(x,y));};
function swipe(r,t,at,up=false) {
  const target=up?point(180,228):point(288,367);
  if(t===at-80) r.press(1,point(168,367));
  if(t===at-60) r.drag(1,target);
  if(t===at) r.release(1,target);
}
import {scenes} from './folio-scenes.mjs';
function command(r,t,i) {
  if(i===7) {
    if(t===100) r.press(1,point(180,390));
    if(t===1000) r.release(1,point(180,390));
    if(t===1080) tap(r,301);
  } else if(i===8) {
    if(t===20) tap(r,180,177);
  } else if(i===6) {
    if(t===420) tap(r,301);
    if(t===800) tap(r,59);
    swipe(r,t,960,true);
  } else {
    if(t===20) tap(r,301);
    if(i===2 || i===5) swipe(r,t,460);
    if(i===3) swipe(r,t,300);
    if(i===5) {
      if(t===520 || t===620) tap(r,282,387);
    } else if(i!==0 && t===500) tap(r,59);
    if(i===1 || i===4) {
      if(t===680) tap(r,301);
      if(t===1120) tap(r,59);
    }
  }
}
function paper(ctx) {
  const begin=(pts,closed)=>{
    ctx.beginPath();
    for(const v of pts) ctx.lineTo(v.x,v.y);
    if(closed) ctx.closePath();
  };
  return {
    rect({x,y,w,h},ink,r=0){ctx.fillStyle=ink;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();},
    polygon(pts,ink){begin(pts,true);ctx.fillStyle=ink;ctx.fill();},
    path(pts,ink,w,closed){begin(pts,closed);ctx.strokeStyle=ink;ctx.lineWidth=w;ctx.stroke();},
    text(value,x,y,size,ink,align='left') {
      ctx.fillStyle=ink;ctx.font=size+'px "Microsoft YaHei",sans-serif';
      ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(value,x,y);
    }
  };
}
async function panel([make,Run,paint],canvas) {
  const source=document.createElement('canvas');
  source.className='source';
  const factor=window.captureFrame?3:2;
  const density=factor/Math.min(devicePixelRatio,2);
  source.style.width=360*density+'px';
  source.style.height=640*density+'px';
  document.body.append(source);
  const world=await make(source);
  const run=new Run(undefined,()=>.345);
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.lineCap=ctx.lineJoin='round';
  const ink=paper(ctx);
  return (scene,t,reset,quiet,present)=>{
    if(reset) run.restart();
    run.reducedEffects=quiet;
    if(t) run.update(10);
    command(run,t,scene);
    if(!present) return;
    world.draw(run);
    const zoom=canvas.width/scenes[scene][4];
    const focus=scene===6?336:scene===7?364:scene===8?333:350;
    ctx.setTransform(zoom,0,0,zoom,canvas.width/2-180*zoom,canvas.height/2-focus*zoom);
    ctx.drawImage(source,0,0,360,640);
    paint(ink,run);
  };
}

export async function folio(builds) {
  try {
    const views=Array.from(document.querySelectorAll('figure canvas'));
    const panels=await Promise.all(builds.map((b,i)=>panel(b,views[i])));
    let scene=0,ms=-10,playing=false,last=0,accum=0;
    const track=el('input[type=range]'),play=el('#play'),quiet=el('#quiet');
    const choose=(n,pause=false)=>{
      scene=n;ms=-10;
      const [name,note,cue,end,,reduced]=scenes[n];
      quiet.checked=reduced;
      el('#label').textContent=name;
      el('#hint').textContent=note;
      el('#cue').style.left=cue*100/end+'%';
      track.max=end;
      [...el('nav').children].forEach((x,i)=>x.setAttribute('aria-pressed',String(n===i)));
      seek(0);
      run(!pause);
    };
    function seek(to,redraw=false,live=false){
      const end=scenes[scene][3];
      const goal=Math.max(0,Math.min(end,Math.round(to/10)*10));
      if(goal<ms || redraw) ms=-10;
      while(ms<goal) {
        ms+=10;
        // Advance every input tick, but submit only one pair of WebGL
        // frames per refresh in live playback. Export uses all samples.
        const present=!live || ms===goal || ms===0;
        for(const draw of panels) draw(scene,ms,ms===0,quiet.checked,present);
      }
      track.value=ms;
      el('#time').textContent=ms+' / '+end+' ms';
    }
    function run(go) {
      playing=go;
      play.textContent=go?'暂停':'播放';
      last=performance.now();accum=0;
    }
    if(window.captureFrame) {
      for(let i=0;i<scenes.length;i++) {
        choose(i,true);
        for(let t=0;t<=scenes[i][3];t+=10) {
          seek(t);
          await window.captureFrame(i,t,views,scenes[i]);
        }
      }
      return window.captureEnd();
    }
    scenes.forEach(([name],i)=>{
      const b=document.createElement('button');
      b.innerHTML='<span>0'+(i+1)+'</span>'+name;
      b.onclick=()=>choose(i);
      el('nav').append(b);
    });
    play.disabled=false;
    play.onclick=()=>run(!playing);
    el('#prev').onclick=()=>{run(false);seek(ms-10);};
    el('#next').onclick=()=>{run(false);seek(ms+10);};
    el('#again').onclick=()=>choose(scene);
    track.oninput=()=>{run(false);seek(+track.value);};
    quiet.onchange=()=>seek(ms,true);
    document.addEventListener('keydown',e=>{
      if(e.target.matches('input,select,button') && e.key===' ') return;
      const key={'ArrowRight':'#next','ArrowLeft':'#prev',' ':'#play'}[e.key];
      if(key && !e.target.matches('select')) {e.preventDefault();el(key).click();}
    });
    choose(0);
    function tick(now) {
      if(playing && !document.hidden) {
        accum+=Math.min(80,now-last)*Number(el('select').value);
        if(accum>=10) {
          const delta=Math.floor(accum/10)*10;
          accum-=delta;
          seek(ms>=scenes[scene][3]?0:ms+delta,false,true);
        }
      }
      last=now;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  } catch(e) {
    el('#label').textContent='请使用支持 WebGL 2 的桌面浏览器';
    if(window.captureError) window.captureError(String(e));
    else console.error(e);
  }
}
