// Render the review folio directly into a silent side-by-side movie.
import {mkdtemp,readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:http';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {scenes} from './folio-scenes.mjs';

const [chrome,ffmpeg,destination]=process.argv.slice(2);
if(!destination) throw Error('请指定 Chrome、FFmpeg 和成片目录');
const output=resolve(destination);
const stillsOnly=process.argv.includes('--stills');
await mkdir(output,{recursive:true});
const profile=await mkdtemp(join(tmpdir(),'folio-'));
const folder=await mkdtemp(join(output,'frames-'));
const token=randomUUID();

function camera() {
  const addr=location.href;
  const film=document.createElement('canvas');
  film.width=1296;film.height=1080;
  const ctx=film.getContext('2d',{alpha:false});
  const ink='#1e2823',red='#a72316',paper='#f8f6ef',soft='#626962';
  const text=(str,x,y,font,c=ink,align='left')=>{
    ctx.textAlign=align;ctx.font=font;ctx.fillStyle=c;ctx.fillText(str,x,y);
  };
  const rect=(x,y,w,h,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h);};
  const stills=new Set(['0-400','0-600','0-770','0-2040','1-400','1-470','1-550','1-1680','2-420','2-770','3-340','3-780']);
  const send=(name,body)=>fetch(addr+name,{method:'POST',body}).then(r=>{
    if(!r.ok) throw Error('Could not write '+name);
  });
  window.captureFrame=async(i,t,sides,[label,note,cue,end,,reduced,from,to])=>{
    const name=i+'-'+t;
    if(window.stillsOnly && !stills.has(name))return;
    rect(0,0,1296,1080,paper);
    rect(47,23,48,48,red);
    text('0'+(i+1),71,55,'bold 25px Consolas',paper,'center');
    text('无面行者',113,60,'bold 40px KaiTi',ink);
    text(label,320,58,'bold 28px Microsoft YaHei',red);
    text('v0.9.0-rc.2   /   '+String(t).padStart(4,'0')+' ms',1248,56,'23px Consolas',soft,'right');
    const titles=['旧版   /   rc.5','真人比例   /   关墨',i===3?'真人比例   /   低档短墨':'真人比例   /   开墨'];
    const colours=[soft,ink,red];
    for(let j=0;j<3;j++){
      const x=48+410*j;
      rect(x,88,380,2,colours[j]);
      text(titles[j],x+190,122,'bold 22px Microsoft YaHei',colours[j],'center');
      ctx.drawImage(sides[j],x+10,137,360,640);
      const w=i===3?184:144;
      ctx.drawImage(sides[j],360-w,690-w*.49,2*w,w*.98,x,787,380,186);
    }
    rect(48,992,1200,3,'#d4d8cf');rect(48,992,1200*t/end,3,red);
    text(note,48,1045,'22px Microsoft YaHei',ink);
    text('360 × 640   /   下排局部放大   ·   替代敌模',1248,1045,'19px Microsoft YaHei',soft,'right');
    const frame=await new Promise(ok=>film.toBlob(ok,'image/png'));
    if(!window.stillsOnly) await send(name+'.png',frame);
    if(stills.has(name)) await send('still-'+name+'.png',frame);
  };
  window.captureEnd=()=>send('done','');
  window.captureError=e=>send('error',String(e));
}

const html=(await readFile('dist/SJ08-review.html','utf8')).replace('<script>',()=>'<script>window.stillsOnly='+stillsOnly+';('+camera.toString()+')();</script><script>');
let complete,fail;
const done=new Promise((r,j)=>{complete=r;fail=j;});
const server=createServer(async(req,res)=>{
  const key=req.url.slice(token.length+2);
  if(req.url==='/'+token+'/') {
    res.writeHead(200,{'content-type':'text/html;charset=UTF-8'});res.end(html);return;
  }
  if(!req.url.startsWith('/'+token+'/') || req.method!=='POST') {
    res.writeHead(404);res.end();return;
  }
  try {
    const chunks=[];
    for await(const c of req) chunks.push(c);
    const buf=Buffer.concat(chunks);
    if(key==='done') complete();
    else if(key==='error') fail(Error(buf.toString()));
    else if(/^(still-)?\d-\d{1,4}\.png$/.test(key)){
      await writeFile(join(key.startsWith('still-')?output:folder,key),buf);
      if(key.startsWith('still-')) console.log(key);
    }
    res.end('ok');
  } catch(e) {res.writeHead(500);res.end();fail(e);}
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const browser=spawn(chrome,['--headless=new','--enable-gpu','--enable-unsafe-swiftshader','--no-first-run','--no-default-browser-check',
  '--no-proxy-server','--mute-audio','--disable-background-timer-throttling','--disable-renderer-backgrounding',
  '--user-data-dir='+profile,'--force-device-scale-factor=1','--remote-debugging-port=0',
  'http://127.0.0.1:'+server.address().port+'/'+token+'/'],{windowsHide:true,stdio:'ignore'});
const exited=once(browser,'exit');
exited.then(()=>fail(Error('导出窗口已关闭')),fail);
const timeout=setTimeout(()=>fail(Error('出片超时')),335000);
try {await done;}
finally {
  clearTimeout(timeout);
  server.close();
  if(browser.exitCode===null) {
    try {
      const [port,ws]=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).trim().split(/\r?\n/);
      const socket=new WebSocket('ws://127.0.0.1:'+port+ws);
      await once(socket,'open');
      socket.send(JSON.stringify({id:1,method:'Browser.close'}));
      await exited;
    }catch{if(browser.exitCode===null) browser.kill();}
  }
}
if(stillsOnly) {
  console.log('Saved stills to',output);
  process.exit(0);
}
const frames=[];
for(const rate of [1,4]) for(const [i,[name,,,end]]of scenes.entries()){
  console.log(name,rate,frames.length/25,'s');
  for(let t=0;t<end;t+=40/rate)frames.push([i,t,rate]);
}
const list=join(folder,'edit.ffconcat');
await writeFile(list,'ffconcat version 1.0\n'+frames.map(([i,t])=>"file '"+i+'-'+t+".png'").join('\n')+'\n');
const start=frames.findIndex(f=>f[2]===4);
const filter="settb=1/25,setpts=N,drawtext=fontfile=msyh.ttc:fontcolor=0xa72316:fontsize=24:x=620:y=35:text='原速':enable='lt(n,"+start+")',"+
  "drawtext=fontfile=msyh.ttc:fontcolor=0xa72316:fontsize=24:x=590:y=35:text='1/4 速回放':enable='gte(n,"+start+")'";
const r=spawnSync(ffmpeg,['-hide_banner','-loglevel','error','-n','-f','concat','-safe','0','-i',list,'-vf',filter,'-an','-r','25','-frames:v',String(frames.length),'-c:v','libx264','-threads','6','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',join(output,'SJ08-ink.mp4')],{cwd:'C:/Windows/Fonts',stdio:'inherit',windowsHide:true});
if(r.error || r.status!==0) throw Error('视频编码失败');
console.log(frames.length/25,'seconds');
