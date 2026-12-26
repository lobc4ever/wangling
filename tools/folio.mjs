// Bundle both revisions from code. Neither public/ nor Creator assets
// are copied into this self-contained, offline comparison.
import {build} from 'esbuild';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const before=resolve(process.argv[2] || '../rc5');
const version=JSON.parse(await readFile(resolve(before,'package.json'),'utf8')).version;
if(version!=='0.8.0-rc.5') throw Error('请提供 v0.8.0-rc.5 的源码目录');
const side=(base,name)=>{
  const path=f=>JSON.stringify(resolve(base,f).replaceAll('\\','/'));
  return 'import {makeWorld as world'+name+'} from '+path('preview/src/world.ts')+';'+
    'import {CourtyardRun as run'+name+'} from '+path('game/controls.ts')+';'+
    'import {paintBattle as paint'+name+'} from '+path('game/overlay.ts')+';\n';
};
const source=side(before,'A')+side('.','B')+
  'import {folio} from "./tools/folio-player.mjs";folio([[worldA,runA,paintA],[worldB,runB,paintB],[worldB,runB,paintB]]);';
const {outputFiles}=await build({stdin:{contents:source,resolveDir:resolve('.')},tsconfig:'tsconfig.json',
  loader:{'.effect':'text'},nodePaths:[resolve('node_modules')],plugins:[{name:'seek',setup(b){
    // Preserve both revisions' filters on a non-presented seek tick, without
    // submitting 3 WebGL frames for every 10 ms of a long scrub.
    b.onLoad({filter:/[\\/]preview[\\/]src[\\/]world\.ts$/},async ({path})=>{
      const source=await readFile(path,'utf8');
      const marker='draw(run: CourtyardRun) {';
      if(!source.includes(marker))throw Error('world.draw interface changed');
      const extra=`step(run:CourtyardRun) {
        const b=run.battle;
        const body=presentation(b.player,run.camera.yaw,run.camera.usesBattleLens).parts(hero.sample(b,run.swipe,run.camera.yaw));
        particles.update(run,body,hero.history[0]);
      },`;
      return {loader:'ts',contents:source.replace(marker,extra+marker)};
    });
  }},{name:'shared-three',setup(b){
    b.onResolve({filter:/^three(\/|$)/},args=>args.pluginData?undefined:
      b.resolve(args.path,{kind:args.kind,resolveDir:resolve('.'),pluginData:{shared:true}}));
  }}],
  target:'es2022',bundle:true,write:false,minify:true,legalComments:'inline',format:'iife'});
const license=await readFile('node_modules/three/LICENSE','utf8');
const page=(await readFile('tools/folio.html','utf8')).replace('<script id="app"></script>',()=>
  '<!-- Three.js\n'+license+' -->\n<script>'+outputFiles[0].text.replace(/<\/script/gi,'<\\/script')+'</script>');
await mkdir('dist',{recursive:true});
await writeFile('dist/SJ08-review.html',page);
console.log('SJ08-review.html',Buffer.byteLength(page),'bytes');
