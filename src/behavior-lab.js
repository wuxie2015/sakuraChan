import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {VRMLoaderPlugin, VRMUtils} from '@pixiv/three-vrm';
import {getCharacter} from './characters.js';
import {createHumanoidRigController, createVrmAdapter} from './humanoid-rig.js';
import {emptyTex, loadTex} from './stage-utils.js';
import './behavior-lab.css';

const {lerp} = THREE.MathUtils;
const $ = s => document.querySelector(s), $$ = s => document.querySelectorAll(s);
const char = getCharacter('silk');
const stageEl = $('#stage'), loadingEl = $('#stage-loading'), dropOverlay = $('#drop-overlay');
const modeBadge = $('#mode-badge'), restoreBtn = $('#restore-btn'), camToggleBtn = $('#cam-toggle'), gestureBar = $('#gesture-bar');
const ollamaDot = $('#ollama-dot'), ollamaLabel = $('#ollama-label'), ollamaHint = $('#ollama-hint'), latencyBadge = $('#latency-badge');
const modelSelect = $('#model-select'), mockToggle = $('#mock-mode'), rulesList = $('#rules-list'), ruleCount = $('#rule-count');
const chatLog = $('#chat-log'), chatInput = $('#chat-input'), sendBtn = $('#send-btn'), micBtn = $('#mic-btn');
const telEls = {emotion: $('#t-emotion'), gesture: $('#t-gesture'), tilt: $('#t-tilt'), yaw: $('#t-yaw'), blush: $('#t-blush'), gaze: $('#t-gaze')};

const renderer = new THREE.WebGLRenderer({antialias: true, powerPreference: 'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio * 1.5, 2.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor('#111114', 1);
stageEl.appendChild(renderer.domElement);

// --- Scene A: 2.5D Sakiko ---
const scene25d = new THREE.Scene();
const camera25d = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
camera25d.position.set(char.portraitCam.x, char.portraitCam.y, char.portraitCam.z);

const uniforms = {
  uBase: {value: emptyTex}, uMaps: {value: emptyTex}, uBlinkMap: {value: emptyTex}, uHappyMap: {value: emptyTex},
  uFaceRect: {value: new THREE.Vector4(...char.faceRect)}, uTime: {value: 0},
  uHeadYaw: {value: 0}, uHeadPitch: {value: 0}, uHeadTilt: {value: 0}, uGaze: {value: new THREE.Vector2()},
  uBlink: {value: 0}, uSpeak: {value: 0}, uMouthRound: {value: 0}, uMouthSpread: {value: 0}, uHappy: {value: 0}, uBlush: {value: 0}, uBounce: {value: 0},
};
const avatarMat = new THREE.ShaderMaterial({
  transparent: true, uniforms,
  vertexShader: `
    uniform float uTime, uHeadTilt, uHeadPitch, uHeadYaw, uBounce; varying vec2 vUv;
    void main() {
      vUv = uv; vec3 p = position;
      vec2 pv = vec2(0.02, 0.14), rel = p.xy - pv;
      float rad = radians(-clamp(uHeadTilt, -16.0, 16.0) * 0.68) * smoothstep(0.26, 0.84, uv.y), c = cos(rad), s = sin(rad);
      p.xy = pv + vec2(rel.x * c - rel.y * s, rel.x * s + rel.y * c);
      float hw = smoothstep(0.58, 0.82, uv.y), tw = smoothstep(0.22, 0.72, uv.y);
      p.x += (uHeadYaw / 35.0) * 0.024 * hw;
      p.y += (uHeadPitch / 20.0) * 0.020 * hw + (sin(uTime * 1.9) * 0.004 + abs(sin(uTime * 7.5)) * 0.022 * uBounce) * tw;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D uBase, uMaps, uBlinkMap, uHappyMap;
    uniform vec4 uFaceRect; uniform vec2 uGaze;
    uniform float uHeadYaw, uHeadPitch, uBlink, uSpeak, uMouthRound, uMouthSpread, uHappy, uBlush;
    varying vec2 vUv;
    void main() {
      vec2 sUv = clamp(vUv + vec2(-uHeadYaw / 35.0, uHeadPitch / 20.0) * (texture2D(uMaps, vUv).r - 0.5) * 0.022, 0.001, 0.999);
      vec2 fUv = (sUv - uFaceRect.xy) / uFaceRect.zw, bUv = sUv;
      bool inFace = fUv.x > 0.005 && fUv.x < 0.995 && fUv.y > 0.005 && fUv.y < 0.995;
      float insideMouth = 0.0, mouthT = 0.0, mouthX = 0.0;
      if (inFace) {
        vec2 eL = (fUv - vec2(0.428, 0.586)) / vec2(0.044, 0.036), eR = (fUv - vec2(0.620, 0.586)) / vec2(0.044, 0.036);
        bUv -= uGaze * vec2(0.0032, 0.0018) * clamp(exp(-dot(eL, eL)) + exp(-dot(eR, eR)), 0.0, 1.0) * (1.0 - uBlink);
        float open = clamp(uSpeak, 0.0, 1.0);
        if (open > 0.008) {
          float rf = clamp(uMouthRound, 0.0, 1.0), sf = clamp(uMouthSpread, 0.0, 1.0);
          float hw = mix(0.047, 0.052, open) * (1.0 - rf * 0.14 + sf * 0.07), jd = open * 0.0225 * (1.0 + rf * 0.16 - sf * 0.22);
          vec2 md = fUv - vec2(0.532, 0.440); float nx = md.x / max(0.001, hw); mouthX = clamp(nx, -1.0, 1.0);
          float arch = abs(nx) < 1.0 ? cos(nx * 1.5707963) : 0.0;
          float yT = 0.0016 * open * pow(max(0.0, arch), 0.75), yB = -jd * pow(max(0.0, arch), mix(0.55, 0.40, rf));
          if (md.y >= yB && md.y <= yT && abs(nx) < 1.0) {
            insideMouth = smoothstep(0.0, 0.0022, yT - md.y) * smoothstep(0.0, 0.0022, md.y - yB) * smoothstep(1.0, 0.80, abs(nx)) * smoothstep(0.01, 0.07, open);
            mouthT = clamp((md.y - 0.5 * (yT + yB)) / max(0.001, 0.5 * (yT - yB)), -1.0, 1.0);
          }
          if (md.y < 0.0) {
            float rs = jd * (1.0 - smoothstep(0.055, 0.115, abs(md.x))) * smoothstep(0.305, 0.348, fUv.y) * smoothstep(-0.002, -0.015, md.y);
            bUv.y += max(rs, abs(yB) * smoothstep(0.32, 0.37, fUv.y)) * uFaceRect.w;
          }
        }
        bUv = clamp(bUv, 0.001, 0.999);
      }
      vec4 col = texture2D(uBase, bUv);
      if (col.a < 0.02) discard;
      if (inFace) {
        if (uHappy > 0.005) {
          vec4 h = texture2D(uHappyMap, fUv); vec2 ma = (fUv - vec2(0.532, 0.440)) / vec2(0.12, 0.075);
          col.rgb = mix(col.rgb, h.rgb, h.a * uHappy * (1.0 - exp(-dot(ma, ma)) * smoothstep(0.03, 0.22, uSpeak)));
        }
        if (insideMouth > 0.005) {
          vec3 cav = mix(vec3(0.115,0.034,0.044), vec3(0.048,0.014,0.020), smoothstep(-0.85, 0.85, mouthT)) * mix(0.70, 1.0, smoothstep(1.0, 0.22, abs(mouthX)));
          vec3 tng = mix(vec3(0.24,0.078,0.098), vec3(0.34,0.125,0.150), smoothstep(-0.85, -0.05, mouthT) * smoothstep(0.58, 0.0, abs(mouthX)));
          cav = mix(cav, tng, smoothstep(0.32, -0.50, mouthT) * smoothstep(0.86, 0.12, abs(mouthX)) * 0.90);
          float ty = smoothstep(0.38, 0.68, mouthT) * (1.0 - smoothstep(0.92, 1.0, mouthT));
          vec3 tth = vec3(0.175,0.145,0.138) * mix(0.38, 0.90, smoothstep(0.98, 0.46, mouthT)) * mix(0.66, 1.0, smoothstep(0.64, 0.0, abs(mouthX)));
          cav = mix(cav, tth, ty * smoothstep(0.64, 0.14, abs(mouthX)) * smoothstep(0.24, 0.54, uSpeak) * 0.78);
          col.rgb = mix(col.rgb, cav, smoothstep(0.0, 0.45, insideMouth));
        }
        if (uBlink > 0.005) { vec4 bl = texture2D(uBlinkMap, fUv); col.rgb = mix(col.rgb, bl.rgb, bl.a * uBlink); }
        if (uBlush > 0.01) {
          vec2 cL = (fUv - vec2(0.39, 0.49)) * vec2(1.1, 1.85), cR = (fUv - vec2(0.61, 0.49)) * vec2(1.1, 1.85);
          float skin = smoothstep(0.03, 0.11, col.r - col.b) * smoothstep(0.18, 0.36, col.r);
          col.rgb = mix(col.rgb, vec3(0.96,0.45,0.52), clamp((exp(-dot(cL,cL)*145.0) + exp(-dot(cR,cR)*145.0)) * uBlush * 0.42 * skin, 0.0, 0.48));
        }
      }
      col.a *= smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x) * smoothstep(0.0, 0.04, vUv.y) * smoothstep(1.0, 0.96, vUv.y);
      gl_FragColor = col;
      #include <colorspace_fragment>
    }`,
});
scene25d.add(new THREE.Mesh(new THREE.PlaneGeometry(2.0 * char.aspect, 2.0, 48, 96), avatarMat));

// --- Scene B: VRM 3D Stage ---
const scene3d = new THREE.Scene(); scene3d.fog = new THREE.Fog('#17171c', 5.5, 13);
const camera3d = new THREE.PerspectiveCamera(30, 1, 0.1, 40);
const controls = new OrbitControls(camera3d, renderer.domElement);
Object.assign(controls, {enableDamping: true, dampingFactor: 0.08, minDistance: 0.75, maxDistance: 5.0, maxPolarAngle: Math.PI * 0.56, enabled: false});
scene3d.add(new THREE.HemisphereLight(0xeee8ff, 0x2a2736, 1.15));
const addDir = (c, i, x, y, z) => { const l = new THREE.DirectionalLight(c, i); l.position.set(x, y, z); scene3d.add(l); };
addDir(0xfff4eb, 1.35, 1.6, 2.8, 2.4); addDir(0xa9c4ff, 0.85, -2.2, 2.2, -1.8);
const floor = new THREE.Mesh(new THREE.CircleGeometry(2.2, 64), new THREE.MeshStandardMaterial({color: 0x1e1e26, roughness: 0.9, metalness: 0.05}));
floor.rotation.x = -Math.PI / 2; scene3d.add(floor);
const vrmGroup = new THREE.Group(); scene3d.add(vrmGroup);
const rig = createHumanoidRigController();

let stageMode = '25d', camMode3d = 'upper';
function setStageMode(mode) {
  stageMode = mode; const v = mode === 'vrm';
  controls.enabled = v; restoreBtn.hidden = camToggleBtn.hidden = gestureBar.hidden = !v;
  modeBadge.textContent = v ? 'VRM 3D 骨骼' : '高颜值原建模';
  renderer.setClearColor(v ? '#17171c' : '#111114', 1);
  renderer.toneMapping = v ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
}
function applyCam3d(mode) {
  camMode3d = mode; const full = mode === 'full';
  camera3d.position.set(0, full ? 1.05 : 1.32, full ? 3.35 : 2.28);
  controls.target.set(0, full ? 0.92 : 1.22, 0);
  camToggleBtn.textContent = full ? '切换半身' : '切换全身';
  controls.update();
}
camToggleBtn.onclick = () => applyCam3d(camMode3d === 'upper' ? 'full' : 'upper');
restoreBtn.onclick = () => setStageMode('25d');
renderer.domElement.ondblclick = () => { if (stageMode === 'vrm') applyCam3d(camMode3d); };

async function loadVrm(file) {
  if (!file) return;
  loadingEl.hidden = false; loadingEl.textContent = `正在载入 VRM 角色「${file.name}」…`;
  const url = URL.createObjectURL(file);
  try {
    const loader = new GLTFLoader(); loader.register(p => new VRMLoaderPlugin(p));
    const gltf = await loader.loadAsync(url), vrm = gltf.userData.vrm;
    if (!vrm) throw new Error('文件不是有效的 VRM 3D 模型');
    VRMUtils.removeUnnecessaryVertices(gltf.scene); VRMUtils.removeUnnecessaryJoints(gltf.scene); VRMUtils.rotateVRM0(vrm);
    vrmGroup.clear(); vrm.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(vrm.scene), size = new THREE.Vector3(), center = new THREE.Vector3();
    box.getSize(size); box.getCenter(center);
    if (size.y > 0.001) { const s = 1.62 / size.y; vrm.scene.scale.setScalar(s); vrm.scene.position.set(-center.x * s, -box.min.y * s, -center.z * s); }
    vrmGroup.add(vrm.scene); rig.setAdapter(createVrmAdapter(vrm));
    setStageMode('vrm'); applyCam3d('upper');
    appendMsg('system', `已切换为 VRM 3D 骨骼角色「${file.name}」，全身主动关节与手部动作已启用！`);
  } catch (err) { appendMsg('system', `VRM 加载失败：${err?.message || err}`); }
  finally { loadingEl.hidden = true; URL.revokeObjectURL(url); }
}

$('#vrm-file').onchange = e => { loadVrm(e.target.files?.[0]); e.target.value = ''; };
stageEl.ondragover = e => { e.preventDefault(); dropOverlay.hidden = false; };
stageEl.ondragleave = e => { if (!stageEl.contains(e.relatedTarget)) dropOverlay.hidden = true; };
stageEl.ondrop = e => {
  e.preventDefault(); dropOverlay.hidden = true;
  const f = e.dataTransfer?.files?.[0];
  if (f?.name.toLowerCase().endsWith('.vrm')) loadVrm(f);
  else if (f) appendMsg('system', '请拖入 .vrm 格式的标准 3D 角色模型文件。');
};

// --- Fast-Cue & Co-Articulated Speech Timeline ---
let cueResetTimer, gazeReturnTimer, speechEndTimer, speaking = false, speechTimeline = [], speechStartMs = 0;

function buildSpeechTimeline(text, rate = 1) {
  const chars = [...String(text || '')], sp = Math.max(0.7, Math.min(1.4, Number(rate) || 1)), out = [];
  let cur = 0;
  chars.forEach((ch, i) => {
    if (/\s/.test(ch)) { cur += 55 / sp; return; }
    if (/[，,、；;：:。！？!?…～~]/.test(ch)) {
      const d = (/[。！？!?…～~]/.test(ch) ? 300 : 210) / sp;
      out.push({start: cur, end: cur + d, peak: 0, floor: 0, round: 0, spread: 0, vowel: null}); cur += d; return;
    }
    const dur = (175 + ((i * 29) % 45)) / sp;
    const isRound = /[哦噢喔呜好不我做多说走过都柔咯么梦步去对听]/.test(ch), isSpread = /[一你衣意希嘻呀开爱来在太嘿诶天呢的起气是]/.test(ch), isWide = /[啊哈大吧啦怕那家话散真]/.test(ch);
    out.push({
      start: cur, end: cur + dur, floor: i + 1 >= chars.length || /[，,、；;：:。！？!?…～~]/.test(chars[i + 1]) ? 0.04 : 0.22,
      peak: isWide ? 0.9 : isRound ? 0.72 : isSpread ? 0.58 : 0.62 + ((i * 23) % 24) / 100,
      round: isRound ? 0.92 : 0.05, spread: isSpread ? 0.88 : isWide ? 0.2 : 0.1,
      vowel: isWide ? 'aa' : isRound ? (/[呜不步去]/.test(ch) ? 'uu' : 'oh') : isSpread ? 'ih' : 'ee',
    });
    cur += dur;
  });
  return out;
}

function sampleSpeechPose(nowMs) {
  const z = {aa: 0, ih: 0, uu: 0, ee: 0, oh: 0}, empty = {open: 0, round: 0, spread: 0, visemes: z};
  if (!speaking || !speechTimeline.length) return empty;
  const el = nowMs - speechStartMs, seg = speechTimeline.find(s => el >= s.start && el <= s.end);
  if (!seg || seg.peak <= 0.01) return empty;
  const open = seg.floor + (seg.peak - seg.floor) * (0.5 - 0.5 * Math.cos(((el - seg.start) / Math.max(1, seg.end - seg.start)) * Math.PI * 2));
  return {open, round: seg.round, spread: seg.spread, visemes: seg.vowel ? {...z, [seg.vowel]: open} : z};
}

const highlightGesture = g => $$('.gesture-bar button[data-gesture]').forEach(b => b.classList.toggle('active', b.dataset.gesture === g));
function applyFastCues(emotion, cues = {}) {
  clearTimeout(cueResetTimer); clearTimeout(gazeReturnTimer);
  rig.applyCues(emotion, cues);
  highlightGesture(cues.gesture || 'idle');
  if (cues.gaze_return_ms > 0) gazeReturnTimer = setTimeout(() => rig.resetGaze(), cues.gaze_return_ms);
  cueResetTimer = setTimeout(() => { rig.relaxToIdle(); highlightGesture('idle'); }, Math.max(2000, cues.duration_ms || 3000));
}

const GESTURE_PRESETS = {
  wave: ['happy', {gesture: 'wave', head_tilt: 8, body_lean: 0.12, bounce: 0.2, duration_ms: 4200}],
  shy_fidget: ['shy', {gesture: 'shy_fidget', head_tilt: 14, head_yaw: -10, gaze_x: -0.7, gaze_return_ms: 1200, blush: 0.85, duration_ms: 4200}],
  think_chin: ['thinking', {gesture: 'think_chin', head_tilt: -8, head_pitch: 7, gaze_x: 0.45, duration_ms: 4200}],
  hands_on_hips: ['annoyed', {gesture: 'hands_on_hips', head_yaw: 14, head_pitch: 5, duration_ms: 4200}],
  cover_mouth: ['surprised', {gesture: 'cover_mouth', head_tilt: -6, duration_ms: 4200}],
  shrug: ['neutral', {gesture: 'shrug', head_tilt: 10, duration_ms: 4200}],
  idle: ['neutral', {gesture: 'idle', duration_ms: 2000}],
};
$$('.gesture-bar button[data-gesture]').forEach(b => b.onclick = () => applyFastCues(...(GESTURE_PRESETS[b.dataset.gesture] || GESTURE_PRESETS.idle)));

stageEl.onpointermove = e => {
  const r = stageEl.getBoundingClientRect();
  rig.setPointer(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
};

function resize() {
  const w = stageEl.clientWidth || 640, h = stageEl.clientHeight || 480;
  camera25d.aspect = camera3d.aspect = w / h;
  camera25d.updateProjectionMatrix(); camera3d.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}
window.addEventListener('resize', resize); resize();

let lastTs = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTs) / 1000), t = now / 1000;
  lastTs = now;
  const pose = sampleSpeechPose(now), isVrm = stageMode === 'vrm';
  rig.setSpeechState(speaking, pose.visemes);
  rig.update(dt, t, isVrm);

  const tel = rig.getTelemetry();
  telEls.emotion.textContent = tel.emotion; telEls.gesture.textContent = tel.gesture;
  telEls.tilt.textContent = `${tel.headTilt}°`; telEls.yaw.textContent = `${tel.headYaw}°`;
  telEls.blush.textContent = `${tel.blush}%`; telEls.gaze.textContent = tel.gazeLabel;

  if (isVrm) { controls.update(); renderer.render(scene3d, camera3d); return; }
  const st = rig.getState(), lr = 1 - Math.exp(-dt * 12);
  uniforms.uTime.value = t;
  uniforms.uSpeak.value = lerp(uniforms.uSpeak.value, pose.open, 1 - Math.exp(-dt * 16));
  uniforms.uMouthRound.value = lerp(uniforms.uMouthRound.value, pose.round, lr);
  uniforms.uMouthSpread.value = lerp(uniforms.uMouthSpread.value, pose.spread, lr);
  uniforms.uHeadYaw.value = st.headYaw; uniforms.uHeadPitch.value = st.headPitch; uniforms.uHeadTilt.value = st.headTilt;
  uniforms.uGaze.value.set(st.gazeX, st.gazeY);
  uniforms.uBlink.value = st.blink; uniforms.uHappy.value = st.happy; uniforms.uBlush.value = st.blush; uniforms.uBounce.value = st.bounce;
  camera25d.position.z = lerp(camera25d.position.z, char.portraitCam.z - st.bodyLean * 0.16, 1 - Math.exp(-dt * 6.5));
  camera25d.lookAt(char.portraitCam.x, char.portraitCam.y, 0);
  renderer.render(scene25d, camera25d);
}

Promise.all(['base.png', 'maps.png', 'blink.png', 'happy.png'].map((f, i) => loadTex(`${char.assetDir}/${f}`, i !== 1)))
  .then(([base, maps, blink, happy]) => {
    if (base) uniforms.uBase.value = base; if (maps) uniforms.uMaps.value = maps;
    if (blink) uniforms.uBlinkMap.value = blink; if (happy) uniforms.uHappyMap.value = happy;
    setStageMode('25d'); loadingEl.hidden = true; requestAnimationFrame(animate);
  });

// --- Local Voice Output & Behavior Chat ---
function stopSpeech() { speaking = false; speechTimeline = []; clearTimeout(speechEndTimer); if ('speechSynthesis' in window) window.speechSynthesis.cancel(); }
function speakText(text, cfg = {}) {
  stopSpeech(); if (!text) return;
  const rate = cfg.rate || 1;
  speechTimeline = buildSpeechTimeline(text, rate);
  const totalMs = speechTimeline.length ? speechTimeline.at(-1).end + 180 : 1400;
  const begin = () => { clearTimeout(speechEndTimer); speaking = true; speechStartMs = performance.now(); speechEndTimer = setTimeout(() => { speaking = false; }, totalMs + 350); };
  begin();
  if (!('speechSynthesis' in window)) return;
  let startedAt = 0; const u = new SpeechSynthesisUtterance(text);
  u.lang = 'zh-CN'; u.rate = rate; u.pitch = cfg.pitch || 1.08;
  const vs = window.speechSynthesis.getVoices();
  u.voice = vs.find(v => /zh|cmn/i.test(v.lang) && /Tingting|Meijia|Xiaoxiao|Female|女/i.test(v.name)) || vs.find(v => /zh|cmn/i.test(v.lang)) || null;
  u.onstart = () => { startedAt = performance.now(); begin(); };
  u.onend = () => { if (startedAt && performance.now() - startedAt >= Math.min(450, totalMs * 0.35)) { clearTimeout(speechEndTimer); speaking = false; } else if (!speaking) begin(); };
  u.onerror = () => { if (!speaking) begin(); };
  window.speechSynthesis.speak(u);
}

let history = [], triggeredSet = new Set();
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const shortModel = n => (String(n || '').split('/').pop() || String(n || '')).replace(/-abliterated-GGUF/i, '');

function renderRules(rules) {
  ruleCount.textContent = `${rules.length} 条`;
  rulesList.innerHTML = rules.length ? '' : '<li class="rule-item"><span class="rule-behavior">还没有定制习惯，试着在对话里教她吧！</span></li>';
  for (const r of rules) {
    const li = document.createElement('li');
    li.className = `rule-item${triggeredSet.has(r.id) ? ' triggered' : ''}`;
    li.innerHTML = `<div><div class="rule-trigger">${esc(r.trigger)}</div><div class="rule-behavior">${esc(r.behavior)}</div></div><button class="rule-del" type="button" title="删除这条行为习惯">×</button>`;
    li.querySelector('.rule-del').onclick = async () => { const d = await (await fetch(`/api/behavior/rules/${encodeURIComponent(r.id)}`, {method: 'DELETE'})).json(); if (d.rules) renderRules(d.rules); };
    rulesList.appendChild(li);
  }
}
function appendMsg(role, text, meta = []) {
  const div = document.createElement('div'); div.className = `msg ${role}`; div.textContent = text;
  if (meta.length) {
    const m = document.createElement('div'); m.className = 'msg-meta';
    meta.forEach(t => { const s = document.createElement('span'); s.className = 'meta-chip'; s.textContent = t; m.appendChild(s); });
    div.appendChild(m);
  }
  chatLog.appendChild(div); chatLog.scrollTop = chatLog.scrollHeight; return div;
}

async function refreshStatus() {
  try {
    const d = await (await fetch('/api/behavior/status')).json();
    ollamaDot.className = `dot ${d.online ? 'online' : 'offline'}`;
    ollamaLabel.textContent = d.online ? (d.models.length ? `Ollama 已就绪（${d.models.length} 个模型）` : 'Ollama 已启动（待下载模型）') : 'Ollama 未启动（已自动启用模拟模式）';
    ollamaHint.textContent = d.online ? (d.models.length ? `后端: ${d.ollamaUrl}` : '请运行: ollama pull qwen2.5:3b') : '终端运行 ollama serve 或检查 192.168.3.120:11434';
    if (d.online && d.models.length) modelSelect.innerHTML = d.models.map(m => `<option value="${esc(m)}"${m === d.recommendedModel ? ' selected' : ''}>${esc(shortModel(m))}</option>`).join('');
    mockToggle.checked = !d.online || !d.models.length;
  } catch { ollamaLabel.textContent = '状态检测失败'; }
}

async function sendMessage(text) {
  const clean = text.trim(); if (!clean) return;
  stopSpeech(); appendMsg('user', clean); chatInput.value = ''; sendBtn.disabled = true;
  applyFastCues('thinking', {gesture: 'think_chin', head_tilt: -5, head_pitch: 4, gaze_x: 0.25, duration_ms: 15000});
  const pendingEl = appendMsg('system', `${char.name} 正在思考并实时生成动作…`);
  try {
    const res = await fetch('/api/behavior/chat', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({message: clean, history, characterName: char.name, model: modelSelect.value, useMock: mockToggle.checked})});
    pendingEl.remove(); const d = await res.json();
    if (!res.ok) return void appendMsg('system', d.error || '请求失败');
    history = [...history, {role: 'user', content: clean}, {role: 'assistant', content: d.reply}].slice(-12);
    triggeredSet = new Set(d.triggered_rule_ids || []);
    if (d.rules) renderRules(d.rules);
    if (d.rule_ops?.length) appendMsg('system', `已更新行为记忆：${d.rule_ops.map(o => `${o.op === 'delete' ? '删除' : '记住'}「${o.trigger || o.id}」`).join('、')}`);
    const eng = d.engine?.startsWith('ollama:') ? shortModel(d.engine.slice(7)) : d.engine;
    appendMsg('assistant', d.reply, [`情绪:${d.emotion}`, `动作:${d.fast_cues?.gesture || 'idle'}`, eng, `${d.latency_ms}ms`, ...(triggeredSet.size ? [`命中:${[...triggeredSet].join(',')}`] : [])]);
    latencyBadge.hidden = false; latencyBadge.textContent = `${d.latency_ms}ms`;
    applyFastCues(d.emotion, d.fast_cues || {}); speakText(d.reply, d.voice);
  } catch (err) { pendingEl.remove(); appendMsg('system', `网络异常：${err.message}`); }
  finally { sendBtn.disabled = false; chatInput.focus(); }
}

$('#chat-form').onsubmit = e => { e.preventDefault(); sendMessage(chatInput.value); };
$$('.quick-prompts button').forEach(b => b.onclick = () => sendMessage(b.dataset.prompt));

const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRec) {
  const rec = new SpeechRec(); rec.lang = 'zh-CN'; rec.interimResults = false; let recording = false;
  const stopRec = () => { recording = false; micBtn.classList.remove('recording'); };
  micBtn.onclick = () => { stopSpeech(); if (recording) rec.stop(); else { recording = true; micBtn.classList.add('recording'); rec.start(); } };
  rec.onresult = e => { const t = e.results?.[0]?.[0]?.transcript; if (t) sendMessage(t); };
  rec.onend = rec.onerror = stopRec;
} else { micBtn.disabled = true; micBtn.title = '当前浏览器不支持原生语音识别'; }

refreshStatus();
fetch('/api/behavior/rules').then(r => r.json()).then(d => d.rules && renderRules(d.rules));
