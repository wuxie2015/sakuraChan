import * as THREE from 'three';
import {initDialogue} from './dialogue.js';
import {createSpeechVisemes} from './speech-visemes.js';
import {getCharacter} from './characters.js';
import {createBlinker, emptyTex, loadTex} from './stage-utils.js';
import {createLive2DStage} from './live2d-stage.js';
import './style.css';

const {clamp, lerp, smoothstep} = THREE.MathUtils;
const $ = s => document.querySelector(s), $$ = s => document.querySelectorAll(s);
const params = new URLSearchParams(location.search);
const isInterpret = params.get('mode') === 'interpret', reviewExpr = params.get('expression');
const initialYaw = Number.isFinite(Number(params.get('yaw'))) ? ((Number(params.get('yaw')) % 360) + 360) % 360 : 0;
let activeChar = getCharacter(params.get('character') || localStorage.getItem('silk-character') || 'silk');

const mount = $('#scene'), loadingEl = $('#loading'), hintEl = $('.scene-hint'), charSwitch = $('.character-switch'), l2dBar = $('.live2d-bar'), l2dMotionBar = $('.live2d-motion-bar'), l2dDrawer = $('.live2d-layers-drawer'), l2dLayersList = $('#l2d-layers-list'), l2dLayerCount = $('#l2d-layer-count');
let renderMode = '25d', live2dStage = null, l2dMesh = false, l2dLayersOpen = false, l2dLayersPopulated = false;
const FULL_BODY_MOTIONS = new Set(['jump', 'idol_sway', 'wave']);
if (isInterpret) { if (charSwitch) charSwitch.hidden = true; $('.conversation').hidden = true; mount.classList.add('interpret-stage'); }
else if (hintEl) { hintEl.hidden = false; hintEl.textContent = '左右 360° 拖动旋转 · 滚轮缩放 · 双击回正'; }

const renderer = new THREE.WebGLRenderer({antialias: true, alpha: false, powerPreference: 'high-performance'});
renderer.setClearColor('#2b2b2e', 1);
renderer.setPixelRatio(Math.min(devicePixelRatio * 1.5, 2.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
mount.appendChild(renderer.domElement);
renderer.domElement.setAttribute('aria-label', '祥子 2.5D 角色，左右 360° 拖动旋转，滚轮缩放，双击回正');
renderer.domElement.tabIndex = 0;

const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
camera.position.set(0, 0, 3.2);

const bgMat = new THREE.ShaderMaterial({
  depthWrite: false, depthTest: false, uniforms: {uPointer: {value: new THREE.Vector2()}},
  vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.9999,1.0);}`,
  fragmentShader: `
    uniform vec2 uPointer; varying vec2 vUv;
    void main() {
      vec3 topC = vec3(0.137,0.137,0.145), midC = vec3(0.184,0.184,0.192), botC = vec3(0.224,0.224,0.232);
      vec3 col = vUv.y > 0.5 ? mix(midC, topC, (vUv.y - 0.5) * 2.0) : mix(botC, midC, vUv.y * 2.0);
      vec2 gc = vec2(0.50 + uPointer.x * 0.05, 0.62 - uPointer.y * 0.04);
      col += vec3(0.026,0.026,0.032) * exp(-dot(vUv - gc, vUv - gc) * 2.8);
      col *= mix(0.88, 1.0, smoothstep(1.18, 0.25, length((vUv - 0.5) * vec2(1.22, 1.05))));
      gl_FragColor = vec4(col, 1.0);
    }`,
});
const bgQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMat);
bgQuad.frustumCulled = false; bgQuad.renderOrder = -10; scene.add(bgQuad);

const uniforms = {
  uTexA: {value: emptyTex}, uTexB: {value: emptyTex}, uBlend: {value: 0}, uShiftA: {value: 0}, uShiftB: {value: 0}, uFrontWeight: {value: 1},
  uMaps: {value: emptyTex}, uBlinkMap: {value: emptyTex}, uSpeakMap: {value: emptyTex}, uHappyMap: {value: emptyTex},
  uFaceRect: {value: new THREE.Vector4(...activeChar.faceRect)}, uParallax: {value: new THREE.Vector2()}, uGaze: {value: new THREE.Vector2()},
  uTime: {value: 0}, uBreath: {value: 0}, uBlink: {value: 0}, uSpeak: {value: 0}, uMouthRound: {value: 0}, uMouthSpread: {value: 0},
  uHappy: {value: 0}, uThinking: {value: 0}, uRimStrength: {value: 0.14}, uTexelSize: {value: new THREE.Vector2(1 / 958, 1 / 2048)}, uSharpness: {value: 0.44},
};
const portraitMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, uniforms,
  vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
  fragmentShader: `
    uniform sampler2D uTexA, uTexB, uMaps, uBlinkMap, uSpeakMap, uHappyMap;
    uniform float uBlend, uShiftA, uShiftB, uFrontWeight, uTime, uBreath, uBlink, uSpeak, uMouthRound, uMouthSpread, uHappy, uThinking, uRimStrength, uSharpness;
    uniform vec4 uFaceRect; uniform vec2 uParallax, uGaze, uTexelSize; varying vec2 vUv;

    vec4 sampleCAS(sampler2D tex, vec2 uv) {
      vec2 u = clamp(uv, 0.001, 0.999);
      vec3 c = texture2D(tex, u).rgb, n = texture2D(tex, clamp(u + vec2(0.0, uTexelSize.y), 0.001, 0.999)).rgb;
      vec3 s = texture2D(tex, clamp(u - vec2(0.0, uTexelSize.y), 0.001, 0.999)).rgb, e = texture2D(tex, clamp(u + vec2(uTexelSize.x, 0.0), 0.001, 0.999)).rgb;
      vec3 w = texture2D(tex, clamp(u - vec2(uTexelSize.x, 0.0), 0.001, 0.999)).rgb;
      vec3 mn = min(c, min(min(n, s), min(e, w))), mx = max(c, max(max(n, s), max(e, w)));
      vec3 wt = -sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(0.001)), 0.0, 1.0)) * mix(0.10, 0.20, uSharpness);
      return vec4(clamp((c + (n + s + e + w) * wt) / (1.0 + 4.0 * wt), 0.0, 1.0), 1.0);
    }
    vec2 parallaxUv(vec2 uv, vec2 shift) {
      vec2 dUv = shift * 0.125, cur = uv; float curL = 1.0, md = texture2D(uMaps, clamp(cur, 0.002, 0.998)).r;
      for (int i = 0; i < 8; i++) { if (curL <= md) break; cur -= dUv; curL -= 0.125; md = texture2D(uMaps, clamp(cur, 0.002, 0.998)).r; }
      vec2 prev = cur + dUv; float a = md - curL, b = texture2D(uMaps, clamp(prev, 0.002, 0.998)).r - (curL + 0.125);
      return mix(cur, prev, clamp(a / max(0.0001, a - b), 0.0, 1.0));
    }
    vec4 sampleTurntable(vec2 uv) {
      if (uBlend <= 0.001) return sampleCAS(uTexA, uv);
      if (uBlend >= 0.999) return sampleCAS(uTexB, uv);
      float fg = smoothstep(0.05, 0.55, texture2D(uMaps, clamp(uv, 0.002, 0.998)).r);
      return mix(sampleCAS(uTexA, uv + vec2(uShiftA * fg, 0.0)), sampleCAS(uTexB, uv + vec2(uShiftB * fg, 0.0)), uBlend);
    }
    void main() {
      vec2 shift = uParallax * vec2(0.036, 0.020), pUv = parallaxUv(vUv + shift * 0.52, shift);
      vec3 maps = texture2D(uMaps, clamp(pUv, 0.002, 0.998)).rgb;
      pUv += vec2((pUv.x - 0.542) * (-uBreath * 0.011 * maps.b), -uBreath * 0.0036 * maps.b);
      float w1 = sin(uTime * 1.55 - pUv.y * 10.5 + pUv.x * 4.0), w2 = sin(uTime * 2.45 - pUv.y * 16.0 - pUv.x * 3.0);
      pUv += vec2((w1 * 0.0026 + w2 * 0.0010) * maps.g, w1 * 0.0006 * maps.g);

      vec2 fUv = (pUv - uFaceRect.xy) / uFaceRect.zw, baseUv = pUv;
      bool inFace = uFrontWeight > 0.01 && fUv.x > 0.005 && fUv.x < 0.995 && fUv.y > 0.005 && fUv.y < 0.995;
      if (inFace) {
        vec2 eL = (fUv - vec2(0.428, 0.586)) / vec2(0.044, 0.036), eR = (fUv - vec2(0.620, 0.586)) / vec2(0.044, 0.036);
        baseUv -= (uGaze * vec2(0.0022, 0.0013) + vec2(0.0014, 0.0011) * uThinking) * clamp(exp(-dot(eL, eL)) + exp(-dot(eR, eR)), 0.0, 1.0) * (1.0 - uBlink) * uFrontWeight;
      }
      vec4 col = sampleTurntable(baseUv);
      if (inFace) {
        if (uHappy > 0.002) { vec4 h = texture2D(uHappyMap, fUv); col.rgb = mix(col.rgb, h.rgb, h.a * uHappy * uFrontWeight); }
        if (uSpeak > 0.002) {
          vec2 mc = vec2(0.525, 0.438), mUv = (fUv - mc) * vec2(1.0 + uMouthRound * 0.16 - uMouthSpread * 0.12, 1.0 - uMouthRound * 0.08 + uMouthSpread * 0.06);
          vec4 sp = texture2D(uSpeakMap, clamp(mc + mUv, 0.001, 0.999));
          col.rgb = mix(col.rgb, sp.rgb, sp.a * uSpeak * uFrontWeight);
        }
        if (uBlink > 0.002) { vec4 bl = texture2D(uBlinkMap, fUv); col.rgb = mix(col.rgb, bl.rgb, bl.a * uBlink * uFrontWeight); }
      }
      float dR = texture2D(uMaps, clamp(pUv + vec2(0.006, 0.0), 0.002, 0.998)).r, dL = texture2D(uMaps, clamp(pUv - vec2(0.006, 0.0), 0.002, 0.998)).r;
      col.rgb += vec3(0.84, 0.88, 0.98) * clamp((dL - dR) * uParallax.x * 2.2 + abs(dL - dR) * 0.45, 0.0, 1.0) * smoothstep(0.15, 0.55, maps.r) * uRimStrength * 0.32;
      col.a = smoothstep(0.0, 0.09, vUv.x) * smoothstep(1.0, 0.91, vUv.x) * smoothstep(0.0, 0.035, vUv.y) * smoothstep(1.0, 0.965, vUv.y);
      gl_FragColor = col;
      #include <colorspace_fragment>
    }`,
});
const card = new THREE.Mesh(new THREE.PlaneGeometry(2.0 * activeChar.aspect, 2.0), portraitMat);
scene.add(card);

let view = params.get('pose') === 'full' ? 'full' : 'portrait', zoomFactor = 1;
const camTarget = {...activeChar.portraitCam}, camCurrent = {...activeChar.portraitCam};
function applyViewPreset(next, immediate = false) {
  view = next; zoomFactor = 1;
  Object.assign(camTarget, view === 'portrait' ? activeChar.portraitCam : activeChar.fullCam);
  if (immediate) Object.assign(camCurrent, camTarget);
  live2dStage?.setView(view, immediate);
  $$('.scene-tools button[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
}
$$('.scene-tools button[data-view]').forEach(b => b.addEventListener('click', () => applyViewPreset(b.dataset.view)));
applyViewPreset(view, true);

async function setRenderMode(next) {
  renderMode = next === 'live2d' ? 'live2d' : '25d';
  const isL2d = renderMode === 'live2d';
  $$('.scene-tools button[data-render]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.render === renderMode)));
  if (l2dBar) l2dBar.hidden = !isL2d;
  if (l2dMotionBar) l2dMotionBar.hidden = !isL2d;
  if (l2dDrawer) l2dDrawer.hidden = !isL2d || !l2dLayersOpen;
  if (hintEl && !isInterpret) hintEl.textContent = isL2d ? '移动鼠标追随 · 拖动平移 · 滚轮缩放 · 双击回正' : '左右 360° 拖动旋转 · 滚轮缩放 · 双击回正';
  renderer.domElement.hidden = isL2d;
  if (isL2d) {
    if (!live2dStage) live2dStage = createLive2DStage(mount);
    if (loadingEl) { loadingEl.hidden = false; loadingEl.textContent = '正在载入 Live2D 100 层角色…'; }
    live2dStage.setView(view, true);
    live2dStage.setDialogueExpression(expression);
    await live2dStage.setActive(true);
    populateLayerDrawer();
    if (loadingEl) loadingEl.hidden = true;
    const initMotion = params.get('motion');
    if (initMotion && $(`.live2d-motion-bar button[data-l2d-motion="${initMotion}"]`)) {
      selectMotion(initMotion);
    }
  } else {
    void live2dStage?.setActive(false);
  }
}
function selectMotion(motion) {
  live2dStage?.setMotion(motion);
  $$('.live2d-motion-bar button[data-l2d-motion]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.l2dMotion === motion)));
  if (FULL_BODY_MOTIONS.has(motion) && view !== 'full') applyViewPreset('full');
}
$$('.scene-tools button[data-render]').forEach(b => b.addEventListener('click', () => void setRenderMode(b.dataset.render)));
$$('.live2d-bar button[data-l2d-expr]').forEach(b => b.addEventListener('click', () => {
  live2dStage?.setPreviewExpression(b.dataset.l2dExpr);
  $$('.live2d-bar button[data-l2d-expr]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
}));
$$('.live2d-motion-bar button[data-l2d-motion]').forEach(b => b.addEventListener('click', () => selectMotion(b.dataset.l2dMotion)));
$('#l2d-mesh')?.addEventListener('click', e => {
  l2dMesh = !l2dMesh;
  e.currentTarget.setAttribute('aria-pressed', String(l2dMesh));
  live2dStage?.setShowMesh(l2dMesh);
});
function populateLayerDrawer() {
  if (l2dLayersPopulated || !live2dStage || !l2dLayersList) return;
  const list = live2dStage.getLayers();
  if (!list.length) return;
  l2dLayersPopulated = true;
  if (l2dLayerCount) l2dLayerCount.textContent = `部件图层 · ${list.length}`;
  // Display top-to-bottom visual Z order (front hair -> face -> torso -> arms -> skirt -> legs -> back hair)
  const grouped = new Map();
  for (let i = list.length - 1; i >= 0; i--) {
    const it = list[i];
    if (!grouped.has(it.group)) grouped.set(it.group, []);
    grouped.get(it.group).push(it);
  }
  const frag = document.createDocumentFragment();
  for (const [group, items] of grouped) {
    const head = document.createElement('div');
    head.className = 'l2d-group-title';
    head.innerHTML = `<span>${group}</span><span>${items.length}层</span>`;
    frag.appendChild(head);
    for (const it of items) {
      const row = document.createElement('label');
      row.className = 'l2d-layer-row';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = it.visible;
      cb.dataset.layerId = it.id;
      cb.addEventListener('change', () => live2dStage?.setLayerVisible(it.id, cb.checked));
      const nm = document.createElement('span');
      nm.className = 'l2d-layer-name';
      nm.textContent = it.label;
      const ms = document.createElement('span');
      ms.className = 'l2d-layer-mesh';
      ms.textContent = `${it.cols}×${it.rows}`;
      row.append(cb, nm, ms);
      frag.appendChild(row);
    }
  }
  l2dLayersList.replaceChildren(frag);
}
$('#l2d-layers-btn')?.addEventListener('click', e => {
  l2dLayersOpen = !l2dLayersOpen;
  e.currentTarget.setAttribute('aria-pressed', String(l2dLayersOpen));
  if (l2dDrawer) l2dDrawer.hidden = !l2dLayersOpen || renderMode !== 'live2d';
  if (l2dLayersOpen) populateLayerDrawer();
});
$('#l2d-layers-reset')?.addEventListener('click', () => {
  live2dStage?.setAllLayersVisible(true);
  l2dLayersList?.querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.checked = true; });
});

const turntableTextures = new Array(8).fill(null);
let yawDeg = initialYaw, yawVel = 0, resetYaw = null, pitchDrag = 0, dragging = false, lastMove = 0;
const ptrTarget = {x: 0, y: 0}, ptrCurr = {x: 0, y: 0}, lastPtr = {x: 0, y: 0};

mount.addEventListener('pointermove', e => {
  if (renderMode !== '25d') return;
  const r = mount.getBoundingClientRect();
  if (dragging) {
    const now = performance.now(), dt = Math.max(0.008, (now - lastMove) * 0.001), dYaw = -(e.clientX - lastPtr.x) * 0.42;
    yawDeg = ((yawDeg + dYaw) % 360 + 360) % 360; yawVel = clamp(dYaw / dt, -260, 260);
    pitchDrag = clamp(pitchDrag - (e.clientY - lastPtr.y) * 0.0045, -0.65, 0.65);
    resetYaw = null; lastPtr.x = e.clientX; lastPtr.y = e.clientY; lastMove = now;
  } else {
    ptrTarget.x = clamp((((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1) * 0.72, -0.82, 0.82);
    ptrTarget.y = clamp(-(((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1) * 0.62, -0.62, 0.62);
  }
});
mount.addEventListener('pointerdown', e => {
  if (renderMode !== '25d' || e.target.closest('button, a')) return;
  dragging = true; yawVel = 0; resetYaw = null; lastPtr.x = e.clientX; lastPtr.y = e.clientY; lastMove = performance.now();
  mount.setPointerCapture?.(e.pointerId);
});
const endDrag = () => { if (dragging) { dragging = false; if (performance.now() - lastMove > 90) yawVel = 0; } };
mount.addEventListener('pointerup', endDrag); mount.addEventListener('pointercancel', endDrag);
mount.addEventListener('pointerleave', () => { if (!dragging) ptrTarget.x = ptrTarget.y = 0; });
mount.addEventListener('dblclick', e => { if (renderMode === '25d' && !e.target.closest('button, a')) { resetYaw = 0; yawVel = 0; } });
mount.addEventListener('wheel', e => { if (renderMode !== '25d') return; e.preventDefault(); zoomFactor = clamp(zoomFactor * (1 + e.deltaY * 0.0012), 0.62, 1.55); }, {passive: false});

let speaking = false, analyser = null, samples = null, visemes = null, expression = reviewExpr || 'neutral';
const onSpeech = (playing, src) => {
  speaking = playing; analyser = src || null;
  if (src) { src.fftSize = 2048; samples = new Float32Array(2048); visemes = createSpeechVisemes(src.context.sampleRate, 2048); }
  else samples = visemes = null;
};
if (isInterpret) void import('./interpretation.js').then(({initInterpretation}) => initInterpretation(onSpeech));
else initDialogue(onSpeech, next => { if (!reviewExpr) { expression = next || 'neutral'; live2dStage?.setDialogueExpression(expression); } });

const resize = () => {
  const {width, height} = mount.getBoundingClientRect();
  if (!width || !height) return;
  renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix();
};
new ResizeObserver(resize).observe(mount); resize();

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const EXPR_TILTS = {happy: [-0.012, 0.022], thinking: [0.015, -0.026], surprised: [-0.02, 0], concerned: [0.018, -0.018], reply: [0, 0.012]};
const shortestDelta = (a, b) => ((b - a + 540) % 360) - 180;
const stepBlink = createBlinker(0.24, 0.42);
let lastTime = 0, speakS = 0, roundS = 0, spreadS = 0, happyS = 0, thinkS = 0;
const tiltCurr = {x: 0, z: 0};

function animate(now) {
  requestAnimationFrame(animate);
  const t = now * 0.001, dt = clamp(t - lastTime, 0.001, 0.05), ms = reducedMotion.matches ? 0.15 : 1;
  lastTime = t;
  if (!dragging) {
    if (resetYaw !== null) {
      const d = shortestDelta(yawDeg, resetYaw);
      yawDeg = Math.abs(d) < 0.2 ? (resetYaw = null, 0) : ((yawDeg + d * (1 - Math.exp(-dt * 7.5))) % 360 + 360) % 360;
    } else if (Math.abs(yawVel) > 18) { yawDeg = ((yawDeg + yawVel * dt) % 360 + 360) % 360; yawVel *= Math.exp(-dt * 5.2); }
    else {
      yawVel = 0;
      const det = (Math.round(yawDeg / 45) * 45) % 360, sd = shortestDelta(yawDeg, det);
      yawDeg = Math.abs(sd) < 0.15 ? det : ((yawDeg + sd * (1 - Math.exp(-dt * 9.5))) % 360 + 360) % 360;
    }
    pitchDrag = lerp(pitchDrag, 0, 1 - Math.exp(-dt * 3));
  }

  const slot = yawDeg / 45, idxA = Math.floor(slot) % 8, frac = slot - Math.floor(slot), tf = smoothstep(frac, 0.32, 0.68);
  const texA = turntableTextures[idxA] || turntableTextures[0] || emptyTex, texB = turntableTextures[(idxA + 1) % 8] || texA;
  uniforms.uTexA.value = texA; uniforms.uTexB.value = texB;
  uniforms.uBlend.value = texA === texB ? 0 : tf * tf * (3 - 2 * tf);
  uniforms.uShiftA.value = frac * 0.022; uniforms.uShiftB.value = -(1 - frac) * 0.022;
  const fw = uniforms.uFrontWeight.value = 1 - smoothstep(Math.abs(shortestDelta(yawDeg, 0)), 6, 24);

  const sm = 1 - Math.exp(-dt * 6.5), tr = 1 - Math.exp(-dt * 4.5);
  ptrCurr.x = lerp(ptrCurr.x, clamp(ptrTarget.x + Math.sin(t * 0.55) * 0.08 * ms, -1, 1), sm);
  ptrCurr.y = lerp(ptrCurr.y, clamp(ptrTarget.y + pitchDrag + Math.cos(t * 0.41) * 0.04 * ms, -0.8, 0.8), sm);
  const [gx, gz] = EXPR_TILTS[expression] || [0, 0];
  tiltCurr.x = lerp(tiltCurr.x, gx * fw, tr); tiltCurr.z = lerp(tiltCurr.z, gz * fw, tr);
  card.rotation.set(-ptrCurr.y * 0.035 * fw + tiltCurr.x, ptrCurr.x * 0.045 * fw, tiltCurr.z + Math.sin(t * 0.8) * 0.0035 * ms);

  uniforms.uParallax.value.set(ptrCurr.x * (0.45 + 0.55 * fw), ptrCurr.y);
  uniforms.uGaze.value.set(clamp(ptrCurr.x * 0.9, -1, 1), clamp(ptrCurr.y * 0.9, -1, 1));
  bgMat.uniforms.uPointer.value.set(ptrCurr.x, ptrCurr.y);
  uniforms.uTime.value = t * ms; uniforms.uBreath.value = (Math.sin(t * 1.48) * 0.5 + 0.5) * ms;
  uniforms.uBlink.value = reviewExpr === 'blink' ? 1 : stepBlink(dt);

  let tOpen = 0, tRound = 0, tSpread = 0;
  if (reviewExpr === 'speaking') tOpen = 0.92;
  else if (speaking) {
    if (analyser && samples && visemes) { analyser.getFloatTimeDomainData(samples); const p = visemes(samples); tOpen = clamp(p.open * 1.15, 0, 1); tRound = p.round; tSpread = p.spread; }
    else tOpen = 0.35 + 0.45 * Math.abs(Math.sin(t * 11.5)) * (0.6 + 0.4 * Math.sin(t * 4.3));
  }
  const lr = 1 - Math.exp(-dt * 18), er = 1 - Math.exp(-dt * 5), cr = 1 - Math.exp(-dt * 6);
  uniforms.uSpeak.value = speakS = lerp(speakS, tOpen, lr); uniforms.uMouthRound.value = roundS = lerp(roundS, tRound, lr); uniforms.uMouthSpread.value = spreadS = lerp(spreadS, tSpread, lr);
  if (renderMode === 'live2d') { live2dStage?.setSpeech(speakS, roundS, spreadS); return; }
  uniforms.uHappy.value = happyS = lerp(happyS, expression === 'happy' ? 1 : expression === 'reply' ? 0.45 : 0, er);
  uniforms.uThinking.value = thinkS = lerp(thinkS, expression === 'thinking' ? 1 : 0, er);

  camCurrent.x = lerp(camCurrent.x, camTarget.x, cr); camCurrent.y = lerp(camCurrent.y, camTarget.y, cr); camCurrent.z = lerp(camCurrent.z, camTarget.z * zoomFactor, cr);
  camera.position.set(camCurrent.x, camCurrent.y, camCurrent.z); camera.lookAt(camCurrent.x, camCurrent.y, 0);
  renderer.render(scene, camera);
}

let loadRev = 0, started = false;
function selectCharacter(id, isInitial = false) {
  const char = activeChar = getCharacter(id);
  localStorage.setItem('silk-character', char.id);
  document.title = `${char.name} · 对话室`;
  const mono = $('.chat-header .monogram'); if (mono) { mono.textContent = char.monogram; mono.style.background = char.accent; }
  if ($('.chat-header h1')) $('.chat-header h1').textContent = char.name;
  if ($('#messages .welcome')) $('#messages .welcome').textContent = char.greeting;
  if ($('#message')) $('#message').placeholder = char.placeholder;
  $$('.character-switch button[data-character]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.character === char.id)));
  Object.assign(camTarget, view === 'portrait' ? char.portraitCam : char.fullCam);
  uniforms.uFaceRect.value.set(...char.faceRect);
  if (!isInitial) { yawDeg = yawVel = 0; resetYaw = null; }

  const rev = ++loadRev, dir = char.assetDir;
  const angles = ['base', 'angle_045', 'angle_090', 'angle_135', 'angle_180', 'angle_225', 'angle_270', 'angle_315'].map(f => `${dir}/${f}.png`);
  if (loadingEl) { loadingEl.hidden = false; loadingEl.textContent = `正在载入「${char.name}」…`; }
  Promise.all([loadTex(angles[0], true, maxAniso), loadTex(`${dir}/maps.png`, false, maxAniso), loadTex(`${dir}/blink.png`, true, maxAniso), loadTex(`${dir}/speak.png`, true, maxAniso), loadTex(`${dir}/happy.png`, true, maxAniso)])
    .then(([base, maps, blink, speak, happy]) => {
      if (rev !== loadRev) return;
      if (!base) { if (loadingEl) { loadingEl.hidden = false; loadingEl.textContent = `暂未放置「${char.name}」立绘（请放到 public${dir}/base.png），可点右上角切回祥子。`; } return; }
      turntableTextures.fill(null);
      turntableTextures[0] = uniforms.uTexA.value = uniforms.uTexB.value = base;
      uniforms.uMaps.value = maps || emptyTex; uniforms.uBlinkMap.value = blink || emptyTex; uniforms.uSpeakMap.value = speak || emptyTex; uniforms.uHappyMap.value = happy || emptyTex;
      if (loadingEl) loadingEl.hidden = true;
      if (!started) { started = true; requestAnimationFrame(animate); }
      angles.slice(1).forEach((u, i) => void loadTex(u, true, maxAniso).then(t => { if (rev === loadRev && t) turntableTextures[i + 1] = t; }));
    });
}

$$('.character-switch button[data-character]').forEach(b => b.addEventListener('click', () => { if (b.dataset.character !== activeChar.id) selectCharacter(b.dataset.character); }));
selectCharacter(activeChar.id, true);
if (params.get('render') === 'live2d') void setRenderMode('live2d');
