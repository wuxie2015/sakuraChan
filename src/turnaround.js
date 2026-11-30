import * as THREE from 'three';

const views = {
  front: { center: [0,.775,0], angle: 0, height: 1.65 },
  side: { center: [0,.775,0], angle: Math.PI/2, height: 1.65 },
  back: { center: [0,.775,0], angle: Math.PI, height: 1.65 },
  face: { center: [0,1.405,.015], angle: .17, height: .30 },
  backDetail: { center: [0,1.25,0], angle: Math.PI-.24, height: .65 },
  skirtDetail: { center: [0,.78,0], angle: Math.PI+.26, height: .65 },
  shoe: { center: [0,.083,-.018], angle: 1.12, height: .28 },
  footwear: { center: [0,.244,-.012], angle: .50, height: .52, lift: .12 },
  leftHand: { center: [-.258,.818,.049], angle: -.68, height: .195 },
  skullFront: { center: [0,1.4,.005], angle: -.062, height: .32 },
  faceProfile: { center: [0,1.4,.005], angle: Math.PI / 2 - .062, height: .32 },
  faceAngle: { center: [0,1.405,.015], angle: .70, height: .30 },
  nprFront: { center: [.008,1.425,.013], angle: -.062, height: .292, lift: 0 },
  nprAngle: { center: [.008,1.425,.013], angle: Math.PI/4-.062, height: .292, lift: 0 },
  nprProfile: { center: [.008,1.425,.013], angle: Math.PI/2-.062, height: .292, lift: 0 },
  palm: { center: [.258,.818,.049], angle: 2.32, height: .195 },
  hand: { center: [.258,.818,.049], angle: .68, height: .195 },
};

// Use the same loaded model and materials as the interactive viewport.
export function turnaroundRenderer(renderer, scene, mode) {
  const benchmark=mode==='benchmark';
  let active=benchmark?'turnaround':mode;
  const labels={turnaround:'全身三视图',face:'脸部',faceAngle:'斜侧脸',hand:'左手',leftHand:'右手',palm:'掌侧'};
  const cameras = new Map(Object.entries(views).map(([name,{center,angle,lift=.065}]) => {
    const camera = new THREE.OrthographicCamera(-1,1,1,-1,.01,15);
    camera.position.set(center[0]+4*Math.sin(angle),center[1]+lift,center[2]+4*Math.cos(angle));
    camera.lookAt(...center);
    return [name,camera];
  }));
  const style = document.createElement('style');
  style.textContent = 'body > :not(#scene):not(script):not(.visual-benchmark){display:none!important}';
  document.head.append(style);
  let width = 0, height = 0;
  let enableControls;
  function render(force=false) {
    if(force!==true && width === innerWidth && height === innerHeight) return;
    width = innerWidth; height = innerHeight;
    if(mode==='skullStudy' || mode==='nprProfile'){
      scene.getObjectByName('detailed-head')?.traverse(mesh=>{
        if(mesh.name.startsWith('temple-and-shoulder-length-locks') || mesh.name==='flowing-hair-cards' || mesh.name.startsWith('side-hair-ribbon'))mesh.visible=false;
      });
    }
    renderer.setScissorTest(true);
    const angles=active==='turnaround'?['front','side','back']:active==='skullStudy'?['skullFront','faceProfile']:[active];
    angles.forEach((name,i) => {
      const camera=cameras.get(name);
      const x = Math.round(i*innerWidth/angles.length);
      const w = Math.round((i+1)*innerWidth/angles.length)-x;
      const halfHeight = views[name].height/2;
      camera.left = -halfHeight*w/innerHeight;
      camera.right = -camera.left;
      camera.top = halfHeight;
      camera.bottom = -halfHeight;
      camera.updateProjectionMatrix();
      renderer.setViewport(x,0,w,innerHeight);
      renderer.setScissor(x,0,w,innerHeight);
      renderer.render(scene,camera);
    });
    renderer.setScissorTest(false);
    renderer.setViewport(0,0,innerWidth,innerHeight);
    enableControls?.();
  }
  if(benchmark){
    const panel=document.createElement('div');
    panel.className='visual-benchmark';
    panel.style.cssText='position:fixed;z-index:10;top:12px;left:12px;display:flex;gap:8px;padding:8px;background:#fff9;border-radius:8px';
    const view=document.createElement('select');
    view.setAttribute('aria-label','审模镜头');
    for(const [key,label] of Object.entries(labels))view.add(new Option(label,key));
    view.onchange=()=>{active=view.value;render(true);};
    const save=document.createElement('button');
    save.textContent='保存当前截图';
    view.disabled=save.disabled=true;
    enableControls=()=>{view.disabled=save.disabled=false;enableControls=undefined;};
    save.onclick=()=>{
      render(true);
      const capturedView=active;
      renderer.domElement.toBlob(blob=>{
        if(!blob)return;
        const link=document.createElement('a');
        link.href=URL.createObjectURL(blob);
        link.download='silk-'+capturedView+'.png';
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),1000);
      });
    };
    panel.append(view,save);document.body.append(panel);
  }
  return render;
}
