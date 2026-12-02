import * as THREE from 'three';
import {getCharacter} from './characters.js';
import './behavior-lab.css';

const char = getCharacter('silk');
const stageEl = document.querySelector('#stage');
const loadingEl = document.querySelector('#stage-loading');

// Telemetry elements
const tEmotion = document.querySelector('#t-emotion');
const tTilt = document.querySelector('#t-tilt');
const tYaw = document.querySelector('#t-yaw');
const tPitch = document.querySelector('#t-pitch');
const tBlush = document.querySelector('#t-blush');
const tGaze = document.querySelector('#t-gaze');

// Panel elements
const ollamaDot = document.querySelector('#ollama-dot');
const ollamaLabel = document.querySelector('#ollama-label');
const ollamaHint = document.querySelector('#ollama-hint');
const latencyBadge = document.querySelector('#latency-badge');
const modelSelect = document.querySelector('#model-select');
const mockToggle = document.querySelector('#mock-mode');
const rulesList = document.querySelector('#rules-list');
const ruleCount = document.querySelector('#rule-count');
const chatLog = document.querySelector('#chat-log');
const chatForm = document.querySelector('#chat-form');
const chatInput = document.querySelector('#chat-input');
const sendBtn = document.querySelector('#send-btn');
const micBtn = document.querySelector('#mic-btn');

// ---------- 1. Three.js Stage + Fast-Cue Shader Rig ----------
const renderer = new THREE.WebGLRenderer({antialias: true, powerPreference: 'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio * 1.5, 2.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor('#111114', 1);
stageEl.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
camera.position.set(char.portraitCam.x, char.portraitCam.y, char.portraitCam.z);

const loader = new THREE.TextureLoader();
const loadTex = (url, srgb = true) =>
  new Promise(resolve => {
    loader.load(
      url,
      tex => {
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        resolve(tex);
      },
      undefined,
      () => resolve(null),
    );
  });

const emptyTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
emptyTex.needsUpdate = true;

const uniforms = {
  uBase: {value: emptyTex},
  uMaps: {value: emptyTex},
  uBlinkMap: {value: emptyTex},
  uSpeakMap: {value: emptyTex},
  uHappyMap: {value: emptyTex},
  uFaceRect: {value: new THREE.Vector4(...char.faceRect)},
  uTime: {value: 0},
  uHeadYaw: {value: 0},
  uHeadPitch: {value: 0},
  uHeadTilt: {value: 0},
  uGaze: {value: new THREE.Vector2(0, 0)},
  uBlink: {value: 0},
  uSpeak: {value: 0},
  uMouthRound: {value: 0},
  uMouthSpread: {value: 0},
  uHappy: {value: 0},
  uBlush: {value: 0},
  uBounce: {value: 0},
};

const avatarMat = new THREE.ShaderMaterial({
  transparent: true,
  uniforms,
  vertexShader: /* glsl */ `
    uniform float uTime;
    uniform float uHeadTilt;
    uniform float uHeadPitch;
    uniform float uHeadYaw;
    uniform float uBounce;
    varying vec2 vUv;

    void main() {
      vUv = uv;
      vec3 pos = position;

      // Smooth organic tilt from chest through head so neck & hair never pinch
      float upperWeight = smoothstep(0.26, 0.84, uv.y);
      float headWeight = smoothstep(0.58, 0.82, uv.y);
      float torsoWeight = smoothstep(0.22, 0.72, uv.y);

      vec2 pivot = vec2(0.02, 0.14);
      vec2 rel = pos.xy - pivot;
      float rad = radians(-clamp(uHeadTilt, -16.0, 16.0) * 0.68) * upperWeight;
      float c = cos(rad);
      float s = sin(rad);
      pos.xy = pivot + vec2(rel.x * c - rel.y * s, rel.x * s + rel.y * c);

      // Subtle yaw / pitch perspective shift
      pos.x += (uHeadYaw / 35.0) * 0.024 * headWeight;
      pos.y += (uHeadPitch / 20.0) * 0.020 * headWeight;

      // Alive breathing + bounce
      float breath = sin(uTime * 1.9) * 0.004 * torsoWeight;
      float hop = abs(sin(uTime * 7.5)) * 0.022 * uBounce * torsoWeight;
      pos.y += breath + hop;

      gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D uBase;
    uniform sampler2D uMaps;
    uniform sampler2D uBlinkMap;
    uniform sampler2D uSpeakMap;
    uniform sampler2D uHappyMap;
    uniform vec4 uFaceRect;
    uniform float uHeadYaw;
    uniform float uHeadPitch;
    uniform vec2 uGaze;
    uniform float uBlink;
    uniform float uSpeak;
    uniform float uMouthRound;
    uniform float uMouthSpread;
    uniform float uHappy;
    uniform float uBlush;
    varying vec2 vUv;

    void main() {
      vec2 uv = vUv;
      vec4 maps = texture2D(uMaps, uv);
      float depth = maps.r;

      // 2.5D parallax shift from head yaw/pitch
      vec2 parallax = vec2(-uHeadYaw / 35.0, uHeadPitch / 20.0) * (depth - 0.5) * 0.022;
      vec2 sampleUv = clamp(uv + parallax, 0.001, 0.999);

      // Precise iris-only gaze shift + jaw-coupled lip-splitting mouth rig
      vec2 fUv = (sampleUv - uFaceRect.xy) / uFaceRect.zw;
      bool inFace = fUv.x > 0.005 && fUv.x < 0.995 && fUv.y > 0.005 && fUv.y < 0.995;
      vec2 baseUv = sampleUv;
      float insideMouth = 0.0;
      float mouthT = 0.0; // -1 at lower inner lip, +1 at upper inner lip
      float mouthXNorm = 0.0;

      if (inFace) {
        vec2 leftIris = vec2(0.428, 0.586);
        vec2 rightIris = vec2(0.620, 0.586);
        float lMask = exp(-dot((fUv - leftIris) / vec2(0.044, 0.036), (fUv - leftIris) / vec2(0.044, 0.036)));
        float rMask = exp(-dot((fUv - rightIris) / vec2(0.044, 0.036), (fUv - rightIris) / vec2(0.044, 0.036)));
        float eyeMask = clamp(lMask + rMask, 0.0, 1.0) * (1.0 - uBlink);
        baseUv -= uGaze * vec2(0.0032, 0.0018) * eyeMask;

        // Rigid-mandible jaw-bone mouth rig:
        // Upper skull (nose, cheeks, upper lip) stays 100% rigid and undeformed.
        // The lower jaw (lower lip + chin together as a single rigid block) translates downward cleanly.
        float open = clamp(uSpeak, 0.0, 1.0);
        if (open > 0.008) {
          vec2 mouthCenter = vec2(0.532, 0.440);
          float roundFactor = clamp(uMouthRound, 0.0, 1.0);
          float spreadFactor = clamp(uMouthSpread, 0.0, 1.0);

          // Anatomically restrained jaw drop (matches real human conversational speech without rubber stretching)
          float halfW = mix(0.047, 0.052, open) * (1.0 - roundFactor * 0.14 + spreadFactor * 0.07);
          float jawDrop = open * 0.0225 * (1.0 + roundFactor * 0.16 - spreadFactor * 0.22);

          vec2 md = fUv - mouthCenter;
          float nx = md.x / max(0.001, halfW);
          mouthXNorm = clamp(nx, -1.0, 1.0);

          // Upper lip stays anchored to the skull; lower lip curves downward with the mandible
          float arch = abs(nx) < 1.0 ? cos(nx * 1.5707963) : 0.0;
          float yTop = 0.0016 * open * pow(max(0.0, arch), 0.75);
          float yBot = -jawDrop * pow(max(0.0, arch), mix(0.55, 0.40, roundFactor));

          if (md.y >= yBot && md.y <= yTop && abs(nx) < 1.0) {
            float edgeTop = smoothstep(0.0, 0.0022, yTop - md.y);
            float edgeBot = smoothstep(0.0, 0.0022, md.y - yBot);
            float edgeCorner = smoothstep(1.0, 0.80, abs(nx));
            insideMouth = edgeTop * edgeBot * edgeCorner * smoothstep(0.01, 0.07, open);
            mouthT = clamp((md.y - 0.5 * (yTop + yBot)) / max(0.001, 0.5 * (yTop - yBot)), -1.0, 1.0);
          }

          // Rigid mandible translation block:
          // Strictly 0 displacement at the exact left/right lip corners (md.y = 0, |nx| >= 1) to prevent corner pinches/dots,
          // smoothly blending below the lip line into a uniform rigid mandible drop across the entire chin.
          if (md.y < 0.0) {
            float mandibleWidth = 1.0 - smoothstep(0.055, 0.115, abs(md.x));
            float chinRigidZone = smoothstep(0.305, 0.348, fUv.y);
            float belowCornerLine = smoothstep(-0.002, -0.015, md.y);
            float rigidShift = jawDrop * mandibleWidth * chinRigidZone * belowCornerLine;
            float lipShift = abs(yBot) * smoothstep(0.32, 0.37, fUv.y);
            float finalDrop = max(rigidShift, lipShift);
            baseUv.y += finalDrop * uFaceRect.w;
          }
        }
        baseUv = clamp(baseUv, 0.001, 0.999);
      }

      vec4 col = texture2D(uBase, baseUv);
      if (col.a < 0.02) discard;

      if (inFace) {
        if (uHappy > 0.005) {
          vec4 happy = texture2D(uHappyMap, fUv);
          float mouthArea = exp(-dot((fUv - vec2(0.532, 0.440)) / vec2(0.12, 0.075), (fUv - vec2(0.532, 0.440)) / vec2(0.12, 0.075)));
          float happyAlpha = happy.a * uHappy * (1.0 - mouthArea * smoothstep(0.03, 0.22, uSpeak));
          col.rgb = mix(col.rgb, happy.rgb, happyAlpha);
        }

        // Render linear-space calibrated warm rose oral cavity + clearly legible pink tongue + subtle occluded upper teeth
        if (insideMouth > 0.005) {
          float depthShade = smoothstep(-0.85, 0.85, mouthT);
          vec3 cavityCol = mix(vec3(0.115, 0.034, 0.044), vec3(0.048, 0.014, 0.020), depthShade);
          cavityCol *= mix(0.70, 1.0, smoothstep(1.0, 0.22, abs(mouthXNorm)));

          // Warm sculpted pink tongue clearly visible across both open A and rounded O/U shapes
          float tongueArch = smoothstep(0.32, -0.50, mouthT) * smoothstep(0.86, 0.12, abs(mouthXNorm));
          float tongueHighlight = smoothstep(-0.85, -0.05, mouthT) * smoothstep(0.58, 0.0, abs(mouthXNorm));
          vec3 tongueCol = mix(vec3(0.24, 0.078, 0.098), vec3(0.34, 0.125, 0.150), tongueHighlight);
          cavityCol = mix(cavityCol, tongueCol, tongueArch * 0.90);

          // Restrained, upper-lip-occluded warm ivory teeth
          float teethY = smoothstep(0.38, 0.68, mouthT) * (1.0 - smoothstep(0.92, 1.0, mouthT));
          float teethX = smoothstep(0.64, 0.14, abs(mouthXNorm));
          float upperLipAO = mix(0.38, 0.90, smoothstep(0.98, 0.46, mouthT));
          float toothCurve = mix(0.66, 1.0, smoothstep(0.64, 0.0, abs(mouthXNorm)));
          vec3 teethCol = vec3(0.175, 0.145, 0.138) * upperLipAO * toothCurve;
          cavityCol = mix(cavityCol, teethCol, teethY * teethX * smoothstep(0.24, 0.54, uSpeak) * 0.78);

          // Soft smooth blend into native lips (no harsh bright inner rim bar)
          float innerRim = smoothstep(0.0, 0.45, insideMouth);
          col.rgb = mix(col.rgb, cavityCol, innerRim);
        }

        if (uBlink > 0.005) {
          vec4 blink = texture2D(uBlinkMap, fUv);
          col.rgb = mix(col.rgb, blink.rgb, blink.a * uBlink);
        }

        // Procedural cheek blush overlay (confined tightly to warm skin on cheeks)
        if (uBlush > 0.01) {
          vec2 leftCheek = (fUv - vec2(0.39, 0.49)) * vec2(1.1, 1.85);
          vec2 rightCheek = (fUv - vec2(0.61, 0.49)) * vec2(1.1, 1.85);
          float bL = exp(-dot(leftCheek, leftCheek) * 145.0);
          float bR = exp(-dot(rightCheek, rightCheek) * 145.0);
          float skinMask = smoothstep(0.03, 0.11, col.r - col.b) * smoothstep(0.18, 0.36, col.r);
          float blushMask = clamp((bL + bR) * uBlush * 0.42 * skinMask, 0.0, 0.48);
          col.rgb = mix(col.rgb, vec3(0.96, 0.45, 0.52), blushMask);
        }
      }

      // Soft edge vignette so portrait blends seamlessly into dark studio backdrop
      float edgeX = smoothstep(0.0, 0.06, uv.x) * smoothstep(1.0, 0.94, uv.x);
      float edgeY = smoothstep(0.0, 0.04, uv.y) * smoothstep(1.0, 0.96, uv.y);
      col.a *= edgeX * edgeY;

      gl_FragColor = col;
      #include <colorspace_fragment>
    }
  `,
});

const planeH = 2.0;
const planeW = planeH * char.aspect;
const avatarMesh = new THREE.Mesh(new THREE.PlaneGeometry(planeW, planeH, 48, 96), avatarMat);
scene.add(avatarMesh);

// ---------- 2. Fast-Cue Behavior Rig State ----------
const targetRig = {
  emotion: 'neutral',
  headYaw: 0,
  headPitch: 0,
  headTilt: 0,
  gazeX: 0,
  gazeY: 0,
  blush: 0,
  bodyLean: 0,
  bounce: 0,
  happy: 0,
};

const currentRig = {...targetRig};
let cueResetTimer = null;
let gazeReturnTimer = null;
let pointerX = 0;
let pointerY = 0;
let speaking = false;
let speechTimeline = [];
let speechStartMs = 0;
let blinkTimer = -1;
let nextBlink = 2.5;

function buildSpeechTimeline(text, rate = 1.0) {
  const chars = Array.from(String(text || ''));
  const speed = Math.max(0.7, Math.min(1.4, Number(rate) || 1.0));
  const timeline = [];
  let cursor = 0;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (/[\s]/.test(ch)) {
      cursor += 55 / speed;
      continue;
    }
    if (/[，,、；;：:]/.test(ch)) {
      timeline.push({start: cursor, end: cursor + 210 / speed, peak: 0, floor: 0, round: 0, spread: 0});
      cursor += 210 / speed;
      continue;
    }
    if (/[。！？!?…～~]/.test(ch)) {
      timeline.push({start: cursor, end: cursor + 300 / speed, peak: 0, floor: 0, round: 0, spread: 0});
      cursor += 300 / speed;
      continue;
    }
    // Co-articulated syllable with clear rounded (O/U) vs spread (E/I) vs open (A) peaks
    const dur = (180 + ((i * 29) % 45)) / speed;
    const isRound = /[哦噢喔呜好不我做多说走过都柔咯么梦步去对听]/.test(ch);
    const isSpread = /[一你衣意希嘻呀开爱来在太嘿诶天呢的起气是]/.test(ch);
    const isWide = /[啊哈大吧啦怕那家话散真]/.test(ch);
    const peak = isWide ? 0.90 : isRound ? 0.72 : isSpread ? 0.58 : 0.62 + (((i * 23) % 24) / 100);
    const nextIsPunct = i + 1 >= chars.length || /[，,、；;：:。！？!?…～~]/.test(chars[i + 1]);
    timeline.push({
      start: cursor,
      end: cursor + dur,
      peak,
      floor: nextIsPunct ? 0.04 : 0.24,
      round: isRound ? 0.95 : 0.05,
      spread: isSpread ? 0.90 : isWide ? 0.20 : 0.10,
    });
    cursor += dur;
  }
  return timeline;
}

function sampleSpeechPose(nowMs) {
  if (!speaking || !speechTimeline.length) return {open: 0, round: 0, spread: 0};
  const elapsed = nowMs - speechStartMs;
  const last = speechTimeline[speechTimeline.length - 1];
  if (elapsed < 0 || elapsed > last.end + 100) return {open: 0, round: 0, spread: 0};

  for (const seg of speechTimeline) {
    if (elapsed >= seg.start && elapsed <= seg.end) {
      if (seg.peak <= 0.01) return {open: 0, round: 0, spread: 0};
      const u = (elapsed - seg.start) / Math.max(1, seg.end - seg.start);
      // Smooth raised cosine co-articulation curve (stays fluid between syllables)
      const wave = 0.5 - 0.5 * Math.cos(u * Math.PI * 2.0);
      const open = seg.floor + (seg.peak - seg.floor) * wave;
      return {open, round: seg.round, spread: seg.spread};
    }
  }
  return {open: 0, round: 0, spread: 0};
}

function applyFastCues(emotion, cues) {
  clearTimeout(cueResetTimer);
  clearTimeout(gazeReturnTimer);

  targetRig.emotion = emotion || 'neutral';
  targetRig.headYaw = cues.head_yaw ?? 0;
  targetRig.headPitch = cues.head_pitch ?? 0;
  targetRig.headTilt = cues.head_tilt ?? 0;
  targetRig.gazeX = cues.gaze_x ?? 0;
  targetRig.gazeY = cues.gaze_y ?? 0;
  targetRig.blush = cues.blush ?? 0;
  targetRig.bodyLean = cues.body_lean ?? 0;
  targetRig.bounce = cues.bounce ?? 0;
  targetRig.happy = emotion === 'happy' ? 0.9 : emotion === 'tender' || emotion === 'shy' ? 0.45 : 0;

  if (cues.gaze_return_ms > 0) {
    gazeReturnTimer = setTimeout(() => {
      targetRig.gazeX = 0;
      targetRig.gazeY = 0;
      targetRig.headYaw *= 0.35;
    }, cues.gaze_return_ms);
  }

  cueResetTimer = setTimeout(() => {
    targetRig.headYaw = 0;
    targetRig.headPitch = 0;
    targetRig.headTilt = 0;
    targetRig.gazeX = 0;
    targetRig.gazeY = 0;
    targetRig.bodyLean = 0;
    targetRig.bounce = 0;
    targetRig.blush *= 0.25;
    targetRig.happy *= 0.3;
    targetRig.emotion = 'neutral';
  }, Math.max(1500, cues.duration_ms || 2400));
}

stageEl.addEventListener('pointermove', e => {
  const rect = stageEl.getBoundingClientRect();
  pointerX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointerY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
});

function resize() {
  const w = stageEl.clientWidth || 640;
  const h = stageEl.clientHeight || 480;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}
window.addEventListener('resize', resize);
resize();

let lastTs = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTs) / 1000);
  lastTs = now;
  const t = now / 1000;
  uniforms.uTime.value = t;

  const rate = 1 - Math.exp(-dt * 6.5);
  currentRig.headYaw = THREE.MathUtils.lerp(currentRig.headYaw, targetRig.headYaw + pointerX * 4.5, rate);
  currentRig.headPitch = THREE.MathUtils.lerp(currentRig.headPitch, targetRig.headPitch + pointerY * 3.0, rate);
  currentRig.headTilt = THREE.MathUtils.lerp(currentRig.headTilt, targetRig.headTilt, rate);
  currentRig.gazeX = THREE.MathUtils.lerp(currentRig.gazeX, targetRig.gazeX + pointerX * 0.15, rate);
  currentRig.gazeY = THREE.MathUtils.lerp(currentRig.gazeY, targetRig.gazeY + pointerY * 0.12, rate);
  currentRig.blush = THREE.MathUtils.lerp(currentRig.blush, targetRig.blush, 1 - Math.exp(-dt * 3.5));
  currentRig.bodyLean = THREE.MathUtils.lerp(currentRig.bodyLean, targetRig.bodyLean, rate);
  currentRig.bounce = THREE.MathUtils.lerp(currentRig.bounce, targetRig.bounce, rate);
  currentRig.happy = THREE.MathUtils.lerp(currentRig.happy, targetRig.happy, 1 - Math.exp(-dt * 5.0));

  // Blink cycle
  let blinkVal = 0;
  if (blinkTimer < 0) {
    nextBlink -= dt;
    if (nextBlink <= 0) {
      blinkTimer = 0;
      nextBlink = 2.6 + Math.random() * 3.2;
    }
  } else {
    blinkTimer += dt;
    const dur = 0.22;
    if (blinkTimer >= dur) blinkTimer = -1;
    else {
      const u = blinkTimer / dur;
      blinkVal = u < 0.45 ? Math.sin((u / 0.45) * Math.PI * 0.5) : Math.cos(((u - 0.45) / 0.55) * Math.PI * 0.5);
    }
  }

  // Syllable-synced co-articulated lip-sync
  const pose = sampleSpeechPose(now);
  const lipRate = 1 - Math.exp(-dt * 16);
  uniforms.uSpeak.value = THREE.MathUtils.lerp(uniforms.uSpeak.value, pose.open, lipRate);
  uniforms.uMouthRound.value = THREE.MathUtils.lerp(uniforms.uMouthRound.value, pose.round, 1 - Math.exp(-dt * 12));
  uniforms.uMouthSpread.value = THREE.MathUtils.lerp(uniforms.uMouthSpread.value, pose.spread, 1 - Math.exp(-dt * 12));

  uniforms.uHeadYaw.value = currentRig.headYaw;
  uniforms.uHeadPitch.value = currentRig.headPitch;
  uniforms.uHeadTilt.value = currentRig.headTilt;
  uniforms.uGaze.value.set(currentRig.gazeX, currentRig.gazeY);
  uniforms.uBlink.value = blinkVal;
  uniforms.uHappy.value = currentRig.happy;
  uniforms.uBlush.value = currentRig.blush;
  uniforms.uBounce.value = currentRig.bounce;

  // Body lean via subtle camera zoom
  const targetZ = char.portraitCam.z - currentRig.bodyLean * 0.16;
  camera.position.z = THREE.MathUtils.lerp(camera.position.z, targetZ, rate);
  camera.lookAt(char.portraitCam.x, char.portraitCam.y, 0);

  // Update telemetry UI
  tEmotion.textContent = targetRig.emotion;
  tTilt.textContent = `${Math.round(currentRig.headTilt)}°`;
  tYaw.textContent = `${Math.round(currentRig.headYaw)}°`;
  tPitch.textContent = `${Math.round(currentRig.headPitch)}°`;
  tBlush.textContent = `${Math.round(currentRig.blush * 100)}%`;
  tGaze.textContent = Math.abs(currentRig.gazeX) > 0.35 ? (currentRig.gazeX < 0 ? '向左撇开' : '向右撇开') : '直视用户';

  renderer.render(scene, camera);
}

// Load character textures
Promise.all([
  loadTex(`${char.assetDir}/base.png`, true),
  loadTex(`${char.assetDir}/maps.png`, false),
  loadTex(`${char.assetDir}/blink.png`, true),
  loadTex(`${char.assetDir}/speak.png`, true),
  loadTex(`${char.assetDir}/happy.png`, true),
]).then(([base, maps, blink, speak, happy]) => {
  if (base) uniforms.uBase.value = base;
  if (maps) uniforms.uMaps.value = maps;
  if (blink) uniforms.uBlinkMap.value = blink;
  if (speak) uniforms.uSpeakMap.value = speak;
  if (happy) uniforms.uHappyMap.value = happy;
  loadingEl.hidden = true;
  requestAnimationFrame(animate);
});

let speechFallbackTimer = null;
let speechEndTimer = null;

// ---------- 3. Local Voice Output (Web Speech API + Barge-in) ----------
function stopSpeech() {
  speaking = false;
  speechTimeline = [];
  clearTimeout(speechFallbackTimer);
  clearTimeout(speechEndTimer);
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

function speakText(text, voiceCfg = {}) {
  stopSpeech();
  if (!text) return;
  const rate = voiceCfg.rate || 1.0;
  speechTimeline = buildSpeechTimeline(text, rate);
  const totalMs = speechTimeline.length ? speechTimeline[speechTimeline.length - 1].end + 180 : 1400;

  const beginLipSync = () => {
    clearTimeout(speechFallbackTimer);
    clearTimeout(speechEndTimer);
    speaking = true;
    speechStartMs = performance.now();
    speechEndTimer = setTimeout(() => {
      speaking = false;
    }, totalMs + 350);
  };

  if (!('speechSynthesis' in window)) {
    beginLipSync();
    return;
  }

  let speechActuallyStartedAt = 0;

  // Fallback: if browser speechSynthesis never fires onstart (e.g. muted/headless), still drive lip-sync
  speechFallbackTimer = setTimeout(() => {
    if (!speaking) beginLipSync();
  }, 160);

  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = 'zh-CN';
  utter.rate = rate;
  utter.pitch = voiceCfg.pitch || 1.08;
  const voices = window.speechSynthesis.getVoices();
  const zhVoice = voices.find(v => /zh|cmn/i.test(v.lang) && /Tingting|Meijia|Xiaoxiao|Female|女/i.test(v.name))
    || voices.find(v => /zh|cmn/i.test(v.lang));
  if (zhVoice) utter.voice = zhVoice;
  utter.onstart = () => {
    speechActuallyStartedAt = performance.now();
    beginLipSync();
  };
  utter.onend = () => {
    // Ignore instant silent onend (when no audio voice is available); let timeline finish naturally
    const spokenMs = speechActuallyStartedAt ? performance.now() - speechActuallyStartedAt : 0;
    if (spokenMs >= Math.min(450, totalMs * 0.35)) {
      clearTimeout(speechFallbackTimer);
      clearTimeout(speechEndTimer);
      speaking = false;
    } else if (!speaking) {
      beginLipSync();
    }
  };
  utter.onerror = () => {
    if (!speaking) beginLipSync();
  };
  window.speechSynthesis.speak(utter);
}

// ---------- 4. Behavior Memory UI & Chat Loop ----------
let history = [];
let triggeredSet = new Set();

function renderRules(rules) {
  ruleCount.textContent = `${rules.length} 条`;
  rulesList.innerHTML = '';
  if (!rules.length) {
    rulesList.innerHTML = '<li class="rule-item"><span class="rule-behavior">还没有定制习惯，试着在对话里教她吧！</span></li>';
    return;
  }
  for (const r of rules) {
    const li = document.createElement('li');
    li.className = `rule-item${triggeredSet.has(r.id) ? ' triggered' : ''}`;
    li.innerHTML = `
      <div>
        <div class="rule-trigger">${escapeHtml(r.trigger)}</div>
        <div class="rule-behavior">${escapeHtml(r.behavior)}</div>
      </div>
      <button class="rule-del" type="button" title="删除这条行为习惯">×</button>
    `;
    li.querySelector('.rule-del').addEventListener('click', async () => {
      const res = await fetch(`/api/behavior/rules/${encodeURIComponent(r.id)}`, {method: 'DELETE'});
      const data = await res.json();
      if (data.rules) renderRules(data.rules);
    });
    rulesList.appendChild(li);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
}

function appendMsg(role, text, metaItems = []) {
  const div = document.createElement('div');
  div.className = `msg ${role}`;
  div.textContent = text;
  if (metaItems.length) {
    const m = document.createElement('div');
    m.className = 'msg-meta';
    for (const item of metaItems) {
      const span = document.createElement('span');
      span.className = 'meta-chip';
      span.textContent = item;
      m.appendChild(span);
    }
    div.appendChild(m);
  }
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function shortModelName(name) {
  const s = String(name || '');
  const last = s.split('/').pop() || s;
  return last.replace(/-abliterated-GGUF/i, '');
}

async function refreshStatus() {
  try {
    const res = await fetch('/api/behavior/status');
    const data = await res.json();
    if (data.online) {
      ollamaDot.className = 'dot online';
      ollamaLabel.textContent = data.models.length
        ? `Ollama 已就绪（${data.models.length} 个模型）`
        : 'Ollama 已启动（待下载模型）';
      ollamaHint.textContent = data.models.length
        ? `后端: ${data.ollamaUrl}`
        : '请运行: ollama pull qwen2.5:3b';
      if (data.models.length) {
        modelSelect.innerHTML = data.models
          .map(m => `<option value="${escapeHtml(m)}"${m === data.recommendedModel ? ' selected' : ''}>${escapeHtml(shortModelName(m))}</option>`)
          .join('');
        mockToggle.checked = false;
      } else {
        mockToggle.checked = true;
      }
    } else {
      ollamaDot.className = 'dot offline';
      ollamaLabel.textContent = 'Ollama 未启动（已自动启用模拟模式）';
      ollamaHint.textContent = '终端运行 ollama serve && ollama pull qwen2.5:3b 后刷新';
      mockToggle.checked = true;
    }
  } catch {
    ollamaLabel.textContent = '状态检测失败';
  }
}

async function loadRules() {
  const res = await fetch('/api/behavior/rules');
  const data = await res.json();
  if (data.rules) renderRules(data.rules);
}

async function sendMessage(text) {
  const clean = text.trim();
  if (!clean) return;
  stopSpeech(); // Barge-in: interrupt ongoing speech immediately
  appendMsg('user', clean);
  chatInput.value = '';
  sendBtn.disabled = true;

  // Immediate "listening / thinking" fast cue while waiting for LLM
  applyFastCues('thinking', {
    head_tilt: -5,
    head_pitch: 4,
    gaze_x: 0.2,
    gaze_y: 0.15,
    body_lean: 0.08,
    duration_ms: 15000,
  });
  const pendingEl = document.createElement('div');
  pendingEl.className = 'msg system';
  pendingEl.textContent = `${char.name} 正在思考并实时生成行为…`;
  chatLog.appendChild(pendingEl);
  chatLog.scrollTop = chatLog.scrollHeight;

  try {
    const res = await fetch('/api/behavior/chat', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        message: clean,
        history,
        characterName: char.name,
        model: modelSelect.value,
        useMock: mockToggle.checked,
      }),
    });
    pendingEl.remove();
    const data = await res.json();
    if (!res.ok) {
      appendMsg('system', data.error || '请求失败');
      return;
    }

    history.push({role: 'user', content: clean}, {role: 'assistant', content: data.reply});
    if (history.length > 12) history = history.slice(-12);

    triggeredSet = new Set(data.triggered_rule_ids || []);
    if (data.rules) renderRules(data.rules);

    if (data.rule_ops?.length) {
      appendMsg('system', `已更新行为记忆：${data.rule_ops.map(o => `${o.op === 'delete' ? '删除' : '记住'}「${o.trigger || o.id}」`).join('、')}`);
    }

    const engineShort = data.engine?.startsWith('ollama:')
      ? shortModelName(data.engine.slice('ollama:'.length))
      : data.engine;
    const metaParts = [`情绪:${data.emotion}`, `${engineShort}`, `${data.latency_ms}ms`];
    if (triggeredSet.size) metaParts.push(`命中:${[...triggeredSet].join(',')}`);
    appendMsg('assistant', data.reply, metaParts);

    latencyBadge.hidden = false;
    latencyBadge.textContent = `${data.latency_ms}ms`;

    applyFastCues(data.emotion, data.fast_cues || {});
    speakText(data.reply, data.voice);
  } catch (err) {
    pendingEl.remove();
    appendMsg('system', `网络异常：${err.message}`);
  } finally {
    sendBtn.disabled = false;
    chatInput.focus();
  }
}

chatForm.addEventListener('submit', e => {
  e.preventDefault();
  sendMessage(chatInput.value);
});

document.querySelectorAll('.quick-prompts button').forEach(btn => {
  btn.addEventListener('click', () => sendMessage(btn.dataset.prompt));
});

// Speech Recognition (Chinese microphone input)
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRec) {
  const rec = new SpeechRec();
  rec.lang = 'zh-CN';
  rec.interimResults = false;
  let recording = false;

  micBtn.addEventListener('click', () => {
    stopSpeech();
    if (recording) {
      rec.stop();
    } else {
      recording = true;
      micBtn.classList.add('recording');
      rec.start();
    }
  });
  rec.onresult = e => {
    const transcript = e.results?.[0]?.[0]?.transcript;
    if (transcript) sendMessage(transcript);
  };
  rec.onend = () => {
    recording = false;
    micBtn.classList.remove('recording');
  };
  rec.onerror = () => {
    recording = false;
    micBtn.classList.remove('recording');
  };
} else {
  micBtn.disabled = true;
  micBtn.title = '当前浏览器不支持原生语音识别';
}

refreshStatus();
loadRules();
