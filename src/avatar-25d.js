import * as THREE from 'three';
import {initDialogue} from './dialogue.js';
import {createSpeechVisemes} from './speech-visemes.js';
import {getCharacter} from './characters.js';
import './style.css';

const params = new URLSearchParams(location.search);
const isInterpret = params.get('mode') === 'interpret';
const reviewExpression = params.get('expression');
const initialView = params.get('pose') === 'full' ? 'full' : 'portrait';
const initialYaw = Number.isFinite(Number(params.get('yaw'))) ? ((Number(params.get('yaw')) % 360) + 360) % 360 : 0;
const initialCharId = params.get('character') || localStorage.getItem('silk-character') || 'silk';

const mount = document.querySelector('#scene');
const loadingEl = document.querySelector('#loading');
const hintEl = document.querySelector('.scene-hint');
const characterSwitch = document.querySelector('.character-switch');

if (characterSwitch && isInterpret) {
  characterSwitch.hidden = true;
}

if (isInterpret) {
  document.querySelector('.conversation').hidden = true;
  mount.classList.add('interpret-stage');
}

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: false,
  powerPreference: 'high-performance',
});
renderer.setClearColor('#2b2b2e', 1);
renderer.setPixelRatio(Math.min(devicePixelRatio * 1.5, 2.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
mount.appendChild(renderer.domElement);
renderer.domElement.setAttribute('aria-label', 'Silk 2.5D 角色，左右 360° 拖动旋转，滚轮缩放，双击回正');
renderer.domElement.tabIndex = 0;

if (hintEl && !isInterpret) {
  hintEl.hidden = false;
  hintEl.textContent = '左右 360° 拖动旋转 · 滚轮缩放 · 双击回正';
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
camera.position.set(0, 0, 3.2);

// Full-screen studio cyclorama backdrop matching exact portrait lighting gradient
const bgMat = new THREE.ShaderMaterial({
  depthWrite: false,
  depthTest: false,
  uniforms: {
    uPointer: {value: new THREE.Vector2(0, 0)},
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.9999, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec2 uPointer;
    varying vec2 vUv;
    void main() {
      vec3 topCol = vec3(0.137, 0.137, 0.145);
      vec3 midCol = vec3(0.184, 0.184, 0.192);
      vec3 botCol = vec3(0.224, 0.224, 0.232);
      vec3 col = vUv.y > 0.5
        ? mix(midCol, topCol, (vUv.y - 0.5) * 2.0)
        : mix(botCol, midCol, vUv.y * 2.0);
      vec2 glowCenter = vec2(0.50 + uPointer.x * 0.05, 0.62 - uPointer.y * 0.04);
      float glow = exp(-dot(vUv - glowCenter, vUv - glowCenter) * 2.8);
      col += vec3(0.026, 0.026, 0.032) * glow;
      float vig = smoothstep(1.18, 0.25, length((vUv - 0.5) * vec2(1.22, 1.05)));
      col *= mix(0.88, 1.0, vig);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
});
const bgQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMat);
bgQuad.frustumCulled = false;
bgQuad.renderOrder = -10;
scene.add(bgQuad);

// Texture loader
const loader = new THREE.TextureLoader();
function loadTex(url, srgb = true) {
  return new Promise(resolve => {
    loader.load(
      url,
      tex => {
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        resolve(tex);
      },
      undefined,
      () => resolve(null),
    );
  });
}

const emptyData = new Uint8Array([0, 0, 0, 0]);
const emptyTex = new THREE.DataTexture(emptyData, 1, 1, THREE.RGBAFormat);
emptyTex.needsUpdate = true;

// Face crop rectangle in base portrait UV coordinates (479x1024, crop (144,32,368,256))
const FACE_RECT = new THREE.Vector4(
  144 / 479,
  1 - 256 / 1024,
  224 / 479,
  224 / 1024,
);

const uniforms = {
  uTexA: {value: emptyTex},
  uTexB: {value: emptyTex},
  uBlend: {value: 0},
  uShiftA: {value: 0},
  uShiftB: {value: 0},
  uFrontWeight: {value: 1},
  uMaps: {value: emptyTex},
  uBlinkMap: {value: emptyTex},
  uSpeakMap: {value: emptyTex},
  uHappyMap: {value: emptyTex},
  uFaceRect: {value: FACE_RECT},
  uParallax: {value: new THREE.Vector2(0, 0)},
  uGaze: {value: new THREE.Vector2(0, 0)},
  uTime: {value: 0},
  uBreath: {value: 0},
  uBlink: {value: 0},
  uSpeak: {value: 0},
  uMouthRound: {value: 0},
  uMouthSpread: {value: 0},
  uHappy: {value: 0},
  uThinking: {value: 0},
  uRimStrength: {value: 0.14},
  uTexelSize: {value: new THREE.Vector2(1 / 958, 1 / 2048)},
  uSharpness: {value: 0.44},
};

const portraitMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms,
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D uTexA;
    uniform sampler2D uTexB;
    uniform float uBlend;
    uniform float uShiftA;
    uniform float uShiftB;
    uniform float uFrontWeight;
    uniform sampler2D uMaps;
    uniform sampler2D uBlinkMap;
    uniform sampler2D uSpeakMap;
    uniform sampler2D uHappyMap;
    uniform vec4 uFaceRect;
    uniform vec2 uParallax;
    uniform vec2 uGaze;
    uniform float uTime;
    uniform float uBreath;
    uniform float uBlink;
    uniform float uSpeak;
    uniform float uMouthRound;
    uniform float uMouthSpread;
    uniform float uHappy;
    uniform float uThinking;
    uniform float uRimStrength;
    uniform vec2 uTexelSize;
    uniform float uSharpness;
    varying vec2 vUv;

    // Real-time Contrast Adaptive Sharpening (AMD FidelityFX CAS) for crisp micro-detail
    vec4 sampleCAS(sampler2D tex, vec2 uv) {
      vec2 cUv = clamp(uv, 0.001, 0.999);
      vec3 c = texture2D(tex, cUv).rgb;
      vec3 n = texture2D(tex, clamp(cUv + vec2(0.0, uTexelSize.y), 0.001, 0.999)).rgb;
      vec3 s = texture2D(tex, clamp(cUv - vec2(0.0, uTexelSize.y), 0.001, 0.999)).rgb;
      vec3 e = texture2D(tex, clamp(cUv + vec2(uTexelSize.x, 0.0), 0.001, 0.999)).rgb;
      vec3 w = texture2D(tex, clamp(cUv - vec2(uTexelSize.x, 0.0), 0.001, 0.999)).rgb;
      vec3 minRGB = min(c, min(min(n, s), min(e, w)));
      vec3 maxRGB = max(c, max(max(n, s), max(e, w)));
      vec3 amp = sqrt(clamp(min(minRGB, 1.0 - maxRGB) / max(maxRGB, vec3(0.001)), 0.0, 1.0));
      vec3 weight = -amp * mix(0.10, 0.20, uSharpness);
      return vec4(clamp((c + (n + s + e + w) * weight) / (1.0 + 4.0 * weight), 0.0, 1.0), 1.0);
    }

    // 8-step Parallax Occlusion Mapping for crisp, non-smeared 2.5D depth
    vec2 parallaxUv(vec2 uv, vec2 shift) {
      const int STEPS = 8;
      float layerStep = 1.0 / float(STEPS);
      vec2 deltaUv = shift * layerStep;
      vec2 curUv = uv;
      float curLayer = 1.0;
      float mapDepth = texture2D(uMaps, clamp(curUv, 0.002, 0.998)).r;
      for (int i = 0; i < STEPS; i++) {
        if (curLayer <= mapDepth) break;
        curUv -= deltaUv;
        curLayer -= layerStep;
        mapDepth = texture2D(uMaps, clamp(curUv, 0.002, 0.998)).r;
      }
      vec2 prevUv = curUv + deltaUv;
      float afterD = mapDepth - curLayer;
      float beforeD = texture2D(uMaps, clamp(prevUv, 0.002, 0.998)).r - (curLayer + layerStep);
      float w = clamp(afterD / max(0.0001, afterD - beforeD), 0.0, 1.0);
      return mix(curUv, prevUv, w);
    }

    vec4 sampleTurntable(vec2 uv) {
      // Smooth 2.5D parallax cross-warp between adjacent 45-degree turntable views
      if (uBlend <= 0.001) {
        return sampleCAS(uTexA, uv);
      }
      if (uBlend >= 0.999) {
        return sampleCAS(uTexB, uv);
      }
      float d = texture2D(uMaps, clamp(uv, 0.002, 0.998)).r;
      float fg = smoothstep(0.05, 0.55, d);
      vec4 colA = sampleCAS(uTexA, uv + vec2(uShiftA * fg, 0.0));
      vec4 colB = sampleCAS(uTexB, uv + vec2(uShiftB * fg, 0.0));
      return mix(colA, colB, uBlend);
    }

    void main() {
      // 1. Multi-step 2.5D parallax shift
      vec2 shift = uParallax * vec2(0.036, 0.020);
      vec2 pUv = parallaxUv(vUv + shift * 0.52, shift);

      vec3 maps = texture2D(uMaps, clamp(pUv, 0.002, 0.998)).rgb;
      float depth = maps.r;
      float swayMask = maps.g;
      float breathMask = maps.b;

      // 2. Gentle organic breathing (chest lift + micro width expansion)
      float breathY = uBreath * 0.0036 * breathMask;
      float breathX = (pUv.x - 0.542) * (-uBreath * 0.011 * breathMask);
      pUv += vec2(breathX, -breathY);

      // 3. Soft hair & skirt breeze wave
      float wave1 = sin(uTime * 1.55 - pUv.y * 10.5 + pUv.x * 4.0);
      float wave2 = sin(uTime * 2.45 - pUv.y * 16.0 - pUv.x * 3.0);
      vec2 breeze = vec2(
        (wave1 * 0.0026 + wave2 * 0.0010) * swayMask,
        (wave1 * 0.0006) * swayMask
      );
      pUv += breeze;

      // 4. Subtle eye gaze tracking (active near front 0 deg)
      vec2 fUv = (pUv - uFaceRect.xy) / uFaceRect.zw;
      vec2 baseUv = pUv;
      if (uFrontWeight > 0.01 && fUv.x > 0.0 && fUv.x < 1.0 && fUv.y > 0.0 && fUv.y < 1.0) {
        vec2 leftIris = vec2(0.428, 0.586);
        vec2 rightIris = vec2(0.620, 0.586);
        float lMask = exp(-dot((fUv - leftIris) / vec2(0.044, 0.036), (fUv - leftIris) / vec2(0.044, 0.036)));
        float rMask = exp(-dot((fUv - rightIris) / vec2(0.044, 0.036), (fUv - rightIris) / vec2(0.044, 0.036)));
        float eyeMask = clamp(lMask + rMask, 0.0, 1.0) * (1.0 - uBlink) * uFrontWeight;
        baseUv -= uGaze * vec2(0.0022, 0.0013) * eyeMask;
        if (uThinking > 0.001) {
          baseUv -= vec2(0.0014, 0.0011) * uThinking * eyeMask;
        }
      }

      vec4 col = sampleTurntable(baseUv);

      // 5. Pixel-aligned RGBA expression patches (front view)
      if (uFrontWeight > 0.01 && fUv.x > 0.005 && fUv.x < 0.995 && fUv.y > 0.005 && fUv.y < 0.995) {
        if (uHappy > 0.002) {
          vec4 hap = texture2D(uHappyMap, fUv);
          col.rgb = mix(col.rgb, hap.rgb, hap.a * uHappy * uFrontWeight);
        }
        if (uSpeak > 0.002) {
          vec2 mouthCenter = vec2(0.525, 0.438);
          vec2 mUv = fUv - mouthCenter;
          mUv.x *= 1.0 + uMouthRound * 0.16 - uMouthSpread * 0.12;
          mUv.y *= 1.0 - uMouthRound * 0.08 + uMouthSpread * 0.06;
          vec4 spk = texture2D(uSpeakMap, clamp(mouthCenter + mUv, 0.001, 0.999));
          col.rgb = mix(col.rgb, spk.rgb, spk.a * uSpeak * uFrontWeight);
        }
        if (uBlink > 0.002) {
          vec4 blk = texture2D(uBlinkMap, fUv);
          col.rgb = mix(col.rgb, blk.rgb, blk.a * uBlink * uFrontWeight);
        }
      }

      // 6. Subtle interactive studio rim-light shimmer on foreground silhouette
      float dR = texture2D(uMaps, clamp(pUv + vec2(0.006, 0.0), 0.002, 0.998)).r;
      float dL = texture2D(uMaps, clamp(pUv - vec2(0.006, 0.0), 0.002, 0.998)).r;
      float edgeGrad = clamp((dL - dR) * uParallax.x * 2.2 + abs(dL - dR) * 0.45, 0.0, 1.0);
      float rim = edgeGrad * smoothstep(0.15, 0.55, depth) * uRimStrength;
      col.rgb += vec3(0.84, 0.88, 0.98) * rim * 0.32;

      // 7. Seamless horizontal & vertical edge feathering into studio backdrop
      float edgeX = smoothstep(0.0, 0.09, vUv.x) * smoothstep(1.0, 0.91, vUv.x);
      float edgeY = smoothstep(0.0, 0.035, vUv.y) * smoothstep(1.0, 0.965, vUv.y);
      col.a = edgeX * edgeY;

      gl_FragColor = col;
      #include <colorspace_fragment>
    }
  `,
});

const ASPECT = 479 / 1024;
const PLANE_H = 2.0;
const PLANE_W = PLANE_H * ASPECT;
const card = new THREE.Mesh(new THREE.PlaneGeometry(PLANE_W, PLANE_H, 1, 1), portraitMat);
scene.add(card);

// Camera presets: portrait (waist-up) vs full (head-to-toe)
let view = initialView;
const camTarget = {x: 0.038, y: 0.54, z: 1.82};
const camCurrent = {x: 0.038, y: 0.54, z: 1.82};
let zoomFactor = 1.0;

function applyViewPreset(nextView, immediate = false) {
  view = nextView;
  zoomFactor = 1.0;
  if (view === 'portrait') {
    camTarget.x = 0.038;
    camTarget.y = 0.54;
    camTarget.z = 1.82;
  } else {
    camTarget.x = 0.025;
    camTarget.y = 0.0;
    camTarget.z = 3.62;
  }
  if (immediate) {
    camCurrent.x = camTarget.x;
    camCurrent.y = camTarget.y;
    camCurrent.z = camTarget.z;
  }
  document.querySelectorAll('.scene-tools button[data-view]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.view === view));
  });
}

document.querySelectorAll('.scene-tools button[data-view]').forEach(btn => {
  btn.addEventListener('click', () => applyViewPreset(btn.dataset.view));
});
applyViewPreset(view, true);

// 8-angle 360-degree turntable state
const ANGLE_URLS = [
  '/character/live25d/base.png',
  '/character/live25d/angle_045.png',
  '/character/live25d/angle_090.png',
  '/character/live25d/angle_135.png',
  '/character/live25d/angle_180.png',
  '/character/live25d/angle_225.png',
  '/character/live25d/angle_270.png',
  '/character/live25d/angle_315.png',
];
const turntableTextures = new Array(8).fill(null);

let yawDeg = initialYaw;       // Continuous 0..360 deg
let yawVelocity = 0;           // Inertial spin velocity (deg/s)
let resetTargetYaw = null;     // Smooth glide back to 0 deg on double-click
let pitchDrag = 0;

// Interactive pointer parallax + 360-degree horizontal drag + scroll zoom
const pointerTarget = {x: 0, y: 0};
const pointerCurrent = {x: 0, y: 0};
let dragging = false;
let lastPointer = {x: 0, y: 0};
let lastMoveTime = 0;

mount.addEventListener('pointermove', e => {
  const rect = mount.getBoundingClientRect();
  const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
  const ny = -(((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
  if (dragging) {
    const dx = e.clientX - lastPointer.x;
    const dy = e.clientY - lastPointer.y;
    const now = performance.now();
    const dt = Math.max(0.008, (now - lastMoveTime) * 0.001);
    // Dragging left turns character clockwise (0 -> 45 -> 90 -> 180 -> 270 -> 360)
    const dYaw = -dx * 0.42;
    yawDeg = ((yawDeg + dYaw) % 360 + 360) % 360;
    yawVelocity = THREE.MathUtils.clamp(dYaw / dt, -260, 260);
    pitchDrag = THREE.MathUtils.clamp(pitchDrag - dy * 0.0045, -0.65, 0.65);
    resetTargetYaw = null;
    lastPointer = {x: e.clientX, y: e.clientY};
    lastMoveTime = now;
  } else {
    pointerTarget.x = THREE.MathUtils.clamp(nx * 0.72, -0.82, 0.82);
    pointerTarget.y = THREE.MathUtils.clamp(ny * 0.62, -0.62, 0.62);
  }
});

mount.addEventListener('pointerdown', e => {
  if (e.target.closest('button, a')) return;
  dragging = true;
  yawVelocity = 0;
  resetTargetYaw = null;
  lastPointer = {x: e.clientX, y: e.clientY};
  lastMoveTime = performance.now();
  mount.setPointerCapture?.(e.pointerId);
});

const endDrag = () => {
  if (!dragging) return;
  dragging = false;
  if (performance.now() - lastMoveTime > 90) yawVelocity = 0;
};
mount.addEventListener('pointerup', endDrag);
mount.addEventListener('pointercancel', endDrag);
mount.addEventListener('pointerleave', () => {
  if (!dragging) {
    pointerTarget.x = 0;
    pointerTarget.y = 0;
  }
});

mount.addEventListener('dblclick', e => {
  if (e.target.closest('button, a')) return;
  resetTargetYaw = 0;
  yawVelocity = 0;
});

mount.addEventListener('wheel', e => {
  e.preventDefault();
  zoomFactor = THREE.MathUtils.clamp(zoomFactor * (1 + e.deltaY * 0.0012), 0.62, 1.55);
}, {passive: false});

// Dialogue, speech visemes, and expression state
let speaking = false;
let analyser = null;
let samples = null;
let visemes = null;
let expression = reviewExpression || 'neutral';

const onSpeech = (playing, source) => {
  speaking = playing;
  analyser = source || null;
  if (source) {
    source.fftSize = 2048;
    samples = new Float32Array(source.fftSize);
    visemes = createSpeechVisemes(source.context.sampleRate, source.fftSize);
  } else {
    samples = null;
    visemes = null;
  }
};

const onExpression = next => {
  if (!reviewExpression) expression = next || 'neutral';
};

if (isInterpret) {
  void import('./interpretation.js').then(({initInterpretation}) => initInterpretation(onSpeech));
} else {
  initDialogue(onSpeech, onExpression);
}

// Resize handling
function resize() {
  const {width, height} = mount.getBoundingClientRect();
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(mount);
resize();

// Animation loop
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let lastTime = 0;
let nextBlinkAt = 2.2;
let blinkTimer = -1;
let speakSmooth = 0;
let roundSmooth = 0;
let spreadSmooth = 0;
let happySmooth = 0;
let thinkingSmooth = 0;
const tiltCurrent = {x: 0, z: 0};

function shortestDeltaDeg(from, to) {
  return ((to - from + 540) % 360) - 180;
}

function animate(now) {
  requestAnimationFrame(animate);
  const t = now * 0.001;
  const dt = Math.min(0.05, Math.max(0.001, t - lastTime));
  lastTime = t;
  const motionScale = reducedMotion.matches ? 0.15 : 1.0;

  // Inertial 360-degree rotation + magnetic snap to nearest crisp 45-degree view on release
  if (!dragging) {
    if (resetTargetYaw !== null) {
      const delta = shortestDeltaDeg(yawDeg, resetTargetYaw);
      if (Math.abs(delta) < 0.2) {
        yawDeg = resetTargetYaw;
        resetTargetYaw = null;
      } else {
        yawDeg = ((yawDeg + delta * (1 - Math.exp(-dt * 7.5))) % 360 + 360) % 360;
      }
    } else if (Math.abs(yawVelocity) > 18.0) {
      yawDeg = ((yawDeg + yawVelocity * dt) % 360 + 360) % 360;
      yawVelocity *= Math.exp(-dt * 5.2);
    } else {
      yawVelocity = 0;
      // Gently snap to the nearest crisp 45-degree turntable frame so resting views never ghost
      const nearestDetent = (Math.round(yawDeg / 45.0) * 45.0) % 360;
      const snapDelta = shortestDeltaDeg(yawDeg, nearestDetent);
      if (Math.abs(snapDelta) < 0.15) {
        yawDeg = nearestDetent;
      } else {
        yawDeg = ((yawDeg + snapDelta * (1 - Math.exp(-dt * 9.5))) % 360 + 360) % 360;
      }
    }
    pitchDrag = THREE.MathUtils.lerp(pitchDrag, 0, 1 - Math.exp(-dt * 3.0));
  }

  // Select the two adjacent 45-degree turntable keyframes (tight midpoint blend prevents ghosting)
  const slot = yawDeg / 45.0;
  const idxA = Math.floor(slot) % 8;
  const idxB = (idxA + 1) % 8;
  const frac = slot - Math.floor(slot);
  const tightFrac = THREE.MathUtils.smoothstep(frac, 0.32, 0.68);
  const smoothBlend = tightFrac * tightFrac * (3.0 - 2.0 * tightFrac);

  const texA = turntableTextures[idxA] || turntableTextures[0] || emptyTex;
  const texB = turntableTextures[idxB] || texA;
  uniforms.uTexA.value = texA;
  uniforms.uTexB.value = texB;
  uniforms.uBlend.value = texA === texB ? 0.0 : smoothBlend;
  // Directional foreground shift during cross-fade to create continuous 3D turn illusion
  uniforms.uShiftA.value = frac * 0.022;
  uniforms.uShiftB.value = -(1.0 - frac) * 0.022;

  // Front-view weight for facial expressions (1.0 at 0 deg, fading out cleanly by 24 deg)
  const distFromFront = Math.abs(shortestDeltaDeg(yawDeg, 0));
  const frontWeight = 1.0 - THREE.MathUtils.smoothstep(distFromFront, 6.0, 24.0);
  uniforms.uFrontWeight.value = frontWeight;

  // Subtle idle micro-drift + hover parallax
  const idleX = Math.sin(t * 0.55) * 0.08 * motionScale;
  const idleY = Math.cos(t * 0.41) * 0.04 * motionScale;
  const targetPx = THREE.MathUtils.clamp(pointerTarget.x + idleX, -1.0, 1.0);
  const targetPy = THREE.MathUtils.clamp(pointerTarget.y + pitchDrag + idleY, -0.8, 0.8);

  const smooth = 1 - Math.exp(-dt * 6.5);
  pointerCurrent.x = THREE.MathUtils.lerp(pointerCurrent.x, targetPx, smooth);
  pointerCurrent.y = THREE.MathUtils.lerp(pointerCurrent.y, targetPy, smooth);

  // Expression gesture head tilt (scaled by frontWeight)
  let goalTiltZ = 0;
  let goalTiltX = 0;
  if (expression === 'happy') { goalTiltZ = 0.022; goalTiltX = -0.012; }
  else if (expression === 'thinking') { goalTiltZ = -0.026; goalTiltX = 0.015; }
  else if (expression === 'surprised') { goalTiltX = -0.020; }
  else if (expression === 'concerned') { goalTiltZ = -0.018; goalTiltX = 0.018; }
  else if (expression === 'reply') { goalTiltZ = 0.012; }

  tiltCurrent.x = THREE.MathUtils.lerp(tiltCurrent.x, goalTiltX * frontWeight, 1 - Math.exp(-dt * 4.5));
  tiltCurrent.z = THREE.MathUtils.lerp(tiltCurrent.z, goalTiltZ * frontWeight, 1 - Math.exp(-dt * 4.5));

  // Subtle physical plane tilt matching hover & between-frame turn momentum
  const localYawTilt = (frac > 0.5 ? frac - 1.0 : frac) * 0.10;
  card.rotation.y = pointerCurrent.x * 0.075 - localYawTilt;
  card.rotation.x = -pointerCurrent.y * 0.052 + tiltCurrent.x;
  card.rotation.z = tiltCurrent.z + Math.sin(t * 0.8) * 0.0035 * motionScale;

  uniforms.uParallax.value.set(pointerCurrent.x * (0.45 + 0.55 * frontWeight), pointerCurrent.y);
  uniforms.uGaze.value.set(
    THREE.MathUtils.clamp(pointerCurrent.x * 0.9, -1, 1),
    THREE.MathUtils.clamp(pointerCurrent.y * 0.9, -1, 1),
  );
  bgMat.uniforms.uPointer.value.set(pointerCurrent.x, pointerCurrent.y);

  // Breathing & time
  uniforms.uTime.value = t * motionScale;
  uniforms.uBreath.value = (Math.sin(t * 1.48) * 0.5 + 0.5) * motionScale;

  // Natural blinking
  let blinkVal = 0;
  if (reviewExpression === 'blink') {
    blinkVal = 1.0;
  } else {
    if (blinkTimer < 0 && t >= nextBlinkAt) {
      blinkTimer = 0;
      nextBlinkAt = t + 2.6 + Math.random() * 3.0;
    }
    if (blinkTimer >= 0) {
      blinkTimer += dt;
      const dur = 0.24;
      if (blinkTimer >= dur) {
        blinkTimer = -1;
      } else {
        const u = blinkTimer / dur;
        blinkVal = u < 0.42
          ? Math.sin((u / 0.42) * Math.PI * 0.5)
          : Math.cos(((u - 0.42) / 0.58) * Math.PI * 0.5);
      }
    }
  }
  uniforms.uBlink.value = blinkVal;

  // Speech lip-sync
  let targetOpen = 0, targetRound = 0, targetSpread = 0;
  if (reviewExpression === 'speaking') {
    targetOpen = 0.92;
  } else if (speaking) {
    if (analyser && samples && visemes) {
      analyser.getFloatTimeDomainData(samples);
      const pose = visemes(samples);
      targetOpen = THREE.MathUtils.clamp(pose.open * 1.15, 0, 1);
      targetRound = pose.round;
      targetSpread = pose.spread;
    } else {
      targetOpen = 0.35 + 0.45 * Math.abs(Math.sin(t * 11.5)) * (0.6 + 0.4 * Math.sin(t * 4.3));
    }
  }
  const lipRate = 1 - Math.exp(-dt * 18);
  speakSmooth = THREE.MathUtils.lerp(speakSmooth, targetOpen, lipRate);
  roundSmooth = THREE.MathUtils.lerp(roundSmooth, targetRound, lipRate);
  spreadSmooth = THREE.MathUtils.lerp(spreadSmooth, targetSpread, lipRate);
  uniforms.uSpeak.value = speakSmooth;
  uniforms.uMouthRound.value = roundSmooth;
  uniforms.uMouthSpread.value = spreadSmooth;

  // Expression weights
  const wantHappy = expression === 'happy' || expression === 'reply' ? (expression === 'happy' ? 1.0 : 0.45) : 0.0;
  const wantThinking = expression === 'thinking' ? 1.0 : 0.0;
  const exprRate = 1 - Math.exp(-dt * 5.0);
  happySmooth = THREE.MathUtils.lerp(happySmooth, wantHappy, exprRate);
  thinkingSmooth = THREE.MathUtils.lerp(thinkingSmooth, wantThinking, exprRate);
  uniforms.uHappy.value = happySmooth;
  uniforms.uThinking.value = thinkingSmooth;

  // Smooth camera zoom & framing
  const camRate = 1 - Math.exp(-dt * 6.0);
  camCurrent.x = THREE.MathUtils.lerp(camCurrent.x, camTarget.x, camRate);
  camCurrent.y = THREE.MathUtils.lerp(camCurrent.y, camTarget.y, camRate);
  camCurrent.z = THREE.MathUtils.lerp(camCurrent.z, camTarget.z * zoomFactor, camRate);
  camera.position.set(camCurrent.x, camCurrent.y, camCurrent.z);
  camera.lookAt(camCurrent.x, camCurrent.y, 0);

  renderer.render(scene, camera);
}

// Character switching & asset loader (supports Silk, Kanna, and future 2.5D characters)
let activeCharacter = getCharacter(initialCharId);
let loadRevision = 0;
let animationStarted = false;

function updateCharacterUI(char) {
  document.title = `${char.name} · 对话室`;
  const mono = document.querySelector('.chat-header .monogram');
  const title = document.querySelector('.chat-header h1');
  const welcome = document.querySelector('#messages .welcome');
  const msgInput = document.querySelector('#message');
  if (mono) {
    mono.textContent = char.monogram;
    mono.style.background = char.accent;
  }
  if (title) title.textContent = char.name;
  if (welcome) welcome.textContent = char.greeting;
  if (msgInput) msgInput.placeholder = char.placeholder;
  document.querySelectorAll('.character-switch button[data-character]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.character === char.id));
  });
}

function selectCharacter(id, isInitial = false) {
  const char = getCharacter(id);
  activeCharacter = char;
  localStorage.setItem('silk-character', char.id);
  updateCharacterUI(char);

  const preset = view === 'portrait' ? char.portraitCam : char.fullCam;
  camTarget.x = preset.x;
  camTarget.y = preset.y;
  camTarget.z = preset.z;
  uniforms.uFaceRect.value.set(...char.faceRect);

  if (!isInitial) {
    yawDeg = 0;
    yawVelocity = 0;
    resetTargetYaw = null;
  }

  const rev = ++loadRevision;
  const dir = char.assetDir;
  const angleUrls = [
    `${dir}/base.png`,
    `${dir}/angle_045.png`,
    `${dir}/angle_090.png`,
    `${dir}/angle_135.png`,
    `${dir}/angle_180.png`,
    `${dir}/angle_225.png`,
    `${dir}/angle_270.png`,
    `${dir}/angle_315.png`,
  ];

  if (loadingEl) {
    loadingEl.hidden = false;
    loadingEl.textContent = `正在载入「${char.name}」…`;
  }

  Promise.all([
    loadTex(angleUrls[0], true),
    loadTex(`${dir}/maps.png`, false),
    loadTex(`${dir}/blink.png`, true),
    loadTex(`${dir}/speak.png`, true),
    loadTex(`${dir}/happy.png`, true),
  ]).then(([base, maps, blink, speak, happy]) => {
    if (rev !== loadRevision) return;
    if (!base) {
      if (loadingEl) {
        loadingEl.hidden = false;
        loadingEl.textContent = `暂未放置「${char.name}」立绘（请放到 public${dir}/base.png），可点右上角切回 Silk。`;
      }
      return;
    }
    turntableTextures.fill(null);
    turntableTextures[0] = base;
    uniforms.uTexA.value = base;
    uniforms.uTexB.value = base;
    uniforms.uMaps.value = maps || emptyTex;
    uniforms.uBlinkMap.value = blink || emptyTex;
    uniforms.uSpeakMap.value = speak || emptyTex;
    uniforms.uHappyMap.value = happy || emptyTex;
    if (loadingEl) loadingEl.hidden = true;
    if (!animationStarted) {
      animationStarted = true;
      requestAnimationFrame(animate);
    }

    // Stream remaining 7 turnaround angles in parallel
    angleUrls.slice(1).forEach((url, i) => {
      void loadTex(url, true).then(tex => {
        if (rev === loadRevision && tex) turntableTextures[i + 1] = tex;
      });
    });
  });
}

document.querySelectorAll('.character-switch button[data-character]').forEach(btn => {
  btn.addEventListener('click', () => {
    if (btn.dataset.character !== activeCharacter.id) {
      selectCharacter(btn.dataset.character, false);
    }
  });
});

selectCharacter(initialCharId, true);
