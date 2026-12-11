import * as THREE from 'three';
import {createBlinker} from './stage-utils.js';

const {lerp, clamp, degToRad} = THREE.MathUtils;
const GESTURES = new Set(['idle', 'wave', 'shy_fidget', 'think_chin', 'hands_on_hips', 'cover_mouth', 'shrug', 'open_welcome', 'talk_active']);
const VISEMES = ['aa', 'ih', 'uu', 'ee', 'oh'];
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'little'];
const HAND_SHAPES = {
  relaxed: [0.16, 0.28, 0.34, 0.42, 0.48], open: [0.05, 0.06, 0.08, 0.10, 0.12],
  point: [0.45, 0.04, 0.78, 0.82, 0.85], fist: [0.55, 0.85, 0.90, 0.92, 0.92], shy_curl: [0.35, 0.52, 0.58, 0.65, 0.70],
};
const dampEuler = (b, v, r) => b && v && b.rotation.set(lerp(b.rotation.x, v[0], r), lerp(b.rotation.y, v[1], r), lerp(b.rotation.z, v[2], r));

export function createVrmAdapter(vrm) {
  const get = n => vrm.humanoid?.getNormalizedBoneNode(n) || null;
  const bones = Object.fromEntries(['hips', 'spine', 'neck', 'head', 'leftEye', 'rightEye', 'leftShoulder', 'rightShoulder', 'leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand'].map(n => [n, get(n)]));
  bones.chest = get('upperChest') || get('chest');
  const makeFingers = side => ({
    thumb: ['ThumbMetacarpal', 'ThumbProximal', 'ThumbDistal'].map(k => get(side + k)).filter(Boolean),
    ...Object.fromEntries(['Index', 'Middle', 'Ring', 'Little'].map(f => [f.toLowerCase(), ['Proximal', 'Intermediate', 'Distal'].map(k => get(side + f + k)).filter(Boolean)])),
  });
  const setExpr = (n, v) => { try { vrm.expressionManager?.setValue(n, clamp(v, 0, 1)); } catch {} };
  return {
    bones, restHips: bones.hips?.position.clone() || null,
    leftFingers: makeFingers('left'), rightFingers: makeFingers('right'),
    setVisemes: v => VISEMES.forEach(k => setExpr(k, v[k] || 0)),
    setExpressions: ({blink = 0, happy = 0, shy = 0, angry = 0, surprised = 0}) => {
      setExpr('blink', blink); setExpr('happy', happy); setExpr('relaxed', shy * 0.5); setExpr('angry', angry); setExpr('surprised', surprised);
    },
    updateExtra: dt => vrm.update(dt),
  };
}

function applyHandShape(fingers, isLeft, shape, rate) {
  const s = isLeft ? 1 : -1, curls = HAND_SHAPES[shape] || HAND_SHAPES.relaxed;
  FINGERS.forEach((key, i) => (fingers[key] || []).forEach((b, j) => {
    b.rotation.z = lerp(b.rotation.z, s * curls[i] * (key === 'thumb' ? 0.45 : j === 0 ? 0.65 : 0.85), rate);
    b.rotation.y = lerp(b.rotation.y, key === 'thumb' ? -s * curls[i] * 0.35 : 0, rate);
  }));
}

function computeArmPose(g, t, breath, energy) {
  const R = 1.18, off = R - 0.36;
  const p = {lSh: [0, 0, -0.03 - breath * 0.012], rSh: [0, 0, 0.03 + breath * 0.012], lUp: [0.04, -0.06, -R], rUp: [0.04, 0.06, R], lLo: [0, -0.18, 0.05], rLo: [0, 0.18, -0.05], lHd: [0, 0, 0], rHd: [0, 0, 0], lHand: 'relaxed', rHand: 'relaxed'};
  if (g === 'wave') {
    const w = Math.sin(t * 6.8);
    Object.assign(p, {rSh: [0, 0.1, -0.14], rUp: [0.08, 0.58, -0.66 + off], rLo: [0, 0.48, -1.16 - w * 0.24], rHd: [0, 0.25, -w * 0.18], rHand: 'open', lUp: [0.04, -0.12, -R + 0.08], lLo: [0, -0.26, 0.1]});
  } else if (g === 'shy_fidget') {
    const f = Math.sin(t * 2.8) * 0.08;
    Object.assign(p, {lSh: [0.05, -0.14, -0.06], rSh: [0.05, 0.14, 0.06], lUp: [0.18, -0.68, -R + 0.16], rUp: [0.18, 0.68, R - 0.16], lLo: [0, -1.26 + f, 0.42], rLo: [0, 1.26 + f, -0.42], lHd: [0, -0.28, 0.18], rHd: [0, 0.28, -0.18], lHand: 'shy_curl', rHand: 'shy_curl'});
  } else if (g === 'think_chin') {
    Object.assign(p, {rSh: [0.07, 0.15, -0.08], rUp: [0.24, 0.96, -0.32 + off], rLo: [0, 1.08, -1.38], rHd: [0.08, 0.25, -0.1], rHand: 'shy_curl', lSh: [0.05, -0.12, -0.04], lUp: [0.16, -0.68, -R + 0.2], lLo: [0, -1.45, 0.32], lHd: [0, -0.15, 0.12]});
  } else if (g === 'hands_on_hips') {
    Object.assign(p, {lSh: [0, 0.04, 0.04], rSh: [0, -0.04, -0.04], lUp: [0, 0.18, -R + 0.24], rUp: [0, -0.18, R - 0.24], lLo: [0, -0.32, -1.68], rLo: [0, 0.32, 1.68], lHd: [0, -0.25, 0.55], rHd: [0, 0.25, -0.55], lHand: 'fist', rHand: 'fist'});
  } else if (g === 'cover_mouth') {
    Object.assign(p, {rSh: [0.08, 0.17, -0.12], rUp: [0.25, 1, -0.48 + off], rLo: [0, 1.12, -1.48], rHd: [0.12, 0.24, -0.06], lUp: [0.1, -0.35, -R + 0.12], lLo: [0, -0.64, 0.22]});
  } else if (g === 'shrug') {
    Object.assign(p, {lSh: [0.02, -0.08, 0.14], rSh: [0.02, 0.08, -0.14], lUp: [0.12, -0.76, -R + 0.3], rUp: [0.12, 0.76, R - 0.3], lLo: [0, -0.58, 1.18], rLo: [0, 0.58, -1.18], lHd: [0, -0.25, 0.18], rHd: [0, 0.25, -0.18], lHand: 'open', rHand: 'open'});
  } else if (g === 'open_welcome') {
    Object.assign(p, {lUp: [0.1, -0.35, -R + 0.28], rUp: [0.1, 0.35, R - 0.28], lLo: [0, -0.78, 0.25], rLo: [0, 0.78, -0.25], lHd: [-0.15, 0.25, 0.15], rHd: [-0.15, -0.25, -0.15], lHand: 'open', rHand: 'open'});
  } else if (g === 'talk_active') {
    const bR = Math.sin(t * 3.1) * 0.5 + 0.5, bL = Math.sin(t * 2.4 + 1.7) * 0.5 + 0.5;
    Object.assign(p, {rUp: [0.1, 0.32 + bR * 0.18 * energy, R - 0.2 - bR * 0.12 * energy], rLo: [0, 0.78 + bR * 0.26 * energy, -0.36 - bR * 0.16 * energy], rHd: [0, 0.18, Math.sin(t * 4.2) * 0.15], lUp: [0.08, -0.24 - bL * 0.14 * energy, -R + 0.14 + bL * 0.08 * energy], lLo: [0, -0.58 - bL * 0.18 * energy, 0.24 + bL * 0.12 * energy], lHd: [0, -0.15, Math.cos(t * 3.6) * 0.12], rHand: bR > 0.5 ? 'open' : 'relaxed'});
  } else {
    p.lUp[1] += Math.sin(t * 1.1) * 0.025; p.rUp[1] += Math.cos(t * 1.05) * 0.025;
    p.lLo[1] -= Math.sin(t * 1.4 + 0.8) * 0.03; p.rLo[1] += Math.cos(t * 1.35 + 0.3) * 0.03;
  }
  return p;
}

export function createHumanoidRigController() {
  let adapter = null, px = 0, py = 0, speaking = false, blinkVal = 0;
  const stepBlink = createBlinker(0.21, 0.45), zeroV = () => ({aa: 0, ih: 0, uu: 0, ee: 0, oh: 0});
  const target = {emotion: 'neutral', gesture: 'idle', headYaw: 0, headPitch: 0, headTilt: 0, gazeX: 0, gazeY: 0, blush: 0, bodyLean: 0, bounce: 0, happy: 0, handEnergy: 0.45};
  const smooth = {...target};
  let visemeTarget = zeroV(), visemeSmooth = zeroV();

  return {
    setAdapter(next) { adapter = next; },
    setPointer(x, y) { px = x; py = y; },
    setSpeechState(isSpeaking, visemes = null) { speaking = isSpeaking; visemeTarget = visemes || (isSpeaking ? visemeTarget : zeroV()); },
    applyCues(emotion, cues = {}) {
      const g = GESTURES.has(cues.gesture) ? cues.gesture : 'idle', em = emotion || 'neutral';
      Object.assign(target, {
        emotion: em, gesture: g, headYaw: cues.head_yaw ?? 0, headPitch: cues.head_pitch ?? 0, headTilt: cues.head_tilt ?? 0,
        gazeX: cues.gaze_x ?? 0, gazeY: cues.gaze_y ?? 0, blush: cues.blush ?? 0, bodyLean: cues.body_lean ?? 0, bounce: cues.bounce ?? 0,
        happy: em === 'happy' ? 0.9 : em === 'tender' || em === 'shy' ? 0.45 : 0, handEnergy: cues.hand_energy ?? (g === 'idle' ? 0.5 : 0.75),
      });
    },
    resetGaze() { target.gazeX = target.gazeY = 0; target.headYaw *= 0.35; },
    relaxToIdle() { Object.assign(target, {gesture: 'idle', headYaw: 0, headPitch: 0, headTilt: 0, gazeX: 0, gazeY: 0, bodyLean: 0, bounce: 0, blush: target.blush * 0.25, happy: target.happy * 0.3, emotion: 'neutral'}); },
    getState: () => ({...smooth, emotion: target.emotion, gesture: target.gesture, blink: blinkVal}),
    getTelemetry: () => ({
      emotion: target.emotion, gesture: target.gesture,
      headTilt: Math.round(smooth.headTilt), headYaw: Math.round(smooth.headYaw), blush: Math.round(smooth.blush * 100),
      gazeLabel: Math.abs(smooth.gazeX) > 0.35 ? (smooth.gazeX < 0 ? '向左撇开' : '向右撇开') : '直视用户',
    }),
    update(dt, t, driveVrm = true) {
      const r = 1 - Math.exp(-dt * 6.5), isVrm = driveVrm && Boolean(adapter);
      smooth.headYaw = lerp(smooth.headYaw, target.headYaw + px * (isVrm ? 6 : 4.5), r);
      smooth.headPitch = lerp(smooth.headPitch, target.headPitch + py * (isVrm ? 4 : 3), r);
      smooth.headTilt = lerp(smooth.headTilt, target.headTilt, r);
      smooth.gazeX = lerp(smooth.gazeX, target.gazeX + px * (isVrm ? 0.2 : 0.15), r);
      smooth.gazeY = lerp(smooth.gazeY, target.gazeY + py * (isVrm ? 0.15 : 0.12), r);
      smooth.blush = lerp(smooth.blush, target.blush, 1 - Math.exp(-dt * 3.8));
      smooth.happy = lerp(smooth.happy, target.happy, 1 - Math.exp(-dt * 5));
      smooth.bodyLean = lerp(smooth.bodyLean, target.bodyLean, r);
      smooth.bounce = lerp(smooth.bounce, target.bounce, r);
      blinkVal = stepBlink(dt);
      if (!isVrm) return;

      const breath = Math.sin(t * 1.85), sway = Math.sin(t * 0.72), b = adapter.bones;
      if (b.hips && adapter.restHips) {
        b.hips.position.set(adapter.restHips.x + sway * 0.0048, adapter.restHips.y + Math.abs(Math.sin(t * 7.2)) * 0.01 * smooth.bounce, adapter.restHips.z);
        dampEuler(b.hips, [0, sway * 0.04, sway * 0.025], r);
      }
      const lean = smooth.bodyLean * 0.16;
      dampEuler(b.spine, [lean * 0.55 + breath * 0.015, sway * 0.03, -sway * 0.02], r);
      dampEuler(b.chest, [lean * 0.45 + breath * 0.025, -sway * 0.02, 0], r);
      const yaw = degToRad(smooth.headYaw), pitch = degToRad(-smooth.headPitch), tilt = degToRad(-smooth.headTilt);
      dampEuler(b.neck, [pitch * 0.42, yaw * 0.42, tilt * 0.35], r);
      dampEuler(b.head, [pitch * 0.58 + breath * 0.012, yaw * 0.58, tilt * 0.65], r);
      const er = 1 - Math.exp(-dt * 14), eyeRot = [clamp(-smooth.gazeY * 0.14, -0.16, 0.16), clamp(smooth.gazeX * 0.18, -0.22, 0.22), 0];
      dampEuler(b.leftEye, eyeRot, er); dampEuler(b.rightEye, eyeRot, er);

      const p = computeArmPose(target.gesture === 'idle' && speaking ? 'talk_active' : target.gesture, t, breath, smooth.handEnergy);
      const ar = 1 - Math.exp(-dt * 5.8), fr = 1 - Math.exp(-dt * 8.5);
      [['leftShoulder', p.lSh], ['rightShoulder', p.rSh], ['leftUpperArm', p.lUp], ['rightUpperArm', p.rUp], ['leftLowerArm', p.lLo], ['rightLowerArm', p.rLo], ['leftHand', p.lHd], ['rightHand', p.rHd]]
        .forEach(([k, v]) => dampEuler(b[k], v, ar));
      applyHandShape(adapter.leftFingers, true, p.lHand, fr);
      applyHandShape(adapter.rightFingers, false, p.rHand, fr);

      adapter.setExpressions({blink: blinkVal, happy: target.emotion === 'happy' ? 0.9 : target.emotion === 'tender' ? 0.5 : 0, shy: target.emotion === 'shy' ? Math.max(0.6, smooth.blush) : 0, angry: target.emotion === 'annoyed' ? 0.85 : 0, surprised: target.emotion === 'surprised' ? 0.85 : 0});
      const lr = 1 - Math.exp(-dt * 18);
      VISEMES.forEach(k => { visemeSmooth[k] = lerp(visemeSmooth[k], visemeTarget[k] || 0, lr); });
      adapter.setVisemes(visemeSmooth);
      adapter.updateExtra(dt);
    },
  };
}
