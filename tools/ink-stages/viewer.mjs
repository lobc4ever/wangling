import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FIRST_VOLUME } from '../../game/waves.ts';
import { Landscape } from '../../preview/src/landscape.ts';

const $ = selector => document.querySelector(selector);
const renderer = new T.WebGLRenderer({ canvas:$('canvas'), antialias:true });
const camera = new T.PerspectiveCamera(42, 1, .08, 320);
const controls = new OrbitControls(camera, renderer.domElement);
controls.minDistance = 2;
controls.maxDistance = 92;
controls.maxPolarAngle = Math.PI*.49;
controls.enableDamping = true;
const world = new Landscape();
let lines;
const samples = STAGE_SAMPLES;
let index = 0, overview = false, wire = false, mesh, overlay;

function resize() {
  const { clientWidth:w, clientHeight:h }=renderer.domElement;
  renderer.setPixelRatio(Math.min(2,devicePixelRatio));
  renderer.setSize(w,h,false);
  camera.aspect=w/h;
  camera.updateProjectionMatrix();
}

function look(wide) {
  overview=wide;
  const stage=FIRST_VOLUME[index];
  const {north,south}=stage.bounds;
  const [x,y,dz,azimuth,elevation,range]=[
    [.3,1.4,-3.8, .32,.27,19],
    [0,1.5,-4.0,-.24,.31,21],
    [0,2.3,-2.3, .33,.29,20],
    [0,2.4,-4.1,-.24,.24,18],
    [0,2.7,-2.1, .39,.27,23],
  ][index];
  const dist=(wide?62:range)*Math.max(1,(wide ? .85 : 1.05)/camera.aspect);
  const delta=new T.Vector3().setFromSphericalCoords(Math.min(dist,89),
    Math.PI/2-(wide ? .93 : elevation),wide ? .43 : azimuth);
  controls.target.set(wide?0:x,wide?0:y,wide?(north+south)/2:north+dz);
  camera.position.copy(controls.target).add(delta);
  controls.update();
}

function display(n) {
  index=n;
  const stage=FIRST_VOLUME[n],sample=samples[n];
  if(overlay) world.scene.remove(overlay);
  world.prepare(stage,sample?Uint8Array.from(atob(sample),c=>c.charCodeAt(0)).buffer:undefined);
  mesh=world.scene.getObjectByName(stage.model);
  // No game-camera cutaway. The wire overlay reuses the exact indexed mesh.
  lines ??= new T.ShaderMaterial({
    vertexShader:mesh.material.vertexShader, uniforms:mesh.material.uniforms,
    fragmentShader:'void main() { gl_FragColor=vec4(.094,.227,.220,.49); }',
    wireframe:true, transparent:true, depthWrite:false, side:T.DoubleSide,
  });
  overlay=new T.Mesh(mesh.geometry,lines);
  overlay.visible=wire;
  world.scene.add(overlay);
  renderer.setClearColor([0xe0e4dc,0xe0e4dc,0xd3e1cb,0xe0e4dc,0xbebdb7][n]);
  $('#title').textContent=stage.name;
  const count=n=>n.toLocaleString('zh-CN');
  $('#stats').textContent=count(mesh.geometry.getAttribute('position').count)+' 顶点 · '+count(mesh.geometry.index.count/3)+' 三角面';
  document.querySelectorAll('nav button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===n)));
  look(overview);
}
FIRST_VOLUME.forEach((stage,i)=>{
  const b=document.createElement('button');
  const num=document.createElement('span');
  num.textContent='0'+stage.number;
  b.append(num,stage.name);
  b.onclick=()=>display(i);
  $('nav').append(b);
});
$('#detail').onclick=()=>look(false);
$('#wide').onclick=()=>look(true);
$('#wire').onclick=()=>{
  wire=!wire;
  $('#wire').setAttribute('aria-pressed',String(wire));
  overlay.visible=wire;
};
addEventListener('keydown',e=>{
  if(e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
  if(/^[1-5]$/.test(e.key)) display(Number(e.key)-1);
  if(e.key.toLowerCase()==='w') $('#wire').click();
});
addEventListener('resize',resize);
resize();
display(0);
renderer.setAnimationLoop(t=>{
  controls.update();
  world.frame.set(controls.target.x, controls.target.z, 0, 0);
  world.weather.z=t/1000;
  renderer.render(world.scene,camera);
});
