import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

// Default placement for an external semi-realistic head GLB placed at
// `public/models/head-realistic.glb`. Override live in dev via URL params:
// ?headScale=1.0&headY=0&headZ=0&headRotY=0
export const headGlbPlacement = {
  targetHeight: 0.30,
  anchorY: 1.605,
  anchorZ: -0.008,
  rotationY: 0,
};

function readParam(name, fallback) {
  if (typeof location === 'undefined') return fallback;
  const v = Number(new URLSearchParams(location.search).get(name));
  return Number.isFinite(v) ? v : fallback;
}

// Map Silk's dialogue facial pose channels onto standard ARKit / VRM / ReadyPlayerMe
// morph targets if the imported GLB provides blendshapes.
function bindGlbBlendshapes(root) {
  const targets = [];
  root.traverse(obj => {
    if (obj.isMesh && obj.morphTargetDictionary && obj.morphTargetInfluences) {
      targets.push(obj);
    }
  });
  const setByNames = (names, value) => {
    for (const mesh of targets) {
      const dict = mesh.morphTargetDictionary;
      for (const name of names) {
        if (name in dict) mesh.morphTargetInfluences[dict[name]] = value;
      }
    }
  };
  return (pose = {}) => {
    if (!targets.length) return;
    const blink = THREE.MathUtils.clamp(pose.blink ?? 0, 0, 1);
    const open = THREE.MathUtils.clamp(pose.open ?? 0, 0, 1);
    const round = THREE.MathUtils.clamp(pose.round ?? 0, 0, 1);
    const spread = THREE.MathUtils.clamp(pose.spread ?? 0, 0, 1);
    const smile = THREE.MathUtils.clamp(pose.smile ?? 0, 0, 1);
    const brow = THREE.MathUtils.clamp(pose.brow ?? 0, 0, 1);

    setByNames(['eyeBlinkLeft', 'eyeBlinkRight', 'EyeBlink_L', 'EyeBlink_R', 'blink', 'Blink'], blink);
    setByNames(['jawOpen', 'mouthOpen', 'viseme_aa', 'Fcl_MTH_A', 'A'], open);
    setByNames(['mouthFunnel', 'mouthPucker', 'viseme_O', 'viseme_U', 'Fcl_MTH_O', 'O'], round);
    setByNames(['mouthStretchLeft', 'mouthStretchRight', 'viseme_E', 'viseme_I', 'Fcl_MTH_I', 'I'], spread);
    setByNames(['mouthSmileLeft', 'mouthSmileRight', 'Fcl_MTH_Fun', 'Smile'], smile);
    setByNames(['browInnerUp', 'browOuterUpLeft', 'browOuterUpRight', 'Fcl_BRW_Surprised'], brow);
  };
}

// Attempt to load `public/models/head-realistic.glb`. Returns a fully aligned
// `detailed-head` group ready for Silk's studio & dialogue system, or `null`
// if the GLB file has not been placed yet.
export async function loadRealisticHeadGlb(url = '/models/head-realistic.glb') {
  try {
    const probe = await fetch(url, {method: 'HEAD'});
    if (!probe.ok) return null;
    const contentType = probe.headers.get('content-type') || '';
    // Vite dev server returns text/html (index.html fallback) for missing files.
    if (contentType.includes('text/html')) return null;
  } catch {
    return null;
  }

  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);
  const model = gltf.scene;

  model.traverse(obj => {
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      if ('envMapIntensity' in mat) mat.envMapIntensity = 0.72;
      if (mat.transparent && mat.alphaMap) {
        mat.alphaTest = Math.max(mat.alphaTest || 0, 0.08);
        mat.side = THREE.DoubleSide;
      }
      mat.needsUpdate = true;
    }
  });

  // Normalize scale and seat cleanly onto the body's neck anchor.
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const scaleMul = readParam('headScale', 1);
  const offsetY = readParam('headY', 0);
  const offsetZ = readParam('headZ', 0);
  const rotY = THREE.MathUtils.degToRad(readParam('headRotY', headGlbPlacement.rotationY));

  const scale = size.y > 0.001 ? (headGlbPlacement.targetHeight / size.y) * scaleMul : 1;
  model.scale.setScalar(scale);
  model.rotation.y = rotY;
  model.position.set(
    -center.x * scale,
    headGlbPlacement.anchorY - center.y * scale + offsetY,
    headGlbPlacement.anchorZ - center.z * scale + offsetZ,
  );

  const group = new THREE.Group();
  group.name = 'detailed-head';
  group.position.y = -0.034;
  group.add(model);
  group.userData.isGlbHead = true;
  group.userData.face = bindGlbBlendshapes(model);
  return group;
}
