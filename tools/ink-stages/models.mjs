// Offline inspection files. No GLB, web viewer or private samples in the game package.
import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { FIRST_VOLUME } from '../../game/waves.ts';
import { buildLandscape } from '../../game/stage-landscape.ts';
import { Surface } from '../../game/stage-mesh.ts';
import { castLandscape, SHADOW_SIZE, SHADOW_SPAN } from '../../game/stage-shadow.ts';

const [destination='dist/Stages', input] = process.argv.slice(2);
const out=resolve(destination);
if (input && (out===process.cwd() || out.startsWith(process.cwd()+sep))) {
  throw Error('Keep the private inspection package outside Source');
}
await mkdir(out, {recursive:true});
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result=await blob.arrayBuffer();
    this.onloadend?.();
  }
};

// Vertex albedo and static sun. Water motion, screen fog and cutaway are
// renderer effects and deliberately absent in the editable GLBs.
const ramps = new Map([
  [Surface.water,[0x082630,0xe0f5ef]], [Surface.cascade,[0x143c48,0xfaffff]],
  [Surface.foam,[0x306574,0xf0fff9]], [Surface.glow,[0xf88d31,0xffd277]],
  [Surface.flag,[0x3d0a05,0xffd284]], [Surface.leaf,[0x091915,0xbcd794]],
]);
function tint(m,shadow) {
  const result=new Float32Array(m.positions.length);
  const color=new T.Color(), dark=new T.Color(), light=new T.Color();
  const texel = p=>Math.round((.5+p/SHADOW_SPAN)*SHADOW_SIZE);
  for(let i=0;i<result.length;i+=3) {
    const kind=m.normals[i];
    let tone=m.normals[i+1];
    const u=texel(m.positions[i]),v=texel(m.positions[i+2]);
    if([Surface.earth, Surface.paving, Surface.water].includes(kind)
      && u>=0 && v>=0 && u<SHADOW_SIZE && v<SHADOW_SIZE && shadow[(v*SHADOW_SIZE+u)*4]) tone*=.66;
    const [a,b]=ramps.get(kind)??[0x081013,0xfcf6e1];
    dark.setHex(a,T.LinearSRGBColorSpace);
    light.setHex(b,T.LinearSRGBColorSpace);
    color.lerpColors(dark,light,Math.min(1,Math.max(.023,tone))).convertSRGBToLinear().toArray(result,i);
  }
  return result;
}

async function exportModel(stage,m) {
  const scene=new T.Scene();
  scene.name=stage.model;
  const pigment=tint(m,castLandscape(m));
  const mat=new T.MeshBasicMaterial({name:'Ink',vertexColors:true,side:T.DoubleSide});
  for (const [i,section] of m.sections.entries()) {
    const {first,start,name}=section;
    const end=m.sections[i+1]??{first:m.positions.length/3,start:m.indices.length};
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(m.positions.slice(first*3,end.first*3),3));
    geometry.setAttribute('color',new T.BufferAttribute(pigment.slice(first*3,end.first*3),3));
    const local=m.indices.slice(start,end.start).map(j=>j-first);
    assert.ok(local.every(j=>j>=0 && j<end.first-first));
    geometry.setIndex(local);
    const mesh=new T.Mesh(geometry,mat);
    mesh.name=name.replaceAll(' ','_');
    geometry.computeBoundingBox();
    geometry.boundingBox.getCenter(mesh.position);
    mesh.position.y=geometry.boundingBox.min.y;
    geometry.translate(-mesh.position.x,-mesh.position.y,-mesh.position.z);
    scene.add(mesh);
  }
  const file=join(out,stage.model+'.glb');
  const data=await new GLTFExporter().parseAsync(scene,{binary:true});
  await writeFile(file,Buffer.from(data));
  const saved=Uint8Array.from(await readFile(file));
  const loaded=await new GLTFLoader().parseAsync(saved.buffer,'');
  assert.equal(loaded.scene.children.length,m.sections.length);
  const point=new T.Vector3();
  for(const [i,part] of loaded.scene.children.entries()) {
    const {first,start}=m.sections[i];
    const {position,color}=part.geometry.attributes;
    assert.equal(color.count,position.count);
    assert.equal(part.geometry.index.count,scene.children[i].geometry.index.count);
    for(const [j,index] of part.geometry.index.array.entries()) assert.equal(index+first,m.indices[start+j]);
    for(let j=0;j<position.count;j++) {
      point.fromBufferAttribute(position,j).add(part.position);
      const k=(first+j)*3;
      assert.ok(Math.hypot(point.x-m.positions[k],point.y-m.positions[k+1],point.z-m.positions[k+2])<.00002);
    }
  }
  return {model:stage.model,name:stage.name,vertices:m.positions.length/3,triangles:m.indices.length/3,
    nodes:scene.children.map(o=>o.name),bytes:saved.length};
}

const samples=[], report=[];
for(const stage of FIRST_VOLUME) {
  const buffer=input?await readFile(join(input,stage.model+'.bin')):undefined;
  const mesh=buildLandscape(stage,buffer?Uint8Array.from(buffer).buffer:undefined);
  report.push(await exportModel(stage,mesh));
  samples.push(buffer?.toString('base64')??null);
}
const {outputFiles}=await build({
  entryPoints:['tools/ink-stages/viewer.mjs'], tsconfig:'tsconfig.json',
  loader:{'.effect':'text'},bundle:true,format:'iife',minify:true,write:false,target:'es2022',
  define:{STAGE_SAMPLES:JSON.stringify(samples)},
});
const license=await readFile('node_modules/three/LICENSE','utf8');
const script=outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const html=(await readFile('tools/ink-stages/viewer.html','utf8'))
  .replace('<script id="app"></script>',()=>'<!-- Three.js\n'+license+' -->\n<script>'+script+'</script>');
await writeFile(join(out,'Yanjin-Stages.html'),html);
await writeFile(join(out,'models.json'),JSON.stringify(report,null,2)+'\n');
console.table(report.map(({nodes,...row})=>({...row,parts:nodes.length})));
