// Convert the live attachment transforms into an editable glTF skin. No
// camera correction, terrain, private models or image assets enter the file.
import * as T from 'three';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {Wayfarer,bindings,links} from '../game/wayfarer.ts';
import {glideKeys,rollMotion,steps} from '../game/footwork.ts';
import {bleedOf,glideWash} from '../game/wayfarer-mesh.ts';

globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result=await blob.arrayBuffer();
    this.onloadend?.();
  }
};
const scene=new T.Scene();
const bones=[];
function bone(name,parent) {
  const b=new T.Bone();
  b.name=name;
  (parent??scene).add(b);
  bones.push(b);
  return b;
}
const root=bone('Pelvis');
// Separate transparent mesh nodes share one geometry. Keep them off the
// shortened shin scale and retain the original 57-joint skin.
const pigment=glideWash();
const veil=new T.BufferGeometry();
veil.setAttribute('position',new T.Float32BufferAttribute(pigment.positions,3));
veil.setAttribute('color',new T.Float32BufferAttribute(pigment.colors,4));
veil.setIndex(pigment.indices);
const ink=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,transparent:true,depthWrite:false});
const plumes=['Glide_R','Glide_L'].map(name=>{
  const mesh=new T.Mesh(veil,ink);
  mesh.name=name;
  scene.add(mesh);
  return mesh;
});
const joints=[],skin=[];
const parents=[-1,0,1,-1,-1, -1,5,6,0,8,9,10, -1,12,13,0,15,16];
for(const [i,name] of bindings.entries()) {
  const b=bone(name.replace('.','_'),joints[parents[i]]??root);
  joints.push(b);
  // Keep non-uniform length scaling off the children of an IK segment.
  skin.push(/Thigh|Calf|Cuff|Sleeve/.test(name)?bone(b.name+'_length',b):b);
}
const scarves=[0,1].map(side=>{
  const chain=[];
  for(let i=0;i<=links;i++) chain.push(bone('Scarf_'+side+'_'+i,chain.at(-1)??joints[0]));
  return chain;
});
function setWorld(b,p,q) {
  const rot=new T.Quaternion().fromArray(q);
  b.parent.updateWorldMatrix(true,false);
  b.parent.worldToLocal(b.position.fromArray(p));
  b.quaternion.copy(b.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(rot));
}
function pose(rig,clip,ms) {
  const parts=rig.study(ms,clip);
  rig.plumes.forEach(({transform:{p,q,s}},i)=>{
    setWorld(plumes[i],p,q);
    plumes[i].scale.fromArray(s);
  });
  const snapshot=rig.history[0];
  root.position.fromArray(snapshot.waist);
  parts.forEach(({transform:{p,q,s}},i)=>{
    setWorld(joints[i],p,q);
    skin[i].scale.fromArray(s);
  });
  for(const [side,tail] of snapshot.tails.entries()) {
    const chain=scarves[side];
    for(let i=0;i<=links;i++) {
      const tangent=new T.Vector3().fromArray(tail[Math.min(links,i+1)])
        .sub(new T.Vector3().fromArray(tail[Math.max(0,i-1)])).normalize();
      const rot=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),tangent);
      setWorld(chain[i],tail[i],rot.toArray());
    }
  }
  scene.updateMatrixWorld(true);
  return parts;
}

const parts=pose(new Wayfarer(),'steps',0);
const position=[],color=[],joint=[],weight=[],indices=[];
function vertex(b,v,c) {
  position.push(...new T.Vector3().fromArray(v).applyMatrix4(b.matrixWorld).toArray());
  color.push(c[0],c[1],c[2],c[3]??1);
  joint.push(bones.indexOf(b),0,0,0);
  weight.push(1,0,0,0);
}
for(const [i,{mesh}] of parts.entries()) {
  const base=position.length/3;
  for(let j=0;j<mesh.positions.length/3;j++)
    vertex(skin[i],mesh.positions.slice(j*3,j*3+3),mesh.colors.slice(j*4,j*4+3));
  indices.push(...mesh.indices.map(index=>index+base));
}
// In the game the same joint centres are projected into two brush strokes.
// A tapered closed section keeps them visible from all sides in a 3D editor.
for(const [side,chain] of scarves.entries()) {
  for(let i=0;i<=links;i++) {
    const u=i/links, r=(side?.075:.112)*(.37*(1-u)+Math.sin(Math.PI*u)**.78);
    const base=position.length/3;
    for(let j=0;j<8;j++){
      const a=Math.PI*j/4;
      vertex(chain[i],[r*Math.cos(a),0,r*.67*Math.sin(a)],[.76-.27*u,.006,.008]);
      const p=base+j,q=base+(j+1)%8;
      if(i) indices.push(p-8,p,q,q,q-8,p-8);
    }
  }
}
const skeleton=new T.Skeleton(bones);
let triangles=plumes.length*pigment.indices.length/3;
function attach(name,transparent) {
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(position,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(color,4));
  geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(joint,4));
  geo.setAttribute('skinWeight',new T.Float32BufferAttribute(weight,4));
  geo.setIndex(indices);
  const actor=new T.SkinnedMesh(geo,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,
    transparent,depthWrite:!transparent}));
  actor.name=name;
  actor.bind(skeleton);
  scene.add(actor);
  triangles+=indices.length/3;
  position.length=color.length=joint.length=weight.length=indices.length=0;
}
attach('SJ08',false);
for(const [i,part] of parts.entries()) {
  const mesh=bleedOf(part.mesh);
  if(!mesh) continue;
  const base=position.length/3;
  for(let j=0;j<mesh.positions.length/3;j++)
    vertex(skin[i],mesh.positions.slice(j*3,j*3+3),mesh.colors.slice(j*4,j*4+4));
  indices.push(...mesh.indices.map(index=>index+base));
}
attach('SJ08_wash',true);
function bake(clip,times) {
  const rig=new Wayfarer();
  const nodes=[...bones,...plumes];
  const motion=nodes.map(()=>({p:[],q:[],s:[]}));
  for(const ms of times){
    pose(rig,clip,ms);
    for(const [i,b] of nodes.entries()){
      const {p,q,s}=motion[i];
      p.push(...b.position.toArray());
      const rot=b.quaternion.toArray();
      const flip=q.length && rot.reduce((sum,v,j)=>sum+v*q[q.length-4+j],0)<0;
      q.push(...rot.map(x=>flip?-x:x));
      s.push(...b.scale.toArray());
    }
  }
  const seconds=times.map(t=>t/1000);
  const tracks=[];
  for(const [i,b] of nodes.entries()){
    const {p,q,s}=motion[i];
    tracks.push(new T.VectorKeyframeTrack(b.name+'.position',seconds,p),
      new T.QuaternionKeyframeTrack(b.name+'.quaternion',seconds,q));
    if(s.some(v=>v!==1)) tracks.push(new T.VectorKeyframeTrack(b.name+'.scale',seconds,s));
  }
  return new T.AnimationClip({steps:'Ferry_12',roll:'Roll_240ms',glide:'Ink_Glide'}[clip],-1,tracks);
}
const animations=[
  bake('steps',Array.from({length:97},(_,i)=>i*1000/48)),
  bake('roll',[...new Set([...Array.from({length:49},(_,i)=>i*5),...rollMotion.map(k=>k.at)])].sort((a,b)=>a-b)),
  bake('glide',Array.from({length:141},(_,i)=>i*10)),
];
pose(new Wayfarer(),'steps',0);
const glb=await new GLTFExporter().parseAsync(scene,{binary:true,animations,trs:true});
if(!process.argv.includes('--export-only')) {
  // Load the bytes back through an independent import path and exercise every
  // animation at the source marks, including the two half-tick roll keys.
  const loaded=await new GLTFLoader().parseAsync(glb,'');
  const model=loaded.scene.getObjectByName('SJ08');
  assert.equal(model.skeleton.bones.length,bones.length);
  const tint=loaded.scene.getObjectByName('SJ08_wash');
  assert.equal(tint.material.transparent,true);
  assert.equal(tint.geometry.attributes.color.itemSize,4);
  assert.equal(tint.skeleton.bones[0],model.skeleton.bones[0]);
  assert.equal(loaded.animations.length,3);
  const mixer=new T.AnimationMixer(loaded.scene);
  for(const [i,clip] of loaded.animations.entries()) {
    assert.ok(Math.abs(clip.duration-[2,.24,1.4][i])<1e-5);
    mixer.stopAllAction();
    const action=mixer.clipAction(clip);
    action.setLoop(T.LoopOnce,1);
    action.clampWhenFinished=true;
    action.play();
    const expected=new Wayfarer();
    const times=i===0?steps.map(k=>k.at*1000/24):(i===1?rollMotion:glideKeys).map(k=>k.at);
    for(const ms of times){
      mixer.setTime(ms/1000);
      loaded.scene.updateMatrixWorld(true);
      const sample=expected.study(ms,['steps','roll','glide'][i]);
      for(const [j,b] of joints.entries()){
        const p=loaded.scene.getObjectByName(b.name).getWorldPosition(new T.Vector3());
        assert.ok(p.distanceTo(new T.Vector3(...sample[j].transform.p))<1e-4,b.name+' @ '+ms);
      }
      model.computeBoundingBox();
      assert.ok(Number.isFinite(model.boundingBox.max.y));
    }
  }
}
await mkdir('dist',{recursive:true});
await writeFile('dist/Wayfarer-SJ08.glb',Buffer.from(glb));
const {outputFiles}=await build({entryPoints:['tools/inspect.mjs'],tsconfig:'tsconfig.json',bundle:true,
  format:'iife',write:false,target:'es2022',minify:true,legalComments:'inline'});
const license=await readFile('node_modules/three/LICENSE','utf8');
const page=(await readFile('tools/inspect.html','utf8')).replaceAll('\r','')
  .replace('{{version}}',JSON.parse(await readFile('package.json','utf8')).version)
  .replace('{{count}}',triangles.toLocaleString('en-US'))
  .replace('application/octet-stream">',()=> 'application/octet-stream">'+Buffer.from(glb).toString('base64'))
  .replace('<script id="app"></script>',()=> '<!-- Three.js\n'+license+' -->\n<script>'+
    outputFiles[0].text.replace(/<\/script/gi,'<\\/script')+'</script>');
await writeFile('dist/SJ08.html',page);
console.log('Wayfarer-SJ08.glb',glb.byteLength,'bytes',bones.length,'bones',triangles,
  'triangles',animations.map(x=>[x.name,x.duration]));
