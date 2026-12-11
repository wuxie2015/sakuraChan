import * as THREE from 'three';

const loader = new THREE.TextureLoader();

export const emptyTex = (() => {
  const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
})();

export const loadTex = (url, srgb = true, anisotropy = 1) => new Promise(resolve => loader.load(url, tex => {
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  resolve(tex);
}, undefined, () => resolve(null)));

export function createBlinker(dur = 0.22, peak = 0.45) {
  let timer = -1, next = 2.4;
  return dt => {
    if (timer < 0) {
      if ((next -= dt) <= 0) { timer = 0; next = 2.5 + Math.random() * 3.1; }
      return 0;
    }
    if ((timer += dt) >= dur) { timer = -1; return 0; }
    const u = timer / dur;
    return u < peak ? Math.sin((u / peak) * Math.PI * 0.5) : Math.cos(((u - peak) / (1 - peak)) * Math.PI * 0.5);
  };
}
