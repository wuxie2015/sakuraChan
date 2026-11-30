import * as THREE from 'three';

// Semi-realistic studio portrait rig matching reference: clean top-front warm
// key, soft lavender-warm fill, and crisp silver rim light tracing the long hair.
export const keyDirection = new THREE.Vector3(-.46,.82,1.18).normalize();
export const stripDirection = new THREE.Vector3(.86,.56,-.90).normalize();

export function setupStudioEnvironment(renderer, scene) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#34343a');

  const addPanel = (color, intensity, w, h, pos, lookAt = [0, 0, 0]) => {
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(intensity),
        side: THREE.DoubleSide,
      }),
    );
    panel.position.set(...pos);
    panel.lookAt(...lookAt);
    envScene.add(panel);
  };

  addPanel('#fffaf5', 2.2, 6.0, 4.5, [0, 5.5, 0.6], [0, 0, 0]);
  addPanel('#fff4ea', 3.0, 3.2, 3.8, [-2.6, 2.3, 3.8], [0, 1.0, 0]);
  addPanel('#f0f5ff', 1.8, 2.0, 2.2, [2.4, 2.2, 3.9], [0, 1.1, 0]);
  // Crisp twin rear rim strips to illuminate the outer silver-lavender hair strands.
  addPanel('#e4ecff', 2.8, 2.0, 5.2, [3.6, 2.3, -3.4], [0, 1.0, 0]);
  addPanel('#ece4ff', 2.4, 2.0, 5.2, [-3.6, 2.3, -3.4], [0, 1.0, 0]);
  addPanel('#6a6468', 0.65, 14, 14, [0, -3.5, 0], [0, 0, 0]);

  const rt = pmrem.fromScene(envScene, 0.04);
  scene.environment = rt.texture;
  scene.environmentIntensity = 0.66;
  pmrem.dispose();
  envScene.traverse(obj => {
    if (obj.isMesh) {
      obj.geometry.dispose();
      obj.material.dispose();
    }
  });
}

export function lightStudio(scene) {
  const backdrop=document.createElement('canvas');
  backdrop.width=512; backdrop.height=512;
  const ctx=backdrop.getContext('2d');
  // Charcoal-slate studio cyclorama matching the semi-realistic reference.
  const halo=ctx.createRadialGradient(256,220,30,256,256,375);
  halo.addColorStop(0,'#46464b'); halo.addColorStop(.55,'#35353a'); halo.addColorStop(1,'#222226');
  ctx.fillStyle=halo; ctx.fillRect(0,0,512,512);
  const texture=new THREE.CanvasTexture(backdrop);
  texture.colorSpace=THREE.SRGBColorSpace;
  scene.background=texture;

  scene.add(new THREE.HemisphereLight('#f8f2ee','#5a545e',.52));
  const key=new THREE.DirectionalLight('#fff4ea',2.02);
  key.target.position.set(0,.88,0);
  key.position.copy(keyDirection).multiplyScalar(4).add(key.target.position);
  key.castShadow=true;
  key.shadow.mapSize.set(2048,2048);
  Object.assign(key.shadow.camera,{left:-.95,right:.95,top:1.10,bottom:-1.05,near:.1,far:8});
  key.shadow.bias=-.0003; key.shadow.normalBias=.004;
  key.shadow.radius=6.0;
  scene.add(key,key.target);
  const strip=new THREE.DirectionalLight('#dce6ff',1.28);
  strip.position.copy(stripDirection).multiplyScalar(3.5);
  const rimLeft=new THREE.DirectionalLight('#e4dcff',0.85);
  rimLeft.position.set(-2.9,2.1,-3.0);
  const fill=new THREE.DirectionalLight('#fff2eb',.58);
  fill.position.set(.42,1.22,3.4);
  scene.add(strip,rimLeft,fill);
}
