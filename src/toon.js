import * as THREE from "three";

// Deterministic value noise for procedural micro-surface PBR textures
// (leather grain, fabric weave, skin pores) without external assets or DOM.
function hash2(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function tileNoise(x, y, period) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % period) + period) % period, x1 = (x0 + 1) % period;
  const y0 = ((yi % period) + period) % period, y1 = (y0 + 1) % period;
  const a = hash2(x0, y0), b = hash2(x1, y0);
  const c = hash2(x0, y1), d = hash2(x1, y1);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

function makeDataTex(size, fill, repeatX = 1, repeatY = 1) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = Math.max(0, Math.min(255, Math.round(fill(x, y, size) * 255)));
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function makeNormalTex(size, heightFn, strength = 2.0, repeatX = 1, repeatY = 1) {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      h[y * size + x] = heightFn(x, y, size);
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size, yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size, xp = (x + 1) % size;
      const dx = (h[y * size + xp] - h[y * size + xm]) * strength;
      const dy = (h[yp * size + x] - h[ym * size + x]) * strength;
      const len = Math.hypot(-dx, -dy, 1) || 1;
      const i = (y * size + x) * 4;
      data[i] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

let cachedLeather, cachedFabric, cachedFabricNormal, cachedSkin;

export function leatherMaps() {
  if (cachedLeather) return cachedLeather;
  const grain = (x, y, s) => {
    const u = x / s, v = y / s;
    const pebble = tileNoise(u * 40, v * 40, 40);
    const pores = tileNoise(u * 80 + 7.3, v * 80 + 3.1, 80);
    const crease = tileNoise(u * 12, v * 12, 12);
    return 0.48 * pebble + 0.36 * pores + 0.16 * crease;
  };
  const normalMap = makeNormalTex(256, grain, 2.8, 10, 10);
  const bumpMap = makeDataTex(128, grain, 10, 10);
  const roughnessMap = makeDataTex(128, (x, y, s) => {
    const u = x / s, v = y / s;
    const n = tileNoise(u * 32, v * 32, 32);
    const fine = tileNoise(u * 64 + 11.1, v * 64 + 5.7, 64);
    return 0.32 + 0.18 * n + 0.10 * fine;
  }, 10, 10);
  cachedLeather = { normalMap, bumpMap, roughnessMap };
  return cachedLeather;
}

export function fabricWeaveBump(repeatX = 14, repeatY = 14) {
  if (!cachedFabric) {
    cachedFabric = makeDataTex(64, (x, y, s) => {
      const twill = ((x + 2 * y) % 8) < 4 ? 0.62 : 0.38;
      const cross = ((x * 2 - y + 64) % 8) < 4 ? 0.58 : 0.42;
      const micro = tileNoise((x / s) * 32, (y / s) * 32, 32) * 0.16;
      return 0.45 * twill + 0.39 * cross + micro;
    }, 1, 1);
  }
  const clone = cachedFabric.clone();
  clone.repeat.set(repeatX, repeatY);
  clone.needsUpdate = true;
  return clone;
}

export function fabricNormalMap(repeatX = 24, repeatY = 24) {
  if (!cachedFabricNormal) {
    const weaveH = (x, y, s) => {
      const twill = ((x + 2 * y) % 8) < 4 ? 0.64 : 0.36;
      const cross = ((x * 2 - y + 64) % 8) < 4 ? 0.60 : 0.40;
      const yarn = tileNoise((x / s) * 48, (y / s) * 48, 48) * 0.22;
      return 0.42 * twill + 0.36 * cross + yarn;
    };
    cachedFabricNormal = makeNormalTex(128, weaveH, 2.2, 1, 1);
  }
  const clone = cachedFabricNormal.clone();
  clone.repeat.set(repeatX, repeatY);
  clone.needsUpdate = true;
  return clone;
}

export function skinPoreBump() {
  if (cachedSkin) return cachedSkin;
  cachedSkin = makeDataTex(128, (x, y, s) => {
    const u = x / s, v = y / s;
    return 0.55 * tileNoise(u * 48, v * 48, 48) + 0.45 * tileNoise(u * 96 + 3.2, v * 96 + 8.7, 96);
  }, 8, 8);
  return cachedSkin;
}

// Clean subsurface-like wrap diffuse preventing muddy grey/black shadows on
// stylized anime-proportion anatomy (gives luminous rose-peach warmth in shade).
export function applyWrapDiffuse(shader, wrap = 0.45, scatterColor = "vec3(1.0, 0.76, 0.74)") {
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <lights_physical_pars_fragment>",
    THREE.ShaderChunk.lights_physical_pars_fragment.replace(
      "float dotNL = saturate( dot( geometryNormal, directLight.direction ) );",
      `float rawNL = dot( geometryNormal, directLight.direction );
      float dotNL = pow( saturate( ( rawNL + ${wrap.toFixed(3)} ) / ${(1 + wrap).toFixed(3)} ), 0.92 );`,
    ),
  );
  if (scatterColor) {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <dithering_fragment>",
      `// Warm luminous SSS lift in mid-shadows so skin never turns grey or dirty
      float lumSSS = dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11));
      gl_FragColor.rgb += ${scatterColor} * 0.032 * (1.0 - smoothstep(0.18, 0.88, lumSSS));
      #include <dithering_fragment>`,
    );
  }
}

// Photorealistic PBR material builder (retains legacy signature for compatibility).
export function illustratedMaterial({
  color,
  vertexColors = false,
  map = null,
  bumpMap = null,
  bumpScale = 0.0012,
  normalMap = null,
  normalScale = 0.45,
  roughness = 0.72,
  roughnessMap = null,
  metalness = 0.0,
  sheen = 0.22,
  sheenRoughness = 0.68,
  sheenColor = "#f4eff6",
  clearcoat = 0.0,
  clearcoatRoughness = 0.25,
  specularIntensity = 0.42,
  envMapIntensity = 0.85,
  side = THREE.DoubleSide,
} = {}) {
  const params = {
    color: new THREE.Color(color),
    vertexColors,
    roughness,
    metalness,
    sheen,
    sheenRoughness,
    sheenColor: new THREE.Color(sheenColor),
    clearcoat,
    clearcoatRoughness,
    specularIntensity,
    envMapIntensity,
    side,
  };
  if (map) params.map = map;
  if (normalMap) {
    params.normalMap = normalMap;
    params.normalScale = typeof normalScale === "number" ? new THREE.Vector2(normalScale, normalScale) : normalScale;
  } else if (bumpMap) {
    params.bumpMap = bumpMap;
    params.bumpScale = bumpScale;
  }
  if (roughnessMap) params.roughnessMap = roughnessMap;
  return new THREE.MeshPhysicalMaterial(params);
}

// Photorealistic mesh helper: no cartoon ink outlines, full shadow casting & receiving.
export function outlinedMesh(parent, geometry, material, { name = "", castShadow = true, receiveShadow = true } = {}) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}
