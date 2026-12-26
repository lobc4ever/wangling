// Standalone public edition: bundle code only, never scan preview/public
// (a local Creator assembly may have placed licensed enemies in that folder).
import {build} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
const {outputFiles}=await build({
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
