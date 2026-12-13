import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {clips} from '../game/choreography.ts';

const el=selector=>document.querySelector(selector);
const canvas=el('canvas');
const renderer=new T.WebGLRenderer({canvas,antialias:true});
renderer.setClearColor(0xffffff);
const camera=new T.OrthographicCamera(-3,3,2,-2,.01,80);
const controls=new OrbitControls(camera,canvas);
controls.enablePan=false;
controls.target.set(0,.95,0);
controls.minZoom=.5;
controls.maxZoom=3;
function view(x,y,z) {
  camera.position.set(x,.95+y,z);
  camera.zoom=1;
  controls.update();
}
el('#side').onclick=()=>view(-8,0,0);
el('#above').onclick=()=>view(-5,3.37,0);
el('#front').onclick=()=>view(0,0,8);
el('#back').onclick=()=>view(0,0,-8);view(-4,1.3,7);
function size() {
  const w=canvas.clientWidth,h=canvas.clientHeight;
  const r=w/h, half=Math.max(1.14,1.58/r);
  camera.left=-half*r;camera.right=half*r;camera.top=half;camera.bottom=-half;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
  renderer.setSize(w,h,false);
}
size();
new ResizeObserver(size).observe(canvas);
const controlsBar=el('#keys'), progress=el('input');
const titles=clips.map(c=>c.labels);
const bytes=Uint8Array.from(atob(el('#model').textContent),x=>x.charCodeAt(0));
new GLTFLoader().parse(bytes.buffer,'',({scene,animations})=>{
  const helper=new T.SkeletonHelper(scene.getObjectByName('Pelvis'));
  helper.material.depthTest=false;
  helper.material.vertexColors=false;
  helper.material.color.setHex(0x0089e8);
  helper.renderOrder=100;
  helper.visible=false;
  scene.add(helper);
  el('#bones').onclick=()=>{
    helper.visible=!helper.visible;
    el('#bones').setAttribute('aria-pressed',String(helper.visible));
  };
  const mixer=new T.AnimationMixer(scene);
  let playing=false,clock=0,ms=0,clip=0,marks=[],duration=0;
  function seek(t) {
    ms=Math.min(t,duration);
    mixer.clipAction(animations[clip]).paused=false; mixer.setTime(ms/1000);
    progress.value=String(ms);
    const active=marks.findLastIndex(n=>n<=ms+.01);
    el('#mark').textContent=String(active+1).padStart(2,'0')+' / '+String(marks.length).padStart(2,'0');
    el('h2').textContent=titles[clip].split(' ')[active];
    el('#time').textContent=Math.round(ms)+' / '+duration+' ms';
    Array.from(controlsBar.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(active===i)));
  }
  function play(value) {
    playing=value;
    el('#play').textContent=value?'暂停':'播放';
    clock=performance.now();
  }
  function select(index) {
    clip=index;
    play(false);
    el('#clip').value=String(index);
    mixer.stopAllAction();
    const action=mixer.clipAction(animations[index]);
    action.setLoop(T.LoopOnce,1);action.clampWhenFinished=true;action.play();
    duration=Math.round(animations[index].duration*1000);
    progress.max=String(duration);
    marks=clips[clip].times;
    controlsBar.replaceChildren();
    controlsBar.style.setProperty('--count',String(marks.length));
    marks.forEach((at,i)=>{
      const button=document.createElement('button');
      button.innerHTML=titles[clip].split(' ')[i]+'<code>'+(at+' ms')+'</code>';
      button.onclick=()=>{play(false);action.paused=false;seek(at);};
      controlsBar.append(button);
    });
    seek(0);
  }
  clips.forEach((c,i)=>el('#clip').add(new Option(c.title,i)));
  el('#clip').onchange=e=>select(+e.target.value);
  el('#play').onclick=()=>{mixer.clipAction(animations[clip]).paused=false;play(!playing);};
  progress.oninput=()=>{play(false);mixer.clipAction(animations[clip]).paused=false;seek(Number(progress.value));};
  select(0);
  renderer.setAnimationLoop(now=>{
    if(playing) {
      const next=ms+Math.max(0,now-clock)*Number(el('#rate').value);
      clock=now;
      seek(next%duration);
    }
    renderer.render(scene,camera);
  });
},()=>{el('h2').textContent='模型读取失败';});
