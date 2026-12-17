// 10 ms ticks. Recording, interactive replay and the frame-time probe use
// the same live CourtyardRun. Only the rehearsal seed and crowd are staged.
export const scenes=[
 ['跑停换向','向右起步，间隔 180 毫秒连续换向，再跑到场边停住。',680,2960],
 ['低身斜掠','第一次双点向右，折返后再向左双点。注意落地和旧墨的位置。',470,2120],
 ['迎敌连斩','向前掠入敌群，接三段自动连击，再横划弦月。',800,1800],
 ['二十四敌','近身预警中连续换向、闪身、挥斩。训练敌人提高耐久。',780,2040],
];
export function reset(run,index,stage=1){
  run.restart();
  if(stage!==1){run.stageIndex=stage-1;run.enterBattle();}
  const b=run.battle;
  if(index<2) {
    b.enemies.length=0;b.effects.length=0;
    b.arrivals.splice(b.cursor);
    b.heading=b.facing={x:1,z:0};
  } else if(index===2){
    for(const [i,e] of b.enemies.entries()) {
      e.pos={x:b.player.x+(i-1)*.55,z:b.player.z-2.3-i*1.17};
      e.hp=e.maxHp=240;
    }
  } else {
    const first=b.enemies[0];
    b.enemies.length=0;
    for(let i=0;i<24;i++){
      const theta=(i%12+(i>=12?.5:0))*Math.PI/6;
      const dist=i>=12?3.36:1.92;
      b.enemies.push({...first,id:i+1,hp:600,maxHp:600,recovery:30+i*11,
        pos:{x:b.player.x+dist*Math.sin(theta),z:b.player.z+dist*Math.cos(theta)},
        facing:{x:-Math.sin(theta),z:-Math.cos(theta)}});
    }
    b.cursor=24;
  }
}
export function command(r,t,i) {
  const tap=(x,y=367)=>{const p={x,y};r.press(1,p);r.release(1,p);};
  if(i===0){
    if(t===30||t===680)tap(308);
    if(t===500)tap(52);
  }else if(i===1){
    if([80,250].includes(t))tap(308);
    if([530,1370,1510].includes(t))tap(52);
    if(t===920||t===1810)tap(308);
  }else if(i===2){
    if(t===40)tap(180,188);
    if(t===1190)r.press(1,{x:91,y:354});
    if(t===1220)r.drag(1,{x:258,y:349});
    if(t===1280)r.release(1,{x:304,y:349});
  }else{
    if([60,180,910,1560].includes(t))tap(298);
    if([450,720,1110,1280,1400,1730].includes(t))tap(62);
    if(t===570)r.press(1,{x:103,y:367});
    if(t===610)r.drag(1,{x:255,y:343});
    if(t===650)r.release(1,{x:268,y:341});
  }
  r.camera.follow(r.battle.player);
}
