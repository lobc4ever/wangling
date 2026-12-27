import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FIRST_VOLUME } from '../../game/waves.ts';
import { FollowCamera, BATTLE_LENS, WIDTH, HEIGHT } from '../../game/field.ts';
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
let index = 0, overview = false, wire = false, mesh, overlay, battle = false;
const lens = new FollowCamera();
lens.useBattleLens();
const loader = new T.TextureLoader();
let request = 0;

function resize() {
  const { clientWidth:w, clientHeight:h }=renderer.domElement;
  renderer.setPixelRatio(Math.min(2,devicePixelRatio));
  renderer.setSize(w,h,false);
  camera.aspect=battle?WIDTH/HEIGHT:w/h;
  camera.updateProjectionMatrix();
}

function selectCamera(id) {
  for (const key of ['battle','detail','wide']) {
    $('#'+key).setAttribute('aria-pressed',String(key===id));
  }
  $('#battle').textContent=battle?'转镜':'实战';
  document.body.classList.toggle('portrait',battle);
  resize();
}

function portrait(turn=false) {
  const stage=FIRST_VOLUME[index];
  battle=true;
  controls.enabled=false;
  if(turn)lens.turn(stage.start);
  else lens.follow(stage.start);
  const {eye,focus,back}=lens;
  camera.position.set(eye.x,eye.y,eye.z);
  camera.lookAt(focus.x,0,focus.z);
  camera.fov=BATTLE_LENS.fov;
  world.frame.set(stage.start.x,stage.start.z,back.x,back.z);
  selectCamera('battle');
}

function look(wide) {
  battle=false;
  controls.enabled=true;
  camera.fov=42;
  selectCamera(wide?'wide':'detail');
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
  const token=++request;
  if(sample) world.setAtlas();
  world.prepare(stage,sample?Uint8Array.from(atob(sample.mesh),c=>c.charCodeAt(0)).buffer:undefined);
  if(sample) loader.load('data:image/png;base64,'+sample.ink,tex=>{
    if(token!==request){tex.dispose();return;}
    tex.flipY=false;
    tex.generateMipmaps=false;
    tex.minFilter=T.LinearFilter;
    world.setAtlas(tex);
  });
  mesh=world.scene.getObjectByName(stage.model);
  // The wire overlay reuses the exact indexed mesh.
  lines ??= new T.ShaderMaterial({
    vertexShader:mesh.material.vertexShader, uniforms:mesh.material.uniforms,
    fragmentShader:'void main() { gl_FragColor=vec4(.094,.227,.220,.49); }',
    wireframe:true, transparent:true, depthWrite:false, side:T.DoubleSide,
  });
  overlay=new T.Mesh(mesh.geometry,lines);
  overlay.visible=wire;
  world.scene.add(overlay);
  renderer.setClearColor(n===4?0xa1a1a1:0xe3e3e3);
  $('#title').textContent=stage.name;
  const count=n=>n.toLocaleString('zh-CN');
  $('#stats').textContent=count(mesh.geometry.getAttribute('position').count)+' 顶点 · '+count(mesh.geometry.index.count/3)+' 三角面';
  document.querySelectorAll('nav button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===n)));
  if(battle)portrait(); else look(overview);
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
$('#battle').onclick=()=>portrait(battle);
$('#wire').onclick=()=>{
  wire=!wire;
  $('#wire').setAttribute('aria-pressed',String(wire));
  overlay.visible=wire;
};
addEventListener('keydown',e=>{
  if(e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
  if(/^[1-5]$/.test(e.key)) display(Number(e.key)-1);
  if(e.key.toLowerCase()==='w') $('#wire').click();
  if(e.key.toLowerCase()==='r') portrait(battle);
});
addEventListener('resize',resize);
resize();
battle=location.hash!=='#detail';
display(0);
renderer.setAnimationLoop(t=>{
  if(!battle) {
    controls.update();
    world.frame.set(controls.target.x, controls.target.z, 0, 0);
  }
  world.weather.z=t/1000;
  renderer.render(world.scene,camera);
});
