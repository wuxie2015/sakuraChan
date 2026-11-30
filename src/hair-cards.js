import * as THREE from 'three';

let cachedHairTextures;

// Generate high-resolution procedural hair-card textures (albedo, alpha,
// tangent-space normal) with hundreds of fine, wispy, tapered strands.
export function createHairCardTextures() {
  if (cachedHairTextures) return cachedHairTextures;
  const w = 512, h = 1024;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w; albedoCanvas.height = h;
  const aCtx = albedoCanvas.getContext('2d');

  const alphaCanvas = document.createElement('canvas');
  alphaCanvas.width = w; alphaCanvas.height = h;
  const mCtx = alphaCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w; bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d');

  // Mid-lavender-silver base fill so no white fringes ever bleed at alpha edges.
  aCtx.fillStyle = '#9aa6c8';
  aCtx.fillRect(0, 0, w, h);
  mCtx.fillStyle = '#000000';
  mCtx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);

  // Deterministic PRNG for repeatable strand placement.
  let seed = 13379;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Draw 340 fine overlapping hair strands from root (y=0) to feathered tip (y=h).
  for (let i = 0; i < 340; i++) {
    // Cluster strands naturally toward the center of the card with wispy edges.
    const u = 0.5 + (rand() + rand() - 1) * 0.46;
    const x0 = u * w;
    const sway = (rand() - 0.5) * 44;
    const sway2 = (rand() - 0.5) * 32;
    const tipY = h * (0.62 + 0.37 * Math.pow(1 - Math.abs(u - 0.5) * 1.4, 0.7) * (0.65 + 0.35 * rand()));
    const lineW = 1.1 + rand() * 2.8;

    const shade = Math.round(152 + (rand() - 0.45) * 44);
    const blue = Math.min(255, shade + 24);
    const alphaGrad = mCtx.createLinearGradient(0, 0, 0, tipY);
    alphaGrad.addColorStop(0, 'rgba(255,255,255,0.95)');
    alphaGrad.addColorStop(0.55, 'rgba(255,255,255,0.88)');
    alphaGrad.addColorStop(0.84, 'rgba(255,255,255,0.42)');
    alphaGrad.addColorStop(1, 'rgba(255,255,255,0.0)');

    const colorGrad = aCtx.createLinearGradient(0, 0, 0, tipY);
    const rootS = Math.round(shade * 0.84);
    const tipS = Math.min(245, Math.round(shade * 1.12));
    colorGrad.addColorStop(0, `rgb(${rootS},${rootS + 4},${Math.min(255, rootS + 24)})`);
    colorGrad.addColorStop(0.45, `rgb(${shade},${shade + 6},${blue})`);
    colorGrad.addColorStop(1, `rgb(${tipS},${tipS + 4},${Math.min(255, tipS + 22)})`);

    const strokePath = ctx => {
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.bezierCurveTo(x0 + sway * 0.4, tipY * 0.33, x0 + sway, tipY * 0.68, x0 + sway * 0.8 + sway2, tipY);
      ctx.stroke();
    };

    mCtx.strokeStyle = alphaGrad;
    mCtx.lineWidth = lineW * 1.15;
    mCtx.lineCap = 'round';
    strokePath(mCtx);

    aCtx.strokeStyle = colorGrad;
    aCtx.lineWidth = lineW * 1.35;
    aCtx.lineCap = 'round';
    strokePath(aCtx);

    const bVal = Math.round(115 + rand() * 110);
    bCtx.strokeStyle = `rgb(${bVal},${bVal},${bVal})`;
    bCtx.lineWidth = lineW;
    bCtx.lineCap = 'round';
    strokePath(bCtx);
  }

  // Convert bump canvas to tangent-space normal map for crisp silky specular breakup.
  const bData = bCtx.getImageData(0, 0, w, h).data;
  const nCanvas = document.createElement('canvas');
  nCanvas.width = w; nCanvas.height = h;
  const nCtx = nCanvas.getContext('2d');
  const nImg = nCtx.createImageData(w, h);
  const nd = nImg.data;
  for (let y = 0; y < h; y++) {
    const ym = Math.max(0, y - 1), yp = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const xm = Math.max(0, x - 1), xp = Math.min(w - 1, x + 1);
      const dx = (bData[(y * w + xp) * 4] - bData[(y * w + xm) * 4]) / 255 * 2.6;
      const dy = (bData[(yp * w + x) * 4] - bData[(ym * w + x) * 4]) / 255 * 1.2;
      const len = Math.hypot(-dx, -dy, 1) || 1;
      const i = (y * w + x) * 4;
      nd[i] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      nd[i + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      nd[i + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      nd[i + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const alphaMap = new THREE.CanvasTexture(alphaCanvas);
  alphaMap.anisotropy = 8;

  const normalMap = new THREE.CanvasTexture(nCanvas);
  normalMap.anisotropy = 8;

  cachedHairTextures = { map, alphaMap, normalMap };
  return cachedHairTextures;
}

export function createHairCardMaterial() {
  const { map, alphaMap, normalMap } = createHairCardTextures();
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#c6d0ea'),
    map,
    alphaMap,
    normalMap,
    normalScale: new THREE.Vector2(0.75, 0.45),
    transparent: true,
    alphaTest: 0.08,
    depthWrite: false,
    roughness: 0.46,
    metalness: 0.02,
    sheen: 0.42,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color('#eef4ff'),
    specularIntensity: 0.48,
    envMapIntensity: 0.85,
    side: THREE.DoubleSide,
  });
  return mat;
}

// Build a curved ribbon hair-card mesh along a 3D CatmullRom path.
function appendCard(positions, uvs, indices, points, width, arch = 0.0025, rows = 20, cols = 4) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  const start = positions.length / 3;
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    const p = curve.getPoint(v);
    const tangent = curve.getTangent(v);
    const across = new THREE.Vector3(-tangent.y, tangent.x, 0);
    if (across.lengthSq() < 0.0001) across.set(1, 0, 0);
    across.normalize();
    const normal = new THREE.Vector3().crossVectors(tangent, across).normalize();
    const wProfile = width * (0.72 + 0.36 * Math.sin(Math.PI * Math.pow(v, 0.7)));
    for (let i = 0; i <= cols; i++) {
      const u = i / cols;
      const s = u * 2 - 1; // -1..1
      const q = p.clone()
        .addScaledVector(across, s * wProfile * 0.5)
        .addScaledVector(normal, arch * (1 - s * s));
      positions.push(q.x, q.y, q.z);
      uvs.push(u, 1 - v);
      if (i && j) {
        const k = start + j * (cols + 1) + i;
        const b = k - (cols + 1);
        indices.push(b - 1, k - 1, k, b - 1, k, b);
      }
    }
  }
}

// Add delicate wispy translucent hair cards over the bangs, face-framing locks,
// and flowing flyaway waist-length outer strands matching the semi-realistic reference.
export function addFlowingHairCards(parent) {
  const positions = [], uvs = [], indices = [];

  // 1. Delicate wispy bangs layer seated flush against the solid crown/fringe
  //    (starts smoothly below the apex so there is zero crown halo or V-notch).
  for (let i = 0; i < 16; i++) {
    const u = i / 15 * 2 - 1; // -1..1
    const angle = u * 1.05;
    const pts = [];
    for (let s = 0; s <= 5; s++) {
      const t = s / 5;
      const polar = 0.36 + t * (1.30 + 0.06 * Math.abs(u) + 0.04 * Math.sin(i * 2.3));
      const a = angle + Math.sin(t * Math.PI) * (u < 0 ? -0.035 : 0.035);
      const r = 0.1008 + 0.0022 * Math.sin(t * Math.PI);
      pts.push([
        r * Math.sin(polar) * Math.sin(a),
        1.640 + (r + 0.0135) * Math.cos(polar),
        -0.012 + (r + 0.0032) * Math.sin(polar) * Math.cos(a),
      ]);
    }
    appendCard(positions, uvs, indices, pts, 0.025 + 0.005 * (i % 2), 0.0014, 16, 4);
  }

  // 2. Flowing translucent flyaway long hair emerging cleanly BELOW and BEHIND
  //    the side bows and fanning gracefully past the shoulders toward the waist.
  for (const sign of [-1, 1]) {
    const flyaways = [
      // Outer billowing shoulder-to-waist veil strands (anchored cleanly below bows)
      [
        [sign * 0.094, 1.595, -0.042],
        [sign * 0.136, 1.485, -0.056],
        [sign * 0.194, 1.355, -0.066],
        [sign * 0.242, 1.215, -0.070],
        [sign * 0.252, 1.105, -0.064],
      ],
      [
        [sign * 0.096, 1.585, -0.048],
        [sign * 0.152, 1.455, -0.062],
        [sign * 0.222, 1.315, -0.074],
        [sign * 0.278, 1.195, -0.076],
        [sign * 0.288, 1.125, -0.068],
      ],
      [
        [sign * 0.088, 1.590, -0.038],
        [sign * 0.124, 1.470, -0.048],
        [sign * 0.164, 1.315, -0.058],
        [sign * 0.188, 1.160, -0.062],
        [sign * 0.178, 1.045, -0.056],
      ],
      // Soft mid-back wispy outer veil smoothing the lower back tips
      [
        [sign * 0.058, 1.560, -0.082],
        [sign * 0.082, 1.410, -0.096],
        [sign * 0.105, 1.250, -0.102],
        [sign * 0.118, 1.110, -0.098],
        [sign * 0.110, 1.020, -0.090],
      ],
    ];
    flyaways.forEach((pts, idx) => {
      appendCard(positions, uvs, indices, pts, idx === 3 ? 0.065 : 0.056, 0.0026, 22, 4);
    });
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const mesh = new THREE.Mesh(geometry, createHairCardMaterial());
  mesh.name = 'flowing-hair-cards';
  mesh.renderOrder = 2;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}
