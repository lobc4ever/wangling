// Embed only the named clips when the private bank is present. Never scan
// preview/public for unrelated files such as licensed character models.
import {existsSync} from 'node:fs';
import {build} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
const clips={};
const include=existsSync('preview/public/audio/bgm/stage01.mp3');
if(include){
  const {CLIPS}=await import('../game/soundtrack.ts');
  for(const file of [...CLIPS.map(id=>'sfx/'+id),...Array.from({length:5},(_,i)=>'bgm/stage0'+(i+1))]){
    const path='audio/'+file+'.mp3';
    clips[path]=(await readFile('preview/public/'+path)).toString('base64');
  }
}
const {outputFiles}=await build({
  define:{__YANJIN_AUDIO__:String(include)},
  banner:include?{js:'const __YANJIN_CLIPS__='+JSON.stringify(clips)+';'}:{},
  entryPoints:['preview/src/main.ts'],tsconfig:'tsconfig.json',bundle:true,format:'iife',write:false,target:'es2022',
  loader:{'.effect':'text'},minify:true,legalComments:'inline',
});
const html=(await readFile('preview/index.html','utf8')).replaceAll('\r','');
const license=await readFile('node_modules/three/LICENSE','utf8');
const code=outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const page=html.replace('<script type="module" src="/src/main.ts"></script>',()=>
  '<!-- Three.js\n'+license+' -->\n  <script>'+code+'</script>');
if(page===html || page.includes('base64,Z2xURg')) throw Error('Unexpected preview assets');
await mkdir('dist',{recursive:true});
await writeFile('dist/Yanjin.html',page);
console.log('dist/Yanjin.html',Buffer.byteLength(page),'bytes');
