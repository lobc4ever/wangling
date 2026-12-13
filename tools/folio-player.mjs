import {scenes,command,reset} from './folio-scenes.mjs';
const el=selector=>document.querySelector(selector);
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
async function panel([make,Run,paint],canvas,which) {
  const source=document.createElement('canvas');
  source.className='source';
  const factor=window.captureFrame?2:1.5;
  const density=factor/Math.min(devicePixelRatio,2);
  source.style.width=360*density+'px';
  source.style.height=640*density+'px';
  document.body.append(source);
  const world=await make(source);
  const run=new Run(undefined,()=>.345);
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.lineCap=ctx.lineJoin='round';
  const ink=paper(ctx);
  return (scene,t,first,grade,present)=>{
    if(first)reset(run,scene);
    run.ink=which===1?'off':grade==='mid'?'mid':'high';
    run.reducedEffects=which===2&&grade==='low';
    if(t)run.update(10);
    command(run,t,scene);
    if(!present){world.step(run);return;}
    const hero=world.draw(run);
    const zoom=el('#zoom').checked && !window.captureFrame;
    const height=zoom?742:1280;
    if(canvas.height!==height)canvas.height=height;
    const scale=zoom?720/(scene===3?228:155):2;
    ctx.setTransform(scale,0,0,scale,360-180*scale,height/2-(zoom?345:320)*scale);
    ctx.drawImage(source,0,0,360,640);paint(ink,run,hero);
    return {count:run.battle.enemies.length,ms:run.battle.ms,view:run.camera.focus};
  };
}

export async function folio(builds) {
  try {
    const views=Array.from(document.querySelectorAll('figure canvas'));
    const panels=await Promise.all(builds.map((b,i)=>panel(b,views[i],i)));
    let scene=0,ms=-10,playing=false,last=0,accum=0;
    const track=el('input[type=range]'),play=el('#play'),grade=el('#ink');
    const choose=(n,pause=false)=>{
      scene=n;ms=-10;
      const [name,note,cue,end]=scenes[n];
      el('#views').classList.toggle('zoom',el('#zoom').checked);
      el('#grade').textContent={high:'D',mid:'C',low:'E'}[grade.value];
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
        // Advance every input tick, but submit only one set of WebGL
        // frames per refresh in live playback. Export uses all samples.
        const present=!live || ms===goal || ms===0;
        const results=panels.map(draw=>draw(scene,ms,ms===0,grade.value,present));
        if(present && results.some(v=>JSON.stringify(v)!==JSON.stringify(results[0])))throw Error('回放机位或时间不一致');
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
        grade.value=i===3?'low':'high';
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
    el('#prev').onclick=()=>{run(false);seek(ms-10,false,true);};
    el('#next').onclick=()=>{run(false);seek(ms+10);};
    el('#again').onclick=()=>choose(scene);
    track.oninput=()=>{run(false);seek(+track.value,false,true);};
    grade.onchange=el('#zoom').onchange=()=>{
      el('#grade').textContent={high:'D',mid:'C',low:'E'}[grade.value];
      el('#views').classList.toggle('zoom',el('#zoom').checked);
      const current=ms;ms=-10;seek(current,false,true);
    };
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
