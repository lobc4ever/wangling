// Build a silent comparison from the two public WebGL runs. Every frame
// is a captured battle sample. Use --wash for the rc.1/rc.2 comparison.
import { spawnSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { readFileSync, writeFileSync, unlinkSync, mkdtempSync, rmdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const [ffmpeg,font,before,after,output]=process.argv.slice(2);
if(!output) throw Error('需要 ffmpeg、中文字体、旧版和新版逐帧目录及输出视频名');
const particles=process.argv.includes('--particles');
const wash=particles||process.argv.includes('--wash');
const log=wash?'events.json':'steps.json';
assert.deepEqual(readFileSync(join(before,log)),readFileSync(join(after,log)));
const frames=[], cues=[];
function add(from,to,step,repeat,caption,focus,mode='t') {
  const start=frames.length;
  for(let t=from;t<=to;t+=step)
    for(let i=0;i<repeat;i++) frames.push(mode+t);
  cues.push({start,end:frames.length-1,caption,focus});
}
if(particles){
  const shot=(mode,from,to,speed,label,note)=>add(from,to,20,speed,
    (speed===1?'原速':'1/'+speed+' 速')+'    /    '+label,note,mode);
  shot('run',0,1780,1,'掠步与回身','看右侧衣摆和袖口');
  shot('swipe',800,1780,1,'弦月','弧尾甩墨');
  shot('charge',800,1780,1,'满蓄斩','墨滴散开后落地');
  shot('run',260,420,3,'掠步','后摆带起细小墨点');
  shot('run',440,820,4,'回身','身体折返，先前的墨滴继续飞');
  shot('run',1260,1440,4,'贴地翻滚','袖口随肩翻过，甩出碎墨');
  shot('run',1460,1780,4,'落脚接跑','人已跑开，墨迹留在原处');
  shot('swipe',900,980,4,'弦月','抬手');
  shot('swipe',1000,1160,10,'弧尾出墨','白锋位置不变，墨滴沿弧线甩出');
  shot('swipe',1180,1380,6,'收锋','主墨弧退去，飞墨越过弧边');
  shot('swipe',1400,1780,3,'落墨','墨心先落，淡边向外晕开');
  shot('charge',940,1140,6,'满蓄斩','从三段环形笔锋带出墨滴');
  shot('charge',1160,1320,7,'散墨','留意左右两侧与脚下的碎墨');
  shot('charge',1340,1780,3,'余墨','地面墨色逐渐消退');
}else if(wash){
  const shot=(mode,from,to,speed,label,note)=>add(from,to,20,speed,
    (speed===1?'原速':'1/'+speed+' 速')+'    /    '+label,note,mode);
  shot('run',0,1780,1,'身法','同一机位，人物宽高缩至原来的 70%');
  shot('swipe',800,1380,1,'弦月','向上划动，同帧命中三名敌人');
  shot('charge',800,1380,1,'满蓄斩','蓄满松手，同帧命中两名敌人');
  shot('run',0,420,2,'掠步','肩臂随步幅反摆，衣摆拖出淡墨');
  shot('run',440,880,2,'回身','先转肩，巾尾顺着旧方向回摆');
  shot('run',900,1240,2,'收势','出招后转回跑动方向');
  shot('run',1260,1440,5,'压身过背','手掌触地，宽笠随肩滚过');
  shot('run',1460,1780,5,'落脚接跑','第 240 毫秒完成 3 米翻滚');
  shot('swipe',800,980,3,'弦月起手','划动带起手腕，重心后移');
  shot('swipe',1000,1060,10,'弧面与锋线','弧内积墨，亮锋划过命中处');
  shot('swipe',1080,1380,5,'收笔','浓墨向外渗开，末端逐渐变淡');
  shot('charge',800,980,3,'满蓄斩','观察斗笠和袖口的淡墨边缘');
  shot('charge',1000,1100,8,'落墨','命中处留白，脚下泛起水痕');
  shot('charge',1120,1380,5,'散墨','墨色变淡，退回自然站姿');
}else{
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
}
const dir=mkdtempSync(join(dirname(resolve(output)),'frame-list-'));
const lists=[];
function source(folder) {
  const path=join(dir,lists.length+'.ffconcat');
  const rows=frames.map(t=>"file '"+resolve(folder,t+'.png').replaceAll('\\','/').replaceAll("'","'\\''")+"'");
  writeFileSync(path,['ffconcat version 1.0',...rows,''].join('\n'));
  lists.push(path);
  return ['-f','concat','-safe','0','-i',path];
}
const black='0x1d2422', red='0xb52215', paper='0xfaf8f2';
function line(value,x,y,size,color=black,when='1') {
  return "drawtext=expansion=none:fontfile="+basename(font)+":text='"+value+"':x="+x+":y="+y+
    ":fontsize="+size+":fontcolor="+color+":enable='"+when+"'";
}
const normalise=wash?'scale=624:-2:flags=lanczos,crop=624:512,setsar=1,':'';
const filters=[
  '[0:v]'+normalise+'settb=1/50,setpts=N,pad=656:512:0:0:'+paper+'[left];[1:v]'+normalise+'settb=1/50,setpts=N[right];'+
    '[left][right]hstack,pad=1344:768:32:120:'+paper,
  line(particles?'无面行者    /    轮廓飞墨':wash?'无面行者    /    身法与墨色':'无面行者    /    俯视对照',32,20,32),
  line('SJ-08      松江古渡     ·     同一组点按与机位',884,29,21),
  line(particles?'旧版    v0.8.0-rc.2':wash?'旧版    v0.8.0-rc.1':'旧版    v0.7.0-rc.1',32,75,25),
  line(particles?'粒子版    v0.8.0-rc.3':wash?'新版    v0.8.0-rc.2':'新版    v0.8.0-rc.1',688,75,25,red),
  'drawbox=x=32:y=111:w=624:h=3:color='+black+':t=fill',
  'drawbox=x=688:y=111:w=624:h=3:color='+red+':t=fill',
  ...cues.flatMap(({start,end,caption,focus})=>{
    const when='between(n,'+start+','+end+')';
    return [line(caption,32,655,32,red,when), line(focus,688,655,30,black,when)];
  }),
  'drawbox=x=32:y=705:w=1280:h=2:color='+black+':t=fill',
  line('公开版  WebGL 2    /    画布局部放大，使用替代敌模',32,723,20),
  line(wash?'画面每 20 毫秒一帧    ·    翻滚 240 毫秒':'每 10 毫秒采样一次    ·    翻滚 240 毫秒',911,723,20),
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
