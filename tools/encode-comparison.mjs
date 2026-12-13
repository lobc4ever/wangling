import { spawnSync } from 'node:child_process';
import { basename, dirname, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';

const [ffmpeg,font,before,after,output] = process.argv.slice(2);
if (!output) throw Error('需要 ffmpeg、中文字体、两版 film 目录及输出目录');
const out = resolve(output);
mkdirSync(out,{recursive:true});
const video = dir => ['-framerate','50','-i',resolve(dir,'f%04d.png')];
const audio = dir => ['-f','s16le','-ar','48000','-ac','1','-i',resolve(dir,'sound.pcm')];
function encode(file,...args) {
  const result = spawnSync(ffmpeg,['-hide_banner','-loglevel','error','-n',...args,
    '-c:v','libx264','-threads','4','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',
    '-c:a','aac','-b:a','160k',resolve(out,file+'.mp4')],{cwd:dirname(resolve(font)),windowsHide:true,stdio:'inherit'});
  if (result.error || result.status) throw result.error ?? Error(file);
}
const labels = ['点地连斩','弦月挥空','弦月命中','满蓄力斩','双点翻滚','追印斩杀','怒满震域','转身出锋与收势','古渡 · 泊舟','双营 · 石埠','竹海 · 苔岸','寒潭 · 浅滩','雄关 · 城台'];
const text = (value,x,y,size,color,when='1') =>
  "drawtext=fontfile="+basename(font)+":text='"+value+"':x="+x+":y="+y+":fontsize="+size+
    ":fontcolor="+color+":enable='"+when+"'";
const filters = [
  '[0:v]pad=376:640:0:0:0x101d1e[l];[l][1:v]hstack,pad=768:770:16:62:0x101d1e',
  text('原版   v0.6.0-rc.1',23,21,20,'0xe1ddce'),
  text('新版   v0.7.0-rc.1',399,21,20,'0xf0cd87'),
  'drawbox=x=16:y=55:w=360:h=2:color=0x6d8b86:t=fill',
  'drawbox=x=392:y=55:w=360:h=2:color=0xf0cd87:t=fill',
  ...labels.map((name,i)=>text(String(i+1).padStart(2,'0')+'    '+name,23,724,23,'0xf0cd87','gte(n,'+i*100+')*lt(n,'+(i+1)*100+')')),
  text('左右声道分别对应两版',406,728,18,'0xc0d6ce'),
].join(',')+'[v];[2:a][3:a]join=inputs=2:channel_layout=stereo:map=0.0-FL|1.0-FR[a]';
encode('comparison',...video(before),...video(after),...audio(before),...audio(after),
  '-filter_complex',filters,'-map','[v]','-map','[a]');
encode('before',...video(before),...audio(before));
encode('after',...video(after),...audio(after));
