import * as THREE from "three";
import {waistDrop} from "./proportions.js";
import {addSchoolFootwear} from "./school-footwear.js";
import {keyDirection, lightStudio, setupStudioEnvironment} from "./studio.js";
import {makeStage} from "./materials.js";
import {initDialogue} from "./dialogue.js";
import {createUpperBody} from "./avatar.js";
import {createHairMotion} from './hair-motion.js';
import {createSpeechVisemes} from './speech-visemes.js';
import "./style.css";

const params = new URLSearchParams(location.search);
const portraitExport = import.meta.env.DEV ? params.get('sprite') : null;
const reviewView = params.get('review');
const faceNprReview = import.meta.env.DEV && ['nprFront','nprAngle','nprProfile'].includes(reviewView);
if (faceNprReview && params.has('light')) {
  const azimuth = Number(params.get('light'));
  if (Number.isFinite(azimuth)) {
    const angle = THREE.MathUtils.degToRad(azimuth);
    keyDirection.set(Math.sin(angle),.56,Math.cos(angle)).normalize();
  }
}
const exportSprite = portraitExport === 'portrait' || portraitExport === 'full';

const mount = document.querySelector("#scene");
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: exportSprite,
  preserveDrawingBuffer: faceNprReview,
  powerPreference: "high-performance",
});
renderer.setClearColor("#35353a", exportSprite ? 0 : 1);
renderer.setPixelRatio(Math.min(devicePixelRatio * 1.5, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.96;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
mount.appendChild(renderer.domElement);
renderer.domElement.setAttribute(
  "aria-label",
  "Silk，拖动旋转角色，滚轮缩放",
);
renderer.domElement.tabIndex = 0;
const scene = new THREE.Scene();
scene.background = new THREE.Color("#eee8e9");
const camera = new THREE.PerspectiveCamera(38, 1, 0.02, 20);
const target = new THREE.Vector3();
const orbit = { theta: 0.055, phi: 1.535, distance: 2.59 };
const root = new THREE.Group();
scene.add(root);
const upperBody = createUpperBody();
upperBody.position.y=-waistDrop;
root.add(upperBody);
lightStudio(scene);
setupStudioEnvironment(renderer, scene);
if (!exportSprite) scene.add(makeStage());
else scene.background = null;

const shadowCanvas = document.createElement("canvas");
shadowCanvas.width = shadowCanvas.height = 128;
const ctx = shadowCanvas.getContext("2d");
const gradient = ctx.createRadialGradient(64, 64, 6, 64, 64, 64);
gradient.addColorStop(0, "rgba(10,8,14,.74)");
gradient.addColorStop(0.5, "rgba(10,8,14,.36)");
gradient.addColorStop(1, "rgba(10,8,14,0)");
ctx.fillStyle = gradient;
ctx.fillRect(0, 0, 128, 128);
const shadowTex = new THREE.CanvasTexture(shadowCanvas);
const contactShadow = new THREE.Mesh(
  new THREE.PlaneGeometry(0.46, 0.36),
  new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  }),
);
contactShadow.rotation.x = -Math.PI / 2;
contactShadow.position.set(0, 0.0008, -0.008);
if (!exportSprite) {
  scene.add(contactShadow);
  // Dedicated tight grounding AO ovals directly beneath each loafer sole.
  for (const sign of [-1, 1]) {
    const soleAO = new THREE.Mesh(
      new THREE.PlaneGeometry(0.105, 0.215),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      }),
    );
    soleAO.rotation.x = -Math.PI / 2;
    soleAO.position.set(sign * 0.047, 0.0012, 0.004);
    scene.add(soleAO);
  }
}

const reviewExpression = import.meta.env.DEV && (faceNprReview || ['face','faceAngle'].includes(reviewView))
  ? params.get('expression')
  : null;
const renderTurnaround = import.meta.env.DEV && [
  'benchmark', 'turnaround', 'front', 'face', 'hand', 'leftHand', 'palm',
  'faceAngle', 'faceProfile', 'skullStudy', 'backDetail', 'skirtDetail', 'shoe', 'footwear', 'nprFront', 'nprAngle', 'nprProfile',
].includes(reviewView)
  ? (await import('./turnaround.js')).turnaroundRenderer(renderer, scene, reviewView)
  : null;
const renderMotion = import.meta.env.DEV && reviewView === 'motion'
  ? (await import('./motion-review.js')).createMotionReview(renderer, scene, root, upperBody)
  : null;
const review = Boolean(renderTurnaround || renderMotion || exportSprite);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
document.body.classList.toggle('review-mode', review);

let view = exportSprite ? portraitExport : 'portrait', ready = false, speaking = false, speechBlend = 0, lastTime = 0, head;
let expression = 'neutral', analyser, samples, visemes, hairMotion, nextBlink = 0;
let actingState, gestureTime = 0, previousTurn = 0;
const facialPose = {blink:0,open:0,smile:0,brow:0,round:0,spread:0};
const headAngles = {pitch:0,yaw:0,roll:0};
const stillPose = {open:0,round:0,spread:0,energy:0};
// Radians for the opening beat of each expression. The following
// hold and release are interpolated in animatePortrait.
const gestures = {
  neutral:[0,0,0], thinking:[.023,-.071,-.035], reply:[.046,.033,.026],
  happy:[-.033,.063,.056], concerned:[.036,-.030,-.051], surprised:[-.055,.034,.019],
};
const reviewOpen = new Map([['speaking',.85],['round',.45],['spread',.35]]);
const headPivot = new THREE.Vector3(0,1.50,-.016);
const posedPivot = new THREE.Vector3();
if (!review) {
  mount.setAttribute('aria-label', 'Silk 三维角色');
  const hint = document.querySelector('.scene-hint');
  hint.hidden = false;
  hint.textContent = '拖动旋转 · 滚轮缩放';
}
if (!review) initDialogue((playing, source) => {
  speaking = playing;
  analyser = source;
  if (source) source.fftSize = 2048;
  samples = source ? new Float32Array(source.fftSize) : undefined;
  visemes = source ? createSpeechVisemes(source.context.sampleRate,source.fftSize) : undefined;
}, value => { expression = value; });

function updateCamera() {
  const {theta, phi, distance} = orbit;
  camera.position.set(
    target.x + distance * Math.sin(phi) * Math.sin(theta),
    target.y + distance * Math.cos(phi),
    target.z + distance * Math.sin(phi) * Math.cos(theta),
  );
  camera.lookAt(target);
}

function resize() {
  const {width, height} = mount.getBoundingClientRect();
  if (!width || !height) return;
  renderer.setPixelRatio(renderMotion ? 1 : Math.min(devicePixelRatio * 1.5, 2));
  if (renderTurnaround) renderer.setPixelRatio(2);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

function setView(next) {
  view = next;
  const portrait = view === 'portrait';
  target.set(0, portrait ? 1.51-waistDrop : .87-waistDrop/2, .01);
  orbit.theta = .055;
  orbit.phi = 1.545;
  orbit.distance = portrait ? .91 : 2.60;
  camera.fov = portrait ? 31 : 38;
  camera.updateProjectionMatrix();
  updateCamera();
  for (const button of document.querySelectorAll('[data-view]')) {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }
}
new ResizeObserver(resize).observe(mount);
setView(view);
resize();
for (const button of document.querySelectorAll('[data-view]')) {
  button.onclick = () => setView(button.dataset.view);
}

const canvas = renderer.domElement;
canvas.style.cursor = 'grab';
const pointers = new Map();
canvas.addEventListener('pointerdown', event => {
  if (review) return;
  canvas.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
  canvas.style.cursor = 'grabbing';
});
canvas.addEventListener('pointermove', event => {
  const point = pointers.get(event.pointerId);
  if (!point) return;
  const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)?.[1];
  if (other) {
    const before = Math.hypot(point.x-other.x, point.y-other.y);
    const after = Math.hypot(event.clientX-other.x, event.clientY-other.y);
    if (before > 5 && after > 5) orbit.distance = THREE.MathUtils.clamp(orbit.distance*before/after,.50,3.8);
  } else {
    orbit.theta -= (event.clientX-point.x)*.006;
    orbit.phi = THREE.MathUtils.clamp(orbit.phi-(event.clientY-point.y)*.004, 1, 1.8);
  }
  point.x = event.clientX;
  point.y = event.clientY;
  updateCamera();
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(event, ({pointerId}) => {
    pointers.delete(pointerId);
    if (!pointers.size) canvas.style.cursor = 'grab';
  });
}
canvas.addEventListener('wheel', event => {
  if (review) return;
  event.preventDefault();
  orbit.distance = THREE.MathUtils.clamp(orbit.distance*Math.exp(event.deltaY*.001), .50, 3.8);
  updateCamera();
}, {passive: false});
canvas.addEventListener('dblclick', () => setView(view));

async function load() {
  const loading = document.querySelector('#loading');
  try {
    const fetchModel = async name => {
      const response = await fetch('/models/'+name+'.json');
      if (!response.ok) throw new Error('无法读取角色模型 '+name);
      return response.json();
    };
    const [legs] = await Promise.all([fetchModel('stockings'), upperBody.userData.ready]);
    addSchoolFootwear(root,legs);
    head = upperBody.getObjectByName('detailed-head');
    const hairLocks = head.getObjectByName('temple-and-shoulder-length-locks');
    hairMotion = hairLocks ? createHairMotion(hairLocks) : {update(){}, reset(){}};
    if (reviewExpression) head.userData.face({
      blink: reviewExpression === 'blink' ? 1 : reviewExpression === 'happy' ? .16 : 0,
      open: reviewOpen.get(reviewExpression) ?? 0,
      round: reviewExpression === 'round' ? .95 : 0,
      spread: reviewExpression === 'spread' ? .90 : 0,
      smile: reviewExpression === 'happy' ? 1 : 0,
      brow: reviewExpression === 'surprised' ? 1 : 0,
    });
    renderer.compile(scene,camera);
    ready = true;
    loading.remove();
  } catch (error) {
    console.error(error);
    loading.textContent = '角色载入失败。请检查本地模型资源。';
  }
}

function animatePortrait(t, dt) {
  const moving = !reducedMotion.matches && !exportSprite;
  const activity = moving && speaking ? 1 : 0;
  speechBlend = THREE.MathUtils.damp(speechBlend,activity,8,dt);
  if (!nextBlink || t > nextBlink+.22) nextBlink=t+3.4+Math.random()*2.4;
  const blinkTime=THREE.MathUtils.clamp((t-nextBlink)/.20,0,1);
  const blink=moving ? Math.sin(Math.PI*blinkTime)**1.6 : 0;
  let mouth = stillPose;
  if (moving && analyser) {
    analyser.getFloatTimeDomainData(samples);
    mouth = visemes(samples);
  }
  const smiling = expression === 'happy';
  facialPose.blink = Math.max(blink, moving && smiling ? .16 : 0);
  facialPose.open = THREE.MathUtils.damp(facialPose.open,mouth.open,30,dt);
  facialPose.round = THREE.MathUtils.damp(facialPose.round,mouth.round,23,dt);
  facialPose.spread = THREE.MathUtils.damp(facialPose.spread,mouth.spread,23,dt);
  facialPose.smile = THREE.MathUtils.damp(facialPose.smile,moving && smiling ? 1 : 0,8,dt);
  facialPose.brow = THREE.MathUtils.damp(facialPose.brow,moving && ['concerned','surprised'].includes(expression) ? 1 : 0,8,dt);
  head.userData.face(facialPose);

  const state = moving ? (speaking ? expression==='neutral'?'reply':expression : expression) : 'neutral';
  if (actingState !== state) {
    actingState=state;
    gestureTime=0;
  }
  gestureTime+=dt;
  const rise=THREE.MathUtils.smoothstep(gestureTime,0,.29);
  const accent=rise*(1-THREE.MathUtils.smoothstep(gestureTime,.32,1.04));
  const [pitch,yaw,roll] = gestures[state];
  const gesture=state==='thinking'?rise:accent;
  const idle=moving?Math.sin(t*1.42):0;
  headAngles.pitch=THREE.MathUtils.damp(headAngles.pitch,pitch*gesture+.006*idle+.008*speechBlend*mouth.energy,11,dt);
  headAngles.yaw=THREE.MathUtils.damp(headAngles.yaw,yaw*gesture+.012*idle,11,dt);
  headAngles.roll=THREE.MathUtils.damp(headAngles.roll,roll*gesture+.010*idle,11,dt);
  head.rotation.set(headAngles.pitch,headAngles.yaw,headAngles.roll);
  posedPivot.copy(headPivot).applyEuler(head.rotation);
  head.position.copy(headPivot).sub(posedPivot);
  head.position.y-=.034;
  const turn=headAngles.yaw+headAngles.roll;
  if (moving && dt>0) hairMotion.update(dt,-2.6*(turn-previousTurn)/dt);
  else hairMotion.reset();
  previousTurn=turn;
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05,(now-(lastTime || now))/1000);
  lastTime = now;
  if (!ready || document.hidden) return;
  if (renderMotion) return renderMotion(now);
  if (renderTurnaround) return renderTurnaround();
  animatePortrait(now/1000, dt);
  renderer.render(scene,camera);
  if (exportSprite && !window.silkSprite) window.silkSprite = renderer.domElement.toDataURL('image/png');
}
load();
requestAnimationFrame(frame);
