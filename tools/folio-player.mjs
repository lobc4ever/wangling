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
const scenes=[
  ['跑动折返','右跑时点左侧，观察承重脚和肩背。',500,1100,123],
  ['出刀折返','弦月出手后 40 毫秒点左侧，看袖口的余势。',500,1100,133],
  ['收刀折返','弦月出手后 200 毫秒点左侧，看低身换步。',500,1100,133],
  ['回身弦月','向左折返途中上划，观察起笔、飞白和收锋。',960,1520,219],
  ['蓄斩接跑','长按蓄满松手，随后点右侧，观察浓淡变化。',1000,1620,211],
  ['收势入滚','弦月后同处双点，观察落肩、翻滚和抬脚。',620,1320,154],
  ['迎敌连斩','点前方奔向敌群，看步幅和连斩如何衔接。',700,1820,195],
];
function command(r,t,i) {
  if(i===4) {
    if(t===100) r.press(1,point(180,390));
    if(t===1000) r.release(1,point(180,390));
    if(t===1080) tap(r,301);
  } else if(i===6) {
    if(t===20) tap(r,180,177);
  } else if(i===3) {
    if(t===420) tap(r,301);
    if(t===800) tap(r,59);
    swipe(r,t,960,true);
  } else {
    if(t===20) tap(r,301);
    if(i===1 || i===5) swipe(r,t,460);
    if(i===2) swipe(r,t,300);
    if(i===5) {
      if(t===520 || t===620) tap(r,282,387);
    } else if(t===500) tap(r,59);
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
  return (scene,t,reset,quiet)=>{
    if(reset) run.restart();
    run.reducedEffects=quiet;
    if(t) run.update(20);
    command(run,t,scene);
    world.draw(run);
    const zoom=canvas.width/scenes[scene][4];
    const focus=scene===3?336:scene===4?364:scene===6?333:350;
    ctx.setTransform(zoom,0,0,zoom,canvas.width/2-180*zoom,canvas.height/2-focus*zoom);
    ctx.drawImage(source,0,0,360,640);
    paint(ink,run);
  };
}

export async function folio(builds) {
  try {
    const views=Array.from(document.querySelectorAll('figure canvas'));
    const panels=await Promise.all(builds.map((b,i)=>panel(b,views[i])));
    let scene=0,ms=-20,playing=false,last=0,accum=0;
    const track=el('input[type=range]'),play=el('#play'),quiet=el('#quiet');
    const choose=(n,pause=false)=>{
      scene=n;ms=-20;
      const [name,note,cue,end]=scenes[n];
      el('#label').textContent=name;
      el('#hint').textContent=note;
      el('#cue').style.left=cue*100/end+'%';
      track.max=end;
      [...el('nav').children].forEach((x,i)=>x.setAttribute('aria-pressed',String(n===i)));
      seek(0);
      run(!pause);
    };
    function seek(to,redraw=false){
      const end=scenes[scene][3];
      const goal=Math.max(0,Math.min(end,Math.round(to/20)*20));
      if(goal<ms || redraw) ms=-20;
      while(ms<goal) {
        ms+=20;
        for(const draw of panels) draw(scene,ms,ms===0,quiet.checked);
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
        quiet.checked=i<3;
        choose(i,true);
        for(let t=0;t<=scenes[i][3];t+=20) {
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
    el('#prev').onclick=()=>{run(false);seek(ms-20);};
    el('#next').onclick=()=>{run(false);seek(ms+20);};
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
        if(accum>=20) {
          const delta=Math.floor(accum/20)*20;
          accum-=delta;
          seek(ms>=scenes[scene][3]?0:ms+delta);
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
