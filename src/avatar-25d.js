import * as THREE from 'three';
import {initDialogue} from './dialogue.js';
import {createSpeechVisemes} from './speech-visemes.js';
import './style.css';

const params = new URLSearchParams(location.search);
const isInterpret = params.get('mode') === 'interpret';
const reviewExpression = params.get('expression');
const initialView = params.get('pose') === 'full' ? 'full' : 'portrait';
const initialYaw = Number.isFinite(Number(params.get('yaw'))) ? ((Number(params.get('yaw')) % 360) + 360) % 360 : 0;

const mount = document.querySelector('#scene');
const loadingEl = document.querySelector('#loading');
const hintEl = document.querySelector('.scene-hint');
const viewSwitch = document.querySelector('.view-switch');

if (viewSwitch) {
  if (isInterpret) {
    viewSwitch.hidden = true;
  } else {
    viewSwitch.href = '?view=3d';
    viewSwitch.textContent = '查看 3D 版';
  }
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
renderer.setClearColor('#191a1c', 1);
renderer.setPixelRatio(Math.min(devicePixelRatio * 1.5, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
mount.appendChild(renderer.domElement);
renderer.domElement.setAttribute('aria-label', 'Silk 2.5D 角色，左右无级 360° 拖动旋转，滚轮缩放，双击回正');
renderer.domElement.tabIndex = 0;

if (hintEl && !isInterpret) {
  hintEl.hidden = false;
  hintEl.textContent = '左右无级 360° 拖动旋转 · 滚轮缩放 · 双击回正';
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
camera.position.set(0, 0, 3.2);

// Full-screen studio backdrop matching the exact dark charcoal gradient of the 360 turntable video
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
      vec3 topCol = vec3(0.092, 0.098, 0.102);
      vec3 midCol = vec3(0.138, 0.145, 0.149);
      vec3 botCol = vec3(0.112, 0.116, 0.120);
      vec3 col = vUv.y > 0.42
        ? mix(midCol, topCol, (vUv.y - 0.42) / 0.58)
        : mix(botCol, midCol, vUv.y / 0.42);
      vec2 glowCenter = vec2(0.50 + uPointer.x * 0.04, 0.56 - uPointer.y * 0.03);
      float glow = exp(-dot(vUv - glowCenter, vUv - glowCenter) * 3.0);
      col += vec3(0.024, 0.025, 0.028) * glow;
      float vig = smoothstep(1.25, 0.28, length((vUv - 0.5) * vec2(1.22, 1.05)));
      col *= mix(0.84, 1.0, vig);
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
        tex.generateMipmaps = true;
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

// 120 HD stepless frames packed into 10 WebP atlases (4 cols x 3 rows = 12 frames each, 720x1152 per cell)
const ATLAS_COLS = 4;
const ATLAS_ROWS = 3;
const FRAMES_PER_ATLAS = ATLAS_COLS * ATLAS_ROWS; // 12
const TOTAL_FRAMES = 120; // 3.0 degrees per frame
const ATLAS_URLS = Array.from({length: 10}, (_, i) => `/character/live25d/spin_${i}.webp`);
const atlases = new Array(10).fill(null);

const uniforms = {
  uAtlas: {value: emptyTex},
  uCellOffset: {value: new THREE.Vector2(0, 1 - 1 / ATLAS_ROWS)},
  uCellScale: {value: new THREE.Vector2(1 / ATLAS_COLS, 1 / ATLAS_ROWS)},
  uTexelSize: {value: new THREE.Vector2(1 / (ATLAS_COLS * 720), 1 / (ATLAS_ROWS * 1152))},
  uSharpness: {value: 0.58},
  uFrontWeight: {value: 1},
  uParallax: {value: new THREE.Vector2(0, 0)},
  uTime: {value: 0},
  uBreath: {value: 0},
  uBlink: {value: 0},
  uSpeak: {value: 0},
  uHappy: {value: 0},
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
    uniform sampler2D uAtlas;
    uniform vec2 uCellOffset;
    uniform vec2 uCellScale;
    uniform vec2 uTexelSize;
    uniform float uSharpness;
    uniform float uFrontWeight;
    uniform vec2 uParallax;
    uniform float uTime;
    uniform float uBreath;
    uniform float uBlink;
    uniform float uSpeak;
    uniform float uHappy;
    varying vec2 vUv;

    // Real-time Contrast Adaptive Sharpening (CAS) inside the active atlas cell
    vec3 sampleCAS(vec2 atlasUv, vec2 minUv, vec2 maxUv) {
      vec3 c = texture2D(uAtlas, atlasUv).rgb;
      vec3 n = texture2D(uAtlas, clamp(atlasUv + vec2(0.0, uTexelSize.y), minUv, maxUv)).rgb;
      vec3 s = texture2D(uAtlas, clamp(atlasUv - vec2(0.0, uTexelSize.y), minUv, maxUv)).rgb;
      vec3 e = texture2D(uAtlas, clamp(atlasUv + vec2(uTexelSize.x, 0.0), minUv, maxUv)).rgb;
      vec3 w = texture2D(uAtlas, clamp(atlasUv - vec2(uTexelSize.x, 0.0), minUv, maxUv)).rgb;
      vec3 minRGB = min(c, min(min(n, s), min(e, w)));
      vec3 maxRGB = max(c, max(max(n, s), max(e, w)));
      vec3 amp = clamp(min(minRGB, 1.0 - maxRGB) / max(maxRGB, vec3(0.001)), 0.0, 1.0);
      amp = sqrt(amp);
      vec3 weight = -amp * mix(0.125, 0.22, uSharpness);
      return clamp((c + (n + s + e + w) * weight) / (1.0 + 4.0 * weight), 0.0, 1.0);
    }

    void main() {
      vec2 uv = vUv;

      // 1. Subtle organic breathing on upper torso (works at all 360 degrees)
      float breathMask = exp(-dot((uv - vec2(0.50, 0.72)) / vec2(0.26, 0.14), (uv - vec2(0.50, 0.72)) / vec2(0.26, 0.14)));
      uv.y -= uBreath * 0.0028 * breathMask;
      uv.x += (uv.x - 0.50) * (-uBreath * 0.008 * breathMask);

      // 2. Subtle front-view procedural eye blink & speaking mouth elasticity
      if (uFrontWeight > 0.01) {
        // Left & right eye centers in 448x720 cropped frame (v=0 bottom, v=1 top)
        if (uBlink > 0.005) {
          vec2 lEye = vec2(0.466, 0.854);
          vec2 rEye = vec2(0.530, 0.854);
          float lM = exp(-dot((uv - lEye) / vec2(0.022, 0.011), (uv - lEye) / vec2(0.022, 0.011)));
          float rM = exp(-dot((uv - rEye) / vec2(0.022, 0.011), (uv - rEye) / vec2(0.022, 0.011)));
          float eyeW = clamp(lM + rM, 0.0, 1.0) * uBlink * uFrontWeight;
          // Gently close upper eyelid downward over iris
          uv.y += eyeW * 0.0095 * smoothstep(0.844, 0.864, uv.y);
        }
        if (uSpeak > 0.005) {
          vec2 mouth = vec2(0.498, 0.822);
          float mMask = exp(-dot((uv - mouth) / vec2(0.020, 0.012), (uv - mouth) / vec2(0.020, 0.012)));
          // Subtle jaw drop while speaking
          uv.y += (uv.y - mouth.y) * (-uSpeak * 0.24 * mMask * uFrontWeight);
        }
      }

      // 3. Map local UV into the active atlas cell with half-pixel margin + GPU CAS sharpening
      vec2 safeUv = clamp(uv, vec2(0.003, 0.002), vec2(0.997, 0.998));
      vec2 atlasUv = uCellOffset + safeUv * uCellScale;
      vec2 minUv = uCellOffset + uTexelSize * 1.5;
      vec2 maxUv = uCellOffset + uCellScale - uTexelSize * 1.5;
      vec4 col = vec4(sampleCAS(atlasUv, minUv, maxUv), 1.0);

      // Soft warm cheek glow when happy & facing front
      if (uHappy > 0.01 && uFrontWeight > 0.01) {
        float blushL = exp(-dot((uv - vec2(0.462, 0.836)) / vec2(0.022, 0.012), (uv - vec2(0.462, 0.836)) / vec2(0.022, 0.012)));
        float blushR = exp(-dot((uv - vec2(0.534, 0.836)) / vec2(0.022, 0.012), (uv - vec2(0.534, 0.836)) / vec2(0.022, 0.012)));
        float blush = clamp(blushL + blushR, 0.0, 1.0) * uHappy * uFrontWeight * 0.14;
        col.rgb = mix(col.rgb, col.rgb * vec3(1.12, 0.92, 0.92), blush);
      }

      // 4. Seamless edge feathering into studio backdrop
      float edgeX = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
      float edgeY = smoothstep(0.0, 0.04, vUv.y) * smoothstep(1.0, 0.96, vUv.y);
      col.a = edgeX * edgeY;

      gl_FragColor = col;
      #include <colorspace_fragment>
    }
  `,
});

const ASPECT = 448 / 720;
const PLANE_H = 2.0;
const PLANE_W = PLANE_H * ASPECT;
const card = new THREE.Mesh(new THREE.PlaneGeometry(PLANE_W, PLANE_H, 1, 1), portraitMat);
scene.add(card);

// Camera presets: portrait (waist-up close-up) vs full (head-to-toe)
let view = initialView;
const camTarget = {x: 0.0, y: 0.44, z: 1.92};
const camCurrent = {x: 0.0, y: 0.44, z: 1.92};
let zoomFactor = 1.0;

function applyViewPreset(nextView, immediate = false) {
  view = nextView;
  zoomFactor = 1.0;
  if (view === 'portrait') {
    camTarget.x = 0.0;
    camTarget.y = 0.44;
    camTarget.z = 1.92;
  } else {
    camTarget.x = 0.0;
    camTarget.y = 0.0;
    camTarget.z = 3.58;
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

// Stepless 360-degree rotation state (NO magnetic snap — stop cleanly at ANY degree!)
let yawDeg = initialYaw;
let yawVelocity = 0;
let resetTargetYaw = null;
let pitchDrag = 0;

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
    const dYaw = -dx * 0.45;
    yawDeg = ((yawDeg + dYaw) % 360 + 360) % 360;
    yawVelocity = THREE.MathUtils.clamp(dYaw / dt, -320, 320);
    pitchDrag = THREE.MathUtils.clamp(pitchDrag - dy * 0.004, -0.55, 0.55);
    resetTargetYaw = null;
    lastPointer = {x: e.clientX, y: e.clientY};
    lastMoveTime = now;
  } else {
    pointerTarget.x = THREE.MathUtils.clamp(nx * 0.65, -0.75, 0.75);
    pointerTarget.y = THREE.MathUtils.clamp(ny * 0.55, -0.55, 0.55);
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
  if (performance.now() - lastMoveTime > 80) yawVelocity = 0;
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

function resize() {
  const {width, height} = mount.getBoundingClientRect();
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(mount);
resize();

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let lastTime = 0;
let nextBlinkAt = 2.4;
let blinkTimer = -1;
let speakSmooth = 0;
let happySmooth = 0;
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

  // Smooth inertial glide — stops cleanly at ANY arbitrary degree (stepless 360!)
  if (!dragging) {
    if (resetTargetYaw !== null) {
      const delta = shortestDeltaDeg(yawDeg, resetTargetYaw);
      if (Math.abs(delta) < 0.2) {
        yawDeg = resetTargetYaw;
        resetTargetYaw = null;
      } else {
        yawDeg = ((yawDeg + delta * (1 - Math.exp(-dt * 7.5))) % 360 + 360) % 360;
      }
    } else if (Math.abs(yawVelocity) > 0.5) {
      yawDeg = ((yawDeg + yawVelocity * dt) % 360 + 360) % 360;
      yawVelocity *= Math.exp(-dt * 4.5);
    } else {
      yawVelocity = 0;
    }
    pitchDrag = THREE.MathUtils.lerp(pitchDrag, 0, 1 - Math.exp(-dt * 3.0));
  }

  // Pick the exact native frame out of 120 (3.0 deg/frame -> stepless & razor-sharp!)
  const frameIdx = Math.round((yawDeg / 360.0) * TOTAL_FRAMES) % TOTAL_FRAMES;
  const atlasIdx = Math.floor(frameIdx / FRAMES_PER_ATLAS);
  const localIdx = frameIdx % FRAMES_PER_ATLAS;
  const col = localIdx % ATLAS_COLS;
  const row = Math.floor(localIdx / ATLAS_COLS);

  const activeAtlas = atlases[atlasIdx] || atlases[0] || emptyTex;
  uniforms.uAtlas.value = activeAtlas;
  // WebGL texture V=0 is bottom, PIL row=0 is top -> flip row index
  uniforms.uCellOffset.value.set(
    col / ATLAS_COLS,
    1.0 - (row + 1) / ATLAS_ROWS,
  );

  const distFromFront = Math.abs(shortestDeltaDeg(yawDeg, 0));
  const frontWeight = 1.0 - THREE.MathUtils.smoothstep(distFromFront, 4.0, 14.0);
  uniforms.uFrontWeight.value = frontWeight;

  // Subtle hover parallax & expression head tilt
  const idleX = Math.sin(t * 0.55) * 0.06 * motionScale;
  const idleY = Math.cos(t * 0.41) * 0.04 * motionScale;
  const smooth = 1 - Math.exp(-dt * 6.5);
  pointerCurrent.x = THREE.MathUtils.lerp(pointerCurrent.x, pointerTarget.x + idleX, smooth);
  pointerCurrent.y = THREE.MathUtils.lerp(pointerCurrent.y, pointerTarget.y + pitchDrag + idleY, smooth);

  let goalTiltZ = 0, goalTiltX = 0;
  if (expression === 'happy') { goalTiltZ = 0.020; goalTiltX = -0.010; }
  else if (expression === 'thinking') { goalTiltZ = -0.024; goalTiltX = 0.014; }
  else if (expression === 'surprised') { goalTiltX = -0.018; }
  else if (expression === 'concerned') { goalTiltZ = -0.016; goalTiltX = 0.016; }

  tiltCurrent.x = THREE.MathUtils.lerp(tiltCurrent.x, goalTiltX * frontWeight, 1 - Math.exp(-dt * 4.5));
  tiltCurrent.z = THREE.MathUtils.lerp(tiltCurrent.z, goalTiltZ * frontWeight, 1 - Math.exp(-dt * 4.5));

  card.rotation.y = pointerCurrent.x * 0.045;
  card.rotation.x = -pointerCurrent.y * 0.045 + tiltCurrent.x;
  card.rotation.z = tiltCurrent.z + Math.sin(t * 0.8) * 0.003 * motionScale;

  uniforms.uParallax.value.set(pointerCurrent.x, pointerCurrent.y);
  bgMat.uniforms.uPointer.value.set(pointerCurrent.x, pointerCurrent.y);
  uniforms.uTime.value = t * motionScale;
  uniforms.uBreath.value = (Math.sin(t * 1.48) * 0.5 + 0.5) * motionScale;

  // Blinking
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
      if (blinkTimer >= 0.22) blinkTimer = -1;
      else {
        const u = blinkTimer / 0.22;
        blinkVal = u < 0.42 ? Math.sin((u / 0.42) * Math.PI * 0.5) : Math.cos(((u - 0.42) / 0.58) * Math.PI * 0.5);
      }
    }
  }
  uniforms.uBlink.value = blinkVal;

  // Speaking
  let targetOpen = 0;
  if (reviewExpression === 'speaking') {
    targetOpen = 0.9;
  } else if (speaking) {
    if (analyser && samples && visemes) {
      analyser.getFloatTimeDomainData(samples);
      targetOpen = THREE.MathUtils.clamp(visemes(samples).open * 1.15, 0, 1);
    } else {
      targetOpen = 0.35 + 0.45 * Math.abs(Math.sin(t * 11.5));
    }
  }
  speakSmooth = THREE.MathUtils.lerp(speakSmooth, targetOpen, 1 - Math.exp(-dt * 18));
  uniforms.uSpeak.value = speakSmooth;

  const wantHappy = expression === 'happy' || expression === 'reply' ? (expression === 'happy' ? 1.0 : 0.45) : 0.0;
  happySmooth = THREE.MathUtils.lerp(happySmooth, wantHappy, 1 - Math.exp(-dt * 5.0));
  uniforms.uHappy.value = happySmooth;

  // Smooth camera framing
  const camRate = 1 - Math.exp(-dt * 6.0);
  camCurrent.x = THREE.MathUtils.lerp(camCurrent.x, camTarget.x, camRate);
  camCurrent.y = THREE.MathUtils.lerp(camCurrent.y, camTarget.y, camRate);
  camCurrent.z = THREE.MathUtils.lerp(camCurrent.z, camTarget.z * zoomFactor, camRate);
  camera.position.set(camCurrent.x, camCurrent.y, camCurrent.z);
  camera.lookAt(camCurrent.x, camCurrent.y, 0);

  renderer.render(scene, camera);
}

// Load atlas 0 first for instant display, then stream atlases 1..3 in parallel
loadTex(ATLAS_URLS[0], true).then(first => {
  if (!first) {
    if (loadingEl) loadingEl.textContent = '360° 角色资源加载失败，请刷新页面。';
    return;
  }
  atlases[0] = first;
  uniforms.uAtlas.value = first;
  if (loadingEl) loadingEl.hidden = true;
  requestAnimationFrame(animate);

  ATLAS_URLS.slice(1).forEach((url, i) => {
    void loadTex(url, true).then(tex => {
      if (tex) atlases[i + 1] = tex;
    });
  });
});
