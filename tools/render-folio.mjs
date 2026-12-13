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
  film.width=1440;film.height=810;
  const ctx=film.getContext('2d',{alpha:false});
  const ink='#1e2823',red='#a72316',paper='#f8f6ef',soft='#626962';
  const text=(str,x,y,font,c=ink,align='left')=>{
    ctx.textAlign=align;ctx.font=font;ctx.fillStyle=c;ctx.fillText(str,x,y);
  };
  const rect=(x,y,w,h,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h);};
  const stills=new Set(['0-150','0-420','0-830','0-1730','1-620','1-730','1-970','2-590','2-710',
    '3-600','4-440','4-830','4-1370','5-850','5-1210','6-1030','7-1420','8-850']);
  const send=(name,body)=>fetch(addr+name,{method:'POST',body}).then(r=>{
    if(!r.ok) throw Error('Could not write '+name);
  });
  window.captureFrame=async(i,t,sides,[label,note,cue,end,,reduced,from,to])=>{
    const name=i+'-'+t;
    if(!stills.has(name) && (window.stillsOnly || (t%20 && (t<from || t>=to)))) return;
    rect(0,0,1440,810,paper);
    rect(44,30,46,46,red);
    text('0'+(i+1),67,61,'bold 25px Consolas',paper,'center');
    text('无面行者',110,68,'bold 43px KaiTi',ink);
    text('水墨掠行',315,66,'26px Microsoft YaHei',soft);
    text('SJ–08    /    松江古渡',1396,66,'25px Microsoft YaHei',ink,'right');
    for(let side=0;side<2;side++) {
      const x=44+side*692;
      text(side?'水墨掠行    v0.8.0-rc.5':'原版    v0.8.0-rc.4',x,122,'bold 25px Microsoft YaHei',side?red:ink);
      rect(x,136,660,4,side?red:ink);
      ctx.drawImage(sides[side],x,140);
    }
    rect(44,644,1352,3,'#dcdcd2');
    rect(44,644,1352*t/end,3,red);
    rect(44+1352*cue/end,638,3,15,red);
    text(label,44,710,'bold 39px KaiTi',red);
    text(note,289,707,'26px Microsoft YaHei');
    text(String(t).padStart(4,'0')+' ms',1396,707,'26px Consolas',soft,'right');
    rect(44,738,1352,1,'#9c9c8e');
    text(reduced?'减弱特效    /    同一组操作与机位':'完整特效    /    同一组操作与机位',44,781,'23px Microsoft YaHei',soft);
    text('战斗局部放大    ·    替代敌模',1396,781,'22px Microsoft YaHei',soft,'right');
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
const browser=spawn(chrome,['--headless=new','--enable-gpu','--no-first-run','--no-default-browser-check',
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
for(const [i,[name]] of scenes.entries()) {
  const [,,,end,,,from,to]=scenes[i];
  console.log(name,frames.length/50,'s');
  for(let t=0;t<end;t+=20) frames.push([i,t,1]);
  for(let t=from;t<to;t+=10) frames.push([i,t,2]);
}
const list=join(folder,'edit.ffconcat');
await writeFile(list,'ffconcat version 1.0\n'+frames.map(([i,t])=>"file '"+i+'-'+t+".png'").join('\n')+'\n');
const speed=scenes.flatMap((_,i)=>{
  const a=frames.findIndex(f=>f[0]===i && f[2]===2),b=frames.findLastIndex(f=>f[0]===i);
  return a<0?[]:['between(n,'+a+','+b+')'];
}).join('+');
const filter="settb=1/50,setpts=N,drawtext=fontfile=msyh.ttc:fontcolor=0xa72316:fontsize=23:x=686:y=44:text='原速':enable='not("+speed+")',"+
  "drawtext=fontfile=msyh.ttc:fontcolor=0xa72316:fontsize=23:x=642:y=44:text='1/2 速回放':enable='"+speed+"'";
const r=spawnSync(ffmpeg,['-hide_banner','-loglevel','error','-n','-f','concat','-safe','0','-i',list,'-vf',filter,'-an','-r','50','-frames:v',String(frames.length),'-c:v','libx264','-threads','6','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',join(output,'SJ08-glide.mp4')],{cwd:'C:/Windows/Fonts',stdio:'inherit',windowsHide:true});
if(r.error || r.status!==0) throw Error('视频编码失败');
console.log(frames.length/50,'seconds');
