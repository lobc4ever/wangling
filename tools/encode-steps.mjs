// Build a silent comparison from the two public WebGL runs. Every frame
// is a captured 10 ms sample. The last pass holds the eight roll poses.
import { spawnSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { readFileSync, writeFileSync, unlinkSync, mkdtempSync, rmdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const [ffmpeg,font,before,after,output]=process.argv.slice(2);
if(!output) throw Error('需要 ffmpeg、中文字体、旧版和新版逐帧目录及输出视频名');
assert.deepEqual(readFileSync(join(before,'steps.json')),readFileSync(join(after,'steps.json')));
const frames=[], cues=[];
function add(from,to,step,repeat,caption,focus) {
  const start=frames.length;
  for(let t=from;t<=to;t+=step)
    for(let i=0;i<repeat;i++) frames.push(t);
  cues.push({start,end:frames.length-1,caption,focus});
}
add(0,1780,20,1,'原速    /    松江古渡','点右侧起跑，折返后双点翻滚');
add(0,420,10,2,'1/4 速    /    掠步','双尾分开，衣摆挑起飞白');
add(430,830,10,2,'1/4 速    /    回身','长尾留在来向，地墨沿脚边断开');
add(840,1250,10,2,'1/4 速    /    再折返','先看短尾转向，再看长尾跟上');
add(1260,1450,10,2,'1/4 速    /    贴地翻滚','收腿过肩，墨线贴着地面回卷');
add(1460,1800,10,2,'1/4 速    /    落脚接跑','碎墨留在脚后，巾尾重新拉开');
const marks=[0,40,70,110,140,170,200,240];
const notes=['压身   双尾在身后展开','撑地   前手向下，后脚推地','提足   双脚收拢，宽笠侧转',
  '落肩   靴尖翻到肩上方','过背   脚越过肩线，墨痕回钩','送脚   重心下沉，笠檐抬起',
  '落脚   双膝压低，碎墨后落','接步   前膝提起，长尾回落'];
marks.forEach((t,i)=>add(1260+t,1260+t,10,28,'翻滚    /    +'+t+' ms',notes[i]));
add(1510,1800,10,4,'1/8 速    /    +250 ms 起','恢复跑动，地上的墨点逐渐消散');
const dir=mkdtempSync(join(dirname(resolve(output)),'frame-list-'));
const lists=[];
function source(folder) {
  const path=join(dir,lists.length+'.ffconcat');
  const rows=frames.map(t=>"file '"+resolve(folder,'t'+t+'.png').replaceAll('\\','/').replaceAll("'","'\\''")+"'");
  writeFileSync(path,['ffconcat version 1.0',...rows,''].join('\n'));
  lists.push(path);
  return ['-f','concat','-safe','0','-i',path];
}
const black='0x1d2422', red='0xb52215', paper='0xfaf8f2';
function line(value,x,y,size,color=black,when='1') {
  return "drawtext=fontfile="+basename(font)+":text='"+value+"':x="+x+":y="+y+
    ":fontsize="+size+":fontcolor="+color+":enable='"+when+"'";
}
const filters=[
  '[0:v]settb=1/50,setpts=N,pad=656:512:0:0:'+paper+'[left];[1:v]settb=1/50,setpts=N[right];'+
    '[left][right]hstack,pad=1344:768:32:120:'+paper,
  line('无面行者    /    俯视对照',32,20,32),
  line('SJ-08      松江古渡     ·     同一组点按与机位',884,29,21),
  line('旧版    v0.7.0-rc.1',32,75,25),
  line('新版    v0.8.0-rc.1',688,75,25,red),
  'drawbox=x=32:y=111:w=624:h=3:color='+black+':t=fill',
  'drawbox=x=688:y=111:w=624:h=3:color='+red+':t=fill',
  ...cues.flatMap(({start,end,caption,focus})=>{
    const when='between(n,'+start+','+end+')';
    return [line(caption,32,655,32,red,when), line(focus,688,655,30,black,when)];
  }),
  'drawbox=x=32:y=705:w=1280:h=2:color='+black+':t=fill',
  line('公开版  WebGL 2    /    画布局部放大，使用替代敌模',32,723,20),
  line('每 10 毫秒采样一次    ·    翻滚 240 毫秒',936,723,20),
].join(',');
try {
  const args=['-hide_banner','-loglevel','error','-n',...source(before),...source(after),
    '-filter_complex',filters,'-an','-r','50','-frames:v',String(frames.length),
    '-c:v','libx264','-threads','4','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart',resolve(output)];
  const r=spawnSync(ffmpeg,args,{cwd:dirname(resolve(font)),windowsHide:true,stdio:'inherit'});
  if(r.error||r.status) throw r.error??Error('视频编码失败');
  console.log(output,frames.length,'frames',frames.length/50,'s');
} finally {
  for(const path of lists) unlinkSync(path);
  rmdirSync(dir);
}
