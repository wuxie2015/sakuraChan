import * as THREE from 'three';
import {createHairMotion} from './hair-motion.js';

export const duration=16;
const segment=5;
const clamp=THREE.MathUtils.clamp;
const ease=t=>t*t*(3-2*t);

// The first shot turns in place. The next two show the same short turn
// and stop, with a held camera so the residual motion is easy to see.
export function motionAt(time) {
  const t=clamp(time,0,duration);
  if(t<6){
    const u=clamp((t-.4)/4.85,0,1);
    return {shot:0,yaw:2*Math.PI*ease(u),force:.70*Math.sin(2*Math.PI*u)};
  }
  const local=(t-6)%segment;
  const shot=t<11?1:2;
  const ready=clamp((local-.35)/.56,0,1);
  const turn=clamp((local-.91)/.68,0,1);
  const base=shot===1?.19:2.47;
  return {
    shot,
    yaw:base-.26*ease(ready)+.94*ease(turn),
    force:-1.25*Math.sin(Math.PI*turn)
      +1.58*Math.exp(-(((local-1.59)/.20)**2))
      -.25*Math.sin(Math.PI*ready),
  };
}

export function createMotionReview(renderer,scene,root,upperBody){
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,.02,12);
  const style=document.createElement('style');
  style.textContent='body > :not(#scene):not(script):not(.motion-shot){display:none!important}.motion-shot{position:fixed;top:6%;left:5%;font:600 clamp(12px,1.7vw,21px) system-ui;color:#503f51;pointer-events:none}';
  document.head.append(style);
  const label=document.createElement('div');
  label.className='motion-shot';
  document.body.append(label);
  const shots=[
    {y:.79, height:1.71, label:'360° 转身'},
    {y:.785,height:.68,label:'裙摆 · 转向与急停'},
    {y:1.345,height:.53,label:'头发 · 转向与急停'},
  ];
  let start, hairMotion;
  function render(time){
    const {shot,yaw}=motionAt(time);
    const {y,height}=shots[shot];
    const offset=shot===0?0:shot===1?6:11;
    const skirt=upperBody.userData.skirt.userData;
    const hairLocks=upperBody.getObjectByName('temple-and-shoulder-length-locks');
    hairMotion??=(hairLocks ? createHairMotion(hairLocks) : {update(){}, reset(){}});
    skirt.resetDrape();
    hairMotion.reset();
    // Fixed timesteps keep seeking and exporting reproducible.
    const step=1/90, count=Math.floor((time-offset)/step);
    for(let i=0;i<count;i++){
      const {force}=motionAt(offset+i*step);
      skirt.updateDrape(step,force);
      hairMotion.update(step,force);
    }
    root.rotation.set(0,yaw,0);
    root.position.y=0;
    renderer.setScissorTest(false);
    renderer.setViewport(0,0,innerWidth,innerHeight);
    camera.top=height/2;
    camera.bottom=-camera.top;
    camera.right=camera.top*innerWidth/innerHeight;
    camera.left=-camera.right;
    camera.position.set(0,y+.08,4);
    camera.lookAt(0,y,0);
    camera.updateProjectionMatrix();
    label.textContent=shots[shot].label;
    renderer.render(scene,camera);
  }

  const params=new URLSearchParams(location.search);
  const manual=params.has('capture');
  const sample=params.has('time')?Number(params.get('time')):NaN;
  if(!manual && Number.isFinite(sample)) {
    let lastSize='';
    return ()=>{
      const size=`${innerWidth}x${innerHeight}`;
      if(lastSize===size)return;
      lastSize=size;
      render(clamp(sample,0,duration-1/90));
    };
  }
  if(manual){
    const output=document.createElement('canvas');
    const ctx=output.getContext('2d');
    window.renderSilkMotionFrame=time=>{
      render(clamp(time,0,duration-1/90));
      const canvas=renderer.domElement;
      if(output.width!==canvas.width || output.height!==canvas.height){
        output.width=canvas.width;
        output.height=canvas.height;
      }
      ctx.drawImage(canvas,0,0);
      ctx.fillStyle='#503f51';
      ctx.font='600 21px system-ui';
      ctx.fillText(label.textContent,output.width*.05,output.height*.075);
      return output.toDataURL('image/jpeg',.94);
    };
  }
  return now=>{
    start??=now;
    if(!manual)render(((now-start)/1000)%duration);
  };
}
