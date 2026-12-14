import {createBlinker} from './stage-utils.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

class Spring {
  constructor(k, c) { this.k = k; this.c = c; this.x = 0; this.v = 0; }
  step(dt, goal = 0, impulse = 0) {
    this.v = clamp(this.v + (-this.k * (this.x - goal) - this.c * this.v + impulse) * dt, -12, 12);
    this.x = clamp(this.x + this.v * dt, -2.5, 2.5);
    return this.x;
  }
}

const PRESETS = {
  neutral:   {headX: 0, headY: 0, headZ: 0, eyeL: 1, eyeR: 1, eyeX: 0, eyeY: 0, browY: 0, mouthOpen: 0, smile: 0.15, blush: 0.08},
  happy:     {headX: 0.08, headY: 0.08, headZ: 0.18, eyeL: 0.88, eyeR: 0.88, eyeX: 0, eyeY: 0.04, browY: 0.25, mouthOpen: 0.18, smile: 0.9, blush: 0.35},
  reply:     {headX: 0.05, headY: 0.04, headZ: 0.10, eyeL: 1, eyeR: 1, eyeX: 0, eyeY: 0, browY: 0.1, mouthOpen: 0, smile: 0.45, blush: 0.16},
  thinking:  {headX: -0.18, headY: 0.16, headZ: -0.22, eyeL: 0.92, eyeR: 0.92, eyeX: 0.55, eyeY: 0.35, browY: 0.15, mouthOpen: 0, smile: -0.1, blush: 0.05},
  concerned: {headX: -0.06, headY: -0.14, headZ: -0.18, eyeL: 0.88, eyeR: 0.88, eyeX: 0, eyeY: -0.15, browY: -0.35, mouthOpen: 0, smile: -0.35, blush: 0.1},
  tsundere:  {headX: 0.42, headY: 0.10, headZ: -0.22, eyeL: 0.88, eyeR: 0.88, eyeX: -0.68, eyeY: 0.08, browY: -0.70, mouthOpen: 0.06, smile: -0.60, blush: 0.58},
  shy:       {headX: -0.22, headY: -0.22, headZ: 0.32, eyeL: 0.82, eyeR: 0.82, eyeX: -0.58, eyeY: -0.25, browY: 0.22, mouthOpen: 0.05, smile: 0.38, blush: 0.95},
  wink:      {headX: 0.16, headY: 0.06, headZ: 0.26, eyeL: 1, eyeR: 0, eyeX: 0.15, eyeY: 0.05, browY: 0.25, mouthOpen: 0.16, smile: 0.85, blush: 0.36},
  surprised: {headX: 0, headY: 0.20, headZ: -0.08, eyeL: 1, eyeR: 1, eyeX: 0, eyeY: 0.10, browY: 0.95, mouthOpen: 0.72, smile: -0.05, blush: 0.25},
};

const CAM = {
  portrait: {x: 0.0, y: 0.248, zoom: 2.16},
  full:     {x: 0.0, y: -0.010, zoom: 0.96},
};

const BG_VS = `#version 300 es
in vec2 aPos; out vec2 vUv;
void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const BG_FS = `#version 300 es
precision highp float;
in vec2 vUv; uniform vec2 uMouse; uniform vec3 uCam; uniform float uViewAspect; uniform vec2 uShadow; // (centerX, jumpNorm)
out vec4 fragColor;
void main() {
  vec3 topC = vec3(0.118, 0.129, 0.173), midC = vec3(0.155, 0.165, 0.215), botC = vec3(0.102, 0.112, 0.155);
  vec3 col = vUv.y > 0.5 ? mix(midC, topC, (vUv.y - 0.5) * 2.0) : mix(botC, midC, vUv.y * 2.0);
  vec2 gc = vec2(0.50 + uMouse.x * 0.05, 0.58 + uMouse.y * 0.04);
  col += vec3(0.055, 0.062, 0.110) * exp(-dot(vUv - gc, vUv - gc) * 2.8);
  float vig = smoothstep(1.22, 0.25, length((vUv - 0.5) * vec2(1.2, 1.05)));
  col *= mix(0.86, 1.0, vig);
  // Soft grounded floor contact shadow beneath loafers (scales & fades as character jumps)
  vec2 ndc = vUv * 2.0 - 1.0;
  vec2 wp = vec2(ndc.x * 0.5 * uViewAspect, ndc.y * 0.5) / max(0.001, uCam.z) + uCam.xy;
  float j = clamp(uShadow.y, 0.0, 1.0);
  vec2 sd = (wp - vec2(uShadow.x, -0.476)) / vec2(0.118 * (1.0 + j * 0.36), 0.016 * (1.0 + j * 0.28));
  float sh = exp(-dot(sd, sd) * 2.1) * mix(0.42, 0.12, j);
  col *= 1.0 - sh;
  fragColor = vec4(col, 1.0);
}`;

const MESH_VS = `#version 300 es
in vec2 aPos; in vec2 aUv;
uniform vec3 uCam; uniform float uViewAspect;
out vec2 vUv;
void main() {
  vUv = aUv;
  vec2 p = (aPos - uCam.xy) * uCam.z;
  gl_Position = vec4((p.x / uViewAspect) * 2.0, p.y * 2.0, 0.0, 1.0);
}`;

const MESH_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex, uClosedTex;
uniform int uLayerKind; // 0=normal part, 1=torso, 2=face
uniform float uShade, uBodyTurn, uHeadX, uBlush, uMouthOpen, uMouthRound, uMouthSpread, uEyeCloseL, uEyeCloseR, uSmile;
uniform vec4 uLeftEye, uRightEye, uMouth, uLeftCheek, uRightCheek;
out vec4 fragColor;

void main() {
  vec4 col = texture(uTex, vUv);
  if (col.a < 0.015) discard;

  col.rgb *= uShade;

  if (uLayerKind == 1 && abs(uBodyTurn) > 0.02) {
    // Subtle directional lighting across torso during 3/4 turn
    float farSide = smoothstep(0.42, 0.88, uBodyTurn > 0.0 ? vUv.x : (1.0 - vUv.x));
    float nearSide = smoothstep(0.42, 0.14, uBodyTurn > 0.0 ? vUv.x : (1.0 - vUv.x));
    col.rgb *= 1.0 - farSide * abs(uBodyTurn) * 0.11 + nearSide * abs(uBodyTurn) * 0.03;
  } else if (uLayerKind == 2) {
    // Subtle spherical directional shading on the receding cheek during 3D head turn
    if (abs(uHeadX) > 0.02) {
      float farCheek = smoothstep(0.45, 0.92, uHeadX > 0.0 ? vUv.x : (1.0 - vUv.x));
      col.rgb *= 1.0 - farCheek * abs(uHeadX) * 0.085;
    }
    // Pixel-aligned artist-drawn Genshin closed-eye blend per eye (crisp anime snap)
    if (uEyeCloseL > 0.02 || uEyeCloseR > 0.02) {
      vec4 closed = texture(uClosedTex, vUv);
      for (int i = 0; i < 2; i++) {
        vec4 e = i == 0 ? uLeftEye : uRightEye;
        float cl = i == 0 ? uEyeCloseL : uEyeCloseR;
        if (cl > 0.02) {
          vec2 d = (vUv - e.xy) / (e.zw * vec2(1.50, 1.56));
          float mask = smoothstep(1.18, 0.72, length(d));
          col.rgb = mix(col.rgb, closed.rgb, mask * smoothstep(0.28, 0.46, cl));
        }
      }
    }
    // Soft anime cheek blush
    if (uBlush > 0.01) {
      vec2 cL = (vUv - uLeftCheek.xy) / uLeftCheek.zw;
      vec2 cR = (vUv - uRightCheek.xy) / uRightCheek.zw;
      float b = (exp(-dot(cL, cL) * 1.4) + exp(-dot(cR, cR) * 1.4)) * uBlush;
      float skin = smoothstep(0.02, 0.12, col.r - col.b) * smoothstep(0.45, 0.72, col.r);
      col.rgb = mix(col.rgb, vec3(0.99, 0.50, 0.58), clamp(b * 0.44 * skin, 0.0, 0.52));
    }
    // Genshin-style cel-shaded anime open mouth cavity
    if (uMouthOpen > 0.03) {
      vec2 m = uMouth.xy;
      float hw = uMouth.z * mix(0.62, 0.84, uMouthOpen) * (1.0 - uMouthRound * 0.22 + uMouthSpread * 0.16);
      float hh = uMouth.w * uMouthOpen * (1.0 + uMouthRound * 0.15 - uMouthSpread * 0.18);
      vec2 md = vUv - vec2(m.x, m.y + hh * 0.16);
      float nx = md.x / max(0.001, hw);
      if (abs(nx) < 1.08) {
        float arch = cos(clamp(nx, -1.0, 1.0) * 1.5707963);
        float topY = -hh * 0.34 * pow(max(0.0, arch), 0.75);
        float botY = hh * 1.02 * pow(max(0.0, arch), 0.58);
        float distTop = md.y - topY, distBot = botY - md.y;
        float inside = smoothstep(-0.004, 0.005, distTop) * smoothstep(-0.004, 0.005, distBot) * smoothstep(1.02, 0.80, abs(nx)) * smoothstep(0.03, 0.12, uMouthOpen);
        float border = smoothstep(-0.009, 0.002, distTop) * smoothstep(-0.009, 0.002, distBot) * smoothstep(1.08, 0.86, abs(nx)) * (1.0 - inside) * smoothstep(0.04, 0.14, uMouthOpen);
        float t = clamp(distTop / max(0.001, botY - topY), 0.0, 1.0);
        vec3 cav = mix(vec3(0.42, 0.18, 0.23), vec3(0.68, 0.32, 0.37), smoothstep(0.15, 0.85, t));
        float tongue = smoothstep(0.45, 0.90, t) * smoothstep(0.82, 0.15, abs(nx));
        cav = mix(cav, vec3(0.92, 0.56, 0.59), tongue * 0.72);
        float teeth = smoothstep(0.02, 0.12, t) * (1.0 - smoothstep(0.20, 0.30, t)) * smoothstep(0.75, 0.20, abs(nx)) * smoothstep(0.28, 0.62, uMouthOpen);
        cav = mix(cav, vec3(0.99, 0.97, 0.96), teeth * 0.85);
        col.rgb = mix(col.rgb, vec3(0.32, 0.18, 0.20), border * 0.75);
        col.rgb = mix(col.rgb, cav, inside * 0.95);
      }
    }
  }
  fragColor = col;
}`;

const WIRE_VS = `#version 300 es
in vec2 aPos; uniform vec3 uCam; uniform float uViewAspect;
void main(){ vec2 p = (aPos - uCam.xy) * uCam.z; gl_Position = vec4((p.x / uViewAspect) * 2.0, p.y * 2.0, 0.0, 1.0); }`;
const WIRE_FS = `#version 300 es
precision highp float; uniform vec3 uColor; out vec4 fragColor;
void main(){ fragColor = vec4(uColor, 0.45); }`;

// 100% continuous 60fps skeletal joint animation curves (zero texture swaps!)
function sampleMotion(name, mt) {
  const m = {
    jumpY: 0, crouch: 0, bodyTurn: 0, skirtFlare: 0, wind: 0,
    armR: 0, armL: 0, // shoulder angles (positive = raise outward!)
    hipR: 0, hipL: 0, kneeR: 0, kneeL: 0, // 2-bone leg joint angles (kneeL > 0 = hook left calf backward!)
    bodyX: 0, bodyZ: 0, headX: 0, headY: 0, headZ: 0,
    eyeX: 0, eyeY: 0, smile: 0, blush: 0, mouthOpen: 0, zoomAdd: 0,
  };
  if (!name || name === 'idle') return m;

  if (name === 'jump') {
    // Continuous squash-and-stretch jump: 2-bone crouch -> buoyant airborne jump w/ raised arms & tucked knees -> cushioned landing
    const cyc = mt % 1.60;
    if (cyc < 0.28) {
      const u = cyc / 0.28;
      const dip = Math.sin(u * Math.PI);
      m.crouch = dip * 0.95;
      m.jumpY = -dip * 0.018;
      m.armR = -dip * 0.14;
      m.armL = -dip * 0.14;
      m.hipR = -dip * 0.06;
      m.hipL = dip * 0.06;
      m.kneeR = dip * 0.10;
      m.kneeL = dip * 0.10;
      m.headY = -dip * 0.28;
      m.skirtFlare = dip * 0.22;
    } else if (cyc < 1.08) {
      const u = (cyc - 0.28) / 0.80;
      const arc = Math.sin(u * Math.PI);
      const hang = Math.pow(arc, 0.84);
      m.jumpY = hang * 0.082;
      m.zoomAdd = -hang * 0.06;
      m.armR = hang * 0.46;
      m.armL = hang * 0.46;
      m.hipL = hang * 0.08;
      m.kneeL = hang * 0.86;
      m.hipR = -hang * 0.04;
      m.kneeR = hang * 0.36;
      m.skirtFlare = hang * 0.95;
      m.headY = hang * 0.30;
      m.headZ = hang * 0.20;
      m.bodyZ = -hang * 0.14;
      m.smile = hang * 0.90;
      m.mouthOpen = hang * 0.30;
      m.blush = hang * 0.28;
    } else if (cyc < 1.38) {
      const u = (cyc - 1.08) / 0.30;
      const land = Math.sin(u * Math.PI);
      m.crouch = land * 0.65;
      m.jumpY = -land * 0.012;
      m.armR = -land * 0.08;
      m.armL = -land * 0.08;
      m.skirtFlare = land * 0.38;
      m.headY = -land * 0.18;
    }
  } else if (name === 'turn') {
    // 100% continuous 2.5D layered parallax 3/4 turn: body AND head turn together with natural lag & playful eye glance!
    const phase = Math.sin(mt * 1.15 + 0.85);
    const hold = Math.tanh(phase * 2.2);
    const headPhase = Math.sin(mt * 1.15 + 0.65); // slight natural human follow-through lag behind torso
    const headHold = Math.tanh(headPhase * 2.2);
    const vel = Math.cos(mt * 1.15 + 0.85);
    m.bodyTurn = hold; // [-1, +1] pure occlusion parallax (1.0x proportions)
    m.bodyZ = -hold * 0.18;
    m.bodyX = hold * 0.24;
    // Near arm lifts gracefully outward, far arm tucks naturally behind torso
    m.armR = hold > 0 ? (0.14 + hold * 0.24) : (0.14 + hold * 0.16);
    m.armL = hold < 0 ? (0.14 - hold * 0.24) : (0.14 - hold * 0.16);
    m.hipR = hold * 0.04;
    m.hipL = hold * 0.04;
    // Head clearly turns WITH the body (full 3/4 spherical yaw!) while golden eyes playfully glance back at camera
    m.headX = headHold * 1.05;
    m.headY = Math.abs(headHold) * 0.08;
    m.headZ = -headHold * 0.20;
    m.eyeX = -headHold * 0.55;
    m.skirtFlare = Math.abs(hold) * 0.36;
    m.wind = -vel * 0.85 - hold * 0.20;
    m.smile = 0.62;
    m.blush = 0.28;
  } else if (name === 'leg_hook') {
    // 100% continuous 2-bone knee-joint back-hook pose (rounded front knee cap + rotating/foreshortening rear calf & sock!)
    const env = smoothstep(0, 0.45, mt);
    const sway = Math.sin(mt * 2.1);
    m.hipL = env * (0.09 + sway * 0.015);
    m.kneeL = env * (0.94 + sway * 0.06);
    m.armR = env * (0.30 + sway * 0.05);
    m.armL = env * (0.22 - sway * 0.04);
    m.bodyX = env * (-0.22 + sway * 0.05);
    m.bodyZ = env * (-0.22 + sway * 0.04);
    m.bodyTurn = env * -0.22;
    m.skirtFlare = env * 0.30;
    m.headZ = env * (0.36 - sway * 0.05);
    m.headX = env * 0.20;
    m.headY = env * 0.08;
    m.eyeX = env * 0.18;
    m.smile = env * 0.85;
    m.blush = env * 0.38;
    m.mouthOpen = env * 0.14;
  } else if (name === 'breeze') {
    const gust = 0.82 + 0.34 * Math.sin(mt * 1.8) + 0.18 * Math.sin(mt * 4.1);
    m.wind = gust;
    m.skirtFlare = 0.32 + 0.26 * gust;
    m.armR = 0.10 + 0.06 * Math.sin(mt * 1.6);
    m.armL = 0.14 + 0.07 * Math.sin(mt * 1.6 + 0.5);
    m.bodyZ = 0.14 * Math.sin(mt * 1.3);
    m.headZ = 0.22 + 0.08 * Math.sin(mt * 1.8);
    m.headX = -0.18;
    m.smile = 0.48;
    m.blush = 0.24;
  } else if (name === 'tilt_pose') {
    const env = smoothstep(0, 0.40, mt);
    const breathe = Math.sin(mt * 1.7);
    m.bodyZ = env * (-0.26 + breathe * 0.04);
    m.bodyTurn = env * 0.25;
    m.armR = env * (0.14 + breathe * 0.03);
    m.armL = env * (0.08 - breathe * 0.03);
    m.headZ = env * (0.58 + breathe * 0.06);
    m.headX = env * -0.20;
    m.headY = env * -0.08;
    m.eyeX = env * 0.22;
    m.eyeY = env * 0.10;
    m.zoomAdd = env * 0.18;
    m.smile = env * 0.82;
    m.blush = env * 0.50;
  } else if (name === 'idol_sway') {
    // Rhythmic continuous sway with alternating 2-bone knee hooks & swinging independent arms!
    const s = Math.sin(mt * 2.6 + 0.5), c = Math.cos(mt * 2.6 + 0.5);
    m.bodyX = s * 0.40;
    m.bodyZ = s * 0.30;
    m.bodyTurn = s * 0.42;
    m.jumpY = Math.abs(c) * 0.024;
    m.armR = 0.20 + Math.max(0, s) * 0.28 + Math.max(0, -s) * 0.08;
    m.armL = 0.20 + Math.max(0, -s) * 0.28 + Math.max(0, s) * 0.08;
    m.kneeL = Math.max(0, -s) * 0.72;
    m.hipL = Math.max(0, -s) * 0.07;
    m.kneeR = Math.max(0, s) * 0.58;
    m.hipR = -Math.max(0, s) * 0.06;
    m.skirtFlare = 0.24 + Math.abs(s) * 0.34;
    m.headZ = -s * 0.34;
    m.headX = -s * 0.26;
    m.smile = 0.78;
    m.blush = 0.34;
  }
  return m;
}

export function createLive2DStage(mount) {
  const canvas = document.createElement('canvas');
  canvas.className = 'live2d-canvas';
  canvas.hidden = true;
  mount.appendChild(canvas);

  const gl = canvas.getContext('webgl2', {alpha: false, antialias: true, premultipliedAlpha: false, powerPreference: 'high-performance'});
  if (!gl) throw new Error('WebGL2 unavailable');

  const compile = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = (vs, fs) => {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  };

  const bgProg = prog(BG_VS, BG_FS);
  const meshProg = prog(MESH_VS, MESH_FS);
  const wireProg = prog(WIRE_VS, WIRE_FS);

  const bgVao = gl.createVertexArray();
  gl.bindVertexArray(bgVao);
  const bgVbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, bgVbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const bgLoc = gl.getAttribLocation(bgProg, 'aPos');
  gl.enableVertexAttribArray(bgLoc); gl.vertexAttribPointer(bgLoc, 2, gl.FLOAT, false, 0, 0);

  const uBgMouse = gl.getUniformLocation(bgProg, 'uMouse');
  const uBgCam = gl.getUniformLocation(bgProg, 'uCam');
  const uBgAspect = gl.getUniformLocation(bgProg, 'uViewAspect');
  const uBgShadow = gl.getUniformLocation(bgProg, 'uShadow');
  const uMesh = Object.fromEntries(['uCam', 'uViewAspect', 'uTex', 'uClosedTex', 'uLayerKind', 'uShade', 'uBodyTurn', 'uHeadX', 'uBlush', 'uMouthOpen', 'uMouthRound', 'uMouthSpread', 'uEyeCloseL', 'uEyeCloseR', 'uSmile', 'uLeftEye', 'uRightEye', 'uMouth', 'uLeftCheek', 'uRightCheek'].map(n => [n, gl.getUniformLocation(meshProg, n)]));
  const uWireCam = gl.getUniformLocation(wireProg, 'uCam');
  const uWireAspect = gl.getUniformLocation(wireProg, 'uViewAspect');
  const uWireColor = gl.getUniformLocation(wireProg, 'uColor');

  let manifest = null, charAspect = 9 / 16, layers = [], readyPromise = null;
  let active = false, showMesh = false, rafId = 0, view = 'portrait', zoomFactor = 1;
  let previewExpr = null, dialogueExpr = 'neutral', activeMotion = 'idle', motionT = 0;
  const cam = {...CAM.portrait}, camGoal = {...CAM.portrait};
  const ptr = {x: 0, y: 0, tx: 0, ty: 0, dragging: false, lx: 0, ly: 0};
  const state = {...PRESETS.neutral}, target = {...PRESETS.neutral};
  const motionSmooth = sampleMotion('idle', 0);
  const speech = {open: 0, round: 0, spread: 0};
  const stepBlink = createBlinker(0.20, 0.42);
  const springs = {
    frontX: new Spring(135, 10.5), frontY: new Spring(150, 11.5),
    backLX: new Spring(72, 7.2), backRX: new Spring(78, 7.6), backY: new Spring(95, 9),
    chestY: new Spring(165, 10), skirtX: new Spring(58, 6.2),
  };

  function createTex(img) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    return tex;
  }

  function buildLayer(def, img) {
    const {cols, rows, bounds: [x0, y0, x1, y1]} = def;
    const vCount = (cols + 1) * (rows + 1);
    const baseNx = new Float32Array(vCount), baseNy = new Float32Array(vCount);
    const baseUv = new Float32Array(vCount * 2), posArr = new Float32Array(vCount * 2), uvArr = new Float32Array(vCount * 2);
    let p = 0;
    for (let r = 0; r <= rows; r++) {
      const v = r / rows, ny = lerp(y0, y1, v);
      for (let c = 0; c <= cols; c++) {
        const u = c / cols, nx = lerp(x0, x1, u);
        baseNx[p] = nx; baseNy[p] = ny;
        baseUv[p * 2] = uvArr[p * 2] = u; baseUv[p * 2 + 1] = uvArr[p * 2 + 1] = v;
        posArr[p * 2] = (nx - 0.5) * charAspect; posArr[p * 2 + 1] = 0.5 - ny;
        p++;
      }
    }
    const tri = [], wire = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1;
        tri.push(a, d, b, b, d, e);
        wire.push(a, b, a, d, b, d);
        if (r === rows - 1) wire.push(d, e);
        if (c === cols - 1) wire.push(b, e);
      }
    }
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const posBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, posBuf); gl.bufferData(gl.ARRAY_BUFFER, posArr, gl.DYNAMIC_DRAW);
    const pl = gl.getAttribLocation(meshProg, 'aPos'); gl.enableVertexAttribArray(pl); gl.vertexAttribPointer(pl, 2, gl.FLOAT, false, 0, 0);
    const uvBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf); gl.bufferData(gl.ARRAY_BUFFER, uvArr, gl.DYNAMIC_DRAW);
    const ul = gl.getAttribLocation(meshProg, 'aUv'); gl.enableVertexAttribArray(ul); gl.vertexAttribPointer(ul, 2, gl.FLOAT, false, 0, 0);
    const te = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, te); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(tri), gl.STATIC_DRAW);

    const wireVao = gl.createVertexArray(); gl.bindVertexArray(wireVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    const wl = gl.getAttribLocation(wireProg, 'aPos'); gl.enableVertexAttribArray(wl); gl.vertexAttribPointer(wl, 2, gl.FLOAT, false, 0, 0);
    const we = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, we); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(wire), gl.STATIC_DRAW);

    return {...def, tex: createTex(img), vCount, baseNx, baseNy, baseUv, posArr, uvArr, vao, posBuf, uvBuf, triCount: tri.length, wireVao, wireCount: wire.length};
  }

  // Rotate (nx, ny) around pivot (px, py) in aspect-corrected 2D space
  function rotPt(nx, ny, px, py, ang) {
    const dx = (nx - px) * charAspect, dy = ny - py;
    const c = Math.cos(ang), s = Math.sin(ang);
    return [px + (dx * c - dy * s) / charAspect, py + (dx * s + dy * c)];
  }

  // Compute shared skeletal transforms for the current frame so EVERY child part locks sub-pixel to its parent joint!
  function computeRig(st, t) {
    const pv = manifest.pivots;
    const [hxP, hyP] = pv.head, [bxP, byP] = pv.body;
    const bodyAngle = st.bodyZ * 0.075;
    const headAngle = st.headZ * 0.20 + bodyAngle * 0.55;
    const cB = Math.cos(bodyAngle), sB = Math.sin(bodyAngle);
    const cH = Math.cos(headAngle), sH = Math.sin(headAngle);
    const breath = Math.sin(t * 1.9) * 0.55;
    // Zero horizontal scaling on body during turn (100% true-to-art proportions; 3D turn comes purely from occlusion parallax!)
    const turnShiftX = st.bodyTurn * 0.010;

    // Shared root body transform (crouch + breath + parallax shift + sway + jump, strictly scale=1.0!)
    const applyRoot = (nx, ny, includeTurn = true) => {
      const upper = smoothstep(0.84, 0.18, ny);
      const crouchW = smoothstep(0.76, 0.22, ny);
      ny += st.crouch * 0.022 * crouchW - breath * 0.0034 * smoothstep(0.38, 0.21, ny);
      if (includeTurn && Math.abs(st.bodyTurn) > 0.001) {
        const tw = smoothstep(0.92, 0.20, ny);
        nx += turnShiftX * tw;
      }
      const dx = (nx - bxP) * charAspect, dy = ny - byP;
      return [
        bxP + (dx * cB - dy * sB) / charAspect + st.bodyX * 0.024 * upper,
        byP + (dx * sB + dy * cB) - st.jumpY,
      ];
    };

    // Exact transformed head pivot (matches torso neck top to the sub-pixel!)
    const [headX, headY] = applyRoot(hxP, hyP, true);
    const headBodyDx = headX - hxP, headBodyDy = headY - hyP;
    const skullDx = st.headX * 0.011, skullDy = -st.headY * 0.0025;

    // Exact transformed shoulder joints (arms attach cleanly behind torso!)
    const [shRX, shRY] = applyRoot(pv.shoulderR[0], pv.shoulderR[1], true);
    const [shLX, shLY] = applyRoot(pv.shoulderL[0], pv.shoulderL[1], true);

    // Exact transformed hip & knee joints (2-bone hierarchical FK for both legs!)
    const hipRStaggerX = st.bodyTurn * 0.008, hipLStaggerX = st.bodyTurn * 0.008;
    const [hipRX, hipRY] = applyRoot(pv.hipR[0] + hipRStaggerX, pv.hipR[1], true);
    const [hipLX, hipLY] = applyRoot(pv.hipL[0] + hipLStaggerX, pv.hipL[1], true);

    // Knees follow hip rotation in pre-root space, then inherit exact root transform!
    const [kRPreX, kRPreY] = rotPt(pv.kneeR[0], pv.kneeR[1], pv.hipR[0], pv.hipR[1], st.hipR);
    const [kLPreX, kLPreY] = rotPt(pv.kneeL[0], pv.kneeL[1], pv.hipL[0], pv.hipL[1], st.hipL);
    const [kneeRX, kneeRY] = applyRoot(kRPreX + hipRStaggerX, kRPreY, true);
    const [kneeLX, kneeLY] = applyRoot(kLPreX + hipLStaggerX, kLPreY, true);

    return {
      pv, hxP, hyP, bxP, byP, bodyAngle, headAngle, cB, sB, cH, sH, breath,
      turnShiftX, applyRoot, headBodyDx, headBodyDy, skullDx, skullDy,
      shRX, shRY, shLX, shLY, hipRX, hipRY, hipLX, hipLY, kneeRX, kneeRY, kneeLX, kneeLY,
    };
  }

  function deformLayer(layer, st, rig, t) {
    const {vCount, baseNx, baseNy, baseUv, posArr, uvArr, id} = layer;
    const {pv, hxP, hyP, bodyAngle, headAngle, cH, sH, breath, applyRoot, headBodyDx, headBodyDy, skullDx, skullDy} = rig;
    const lm = manifest.faceLandmarks;
    const faceH = layer.bounds[3] - layer.bounds[1];

    if (id === 'torso') {
      for (let i = 0; i < vCount; i++) {
        const u = baseUv[i * 2], v = baseUv[i * 2 + 1];
        let nx = baseNx[i], ny = baseNy[i];
        const chest = Math.exp(-(((ny - 0.295) / 0.085) ** 2)) * Math.exp(-(((nx - 0.5) / 0.14) ** 2));
        // Clean bell-skirt hem mask on torso.png (waist at v≈0.35, hem at v=1.0)
        const skirt = smoothstep(0.35, 0.98, v);

        // Smooth organic breathing, chest bounce & skirt hem flare
        ny += st.chestY * 0.006 * chest;
        nx += (nx - 0.5) * (breath * 0.012 * chest + st.skirtFlare * 0.11 * skirt + st.crouch * 0.03 * skirt);
        ny -= (st.skirtFlare * 0.009 - st.backY * 0.007) * skirt;
        nx += (st.skirtX * 0.016 + st.wind * 0.022 + Math.sin(t * 2.5 + nx * 12) * (0.0022 + Math.abs(st.wind) * 0.005)) * skirt;

        // Pure front-plane parallax slide on collar ribbon, placket & center skirt pleat (zero outer-width squashing!)
        if (Math.abs(st.bodyTurn) > 0.002) {
          const centerPlane = Math.exp(-(((nx - 0.5) / 0.14) ** 2)) * smoothstep(0.72, 0.18, ny);
          nx += st.bodyTurn * 0.017 * centerPlane;
        }

        [nx, ny] = applyRoot(nx, ny, true);

        // Lock neck top seamlessly behind chin
        const neckW = smoothstep(0.222, 0.178, ny) * Math.exp(-(((nx - (0.5 + headBodyDx)) / 0.12) ** 2));
        nx += (skullDx - Math.sin(headAngle) * 0.009) * neckW;
        ny += (skullDy - Math.max(0, st.headY) * 0.010 - Math.abs(st.headZ) * 0.005) * neckW;

        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (id === 'arm_r' || id === 'arm_l') {
      const isL = id === 'arm_l'; // viewer right = character's left arm
      const [shBaseX, shBaseY] = isL ? pv.shoulderL : pv.shoulderR;
      const shCurX = isL ? rig.shLX : rig.shRX, shCurY = isL ? rig.shLY : rig.shRY;
      // Positive armR/armL lifts arm outward; breath adds gentle organic floating
      const lift = (isL ? st.armL : st.armR) + breath * 0.028;
      // Pure 3D occlusion parallax during turn (strictly scale=1.0, NO squashing/thinning!):
      // Far arm tucks naturally inward behind torso; near arm steps slightly forward-outward in poise
      const isFar = isL ? (st.bodyTurn > 0) : (st.bodyTurn < 0);
      const turnAmt = Math.abs(st.bodyTurn);
      const turnInX = isFar ? (isL ? -turnAmt * 0.022 : turnAmt * 0.022) : (isL ? turnAmt * 0.004 : -turnAmt * 0.004);
      const turnInY = isFar ? -turnAmt * 0.004 : turnAmt * 0.003;
      const baseAng = (isL ? -1 : 1) * lift + bodyAngle;

      for (let i = 0; i < vCount; i++) {
        const v = baseUv[i * 2 + 1];
        // Gentle graceful elbow/wrist follow-through curve along arm length
        const flex = smoothstep(0.28, 0.95, v) * (isL ? -1 : 1) * (lift * 0.16 + Math.sin(t * 2.1 + (isL ? 1 : 0)) * 0.012);
        const dx0 = (baseNx[i] - shBaseX) * charAspect;
        const dy0 = baseNy[i] - shBaseY;
        const ang = baseAng + flex;
        const c = Math.cos(ang), s = Math.sin(ang);
        const nx = shCurX + (dx0 * c - dy0 * s) / charAspect + turnInX;
        const ny = shCurY + (dx0 * s + dy0 * c) + turnInY;
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (id === 'leg_r_upper' || id === 'leg_l_upper') {
      const isL = id === 'leg_l_upper';
      const [hipBaseX, hipBaseY] = isL ? pv.hipL : pv.hipR;
      const hipCurX = isL ? rig.hipLX : rig.hipRX, hipCurY = isL ? rig.hipLY : rig.hipRY;
      const ang = (isL ? st.hipL : st.hipR) + bodyAngle;
      const isFar = isL ? (st.bodyTurn > 0) : (st.bodyTurn < 0);
      const turnY = isFar ? -Math.abs(st.bodyTurn) * 0.004 : Math.abs(st.bodyTurn) * 0.002;
      const c = Math.cos(ang), s = Math.sin(ang);

      for (let i = 0; i < vCount; i++) {
        const dx = (baseNx[i] - hipBaseX) * charAspect, dy = baseNy[i] - hipBaseY;
        const nx = hipCurX + (dx * c - dy * s) / charAspect;
        const ny = hipCurY + (dx * s + dy * c) + turnY;
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (id === 'leg_r_lower' || id === 'leg_l_lower') {
      // 2-bone knee-pivoted lower leg + sock + loafer tucked cleanly BEHIND rounded upper knee cap!
      const isL = id === 'leg_l_lower';
      const [kBaseX, kBaseY] = isL ? pv.kneeL : pv.kneeR;
      const kCurX = isL ? rig.kneeLX : rig.kneeRX, kCurY = isL ? rig.kneeLY : rig.kneeRY;
      const bend = clamp(isL ? st.kneeL : st.kneeR, 0, 1);
      const hipAng = isL ? st.hipL : st.hipR;
      const isFar = isL ? (st.bodyTurn > 0) : (st.bodyTurn < 0);
      const turnY = isFar ? -Math.abs(st.bodyTurn) * 0.005 : Math.abs(st.bodyTurn) * 0.002;
      // Continuous outward/backward swing around knee pivot (character's left kicks viewer-right, right kicks viewer-left)
      const shinAng = (isL ? -1 : 1) * bend * 0.62 + hipAng + bodyAngle;
      // Realistic 3D foreshortening as calf angles backward behind the rounded knee cap!
      const foreY = 1.0 - bend * 0.34;
      const foreX = 1.0 - bend * 0.05;
      const c = Math.cos(shinAng), s = Math.sin(shinAng);

      for (let i = 0; i < vCount; i++) {
        const v = baseUv[i * 2 + 1];
        let ldx = (baseNx[i] - kBaseX) * foreX * charAspect;
        let ldy = (baseNy[i] - kBaseY);
        // Only foreshorten below the knee center (keep top circular overlap cap full size behind knee!)
        if (ldy > 0) ldy *= foreY;
        // Graceful relaxed dancer ankle toe-point when foot lifts off the floor!
        if (bend > 0.01 && v > 0.68) {
          const ankleW = smoothstep(0.68, 0.94, v) * bend;
          const toeAng = (isL ? 1 : -1) * ankleW * 0.22;
          const ca = Math.cos(toeAng), sa = Math.sin(toeAng);
          const ax = ldx, ay = ldy - 0.16 * foreY;
          ldx = ax * ca - ay * sa;
          ldy = 0.16 * foreY + ax * sa + ay * ca;
        }
        const nx = kCurX + (ldx * c - ldy * s) / charAspect;
        const ny = kCurY + (ldx * s + ldy * c) + turnY - bend * 0.005;
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else {
      // Head hierarchy: face, front_hair, back_hair (locked to exact transformed neck pivot!)
      for (let i = 0; i < vCount; i++) {
        const u = baseUv[i * 2], v = baseUv[i * 2 + 1];
        let nx = baseNx[i], ny = baseNy[i], su = u, sv = v;

        if (id === 'face') {
          const cx = lm.centerX, side = u - cx;
          const innerFace = smoothstep(0.95, 0.28, Math.hypot(side * 1.48, (v - 0.52) * 1.40));
          const chinAnchor = smoothstep(0.96, 0.72, v);
          const bulge = Math.cos(clamp(side * 2.2, -1.45, 1.45)) * smoothstep(0.95, 0.16, Math.abs(v - 0.52));
          // True 3D spherical Live2D head yaw: features glide cleanly across face sphere while far cheek foreshortens!
          nx += skullDx + st.headX * 0.023 * bulge * innerFace - st.headX * side * Math.abs(st.headX) * 0.018 * innerFace;
          ny += skullDy - st.headY * 0.0065 * bulge * innerFace * chinAnchor + side * st.headX * 0.0038 * innerFace;

          for (let k = 0; k < 2; k++) {
            const [bx, by, brx, bry] = k === 0 ? lm.leftBrow : lm.rightBrow;
            const bw = Math.exp(-(((u - bx) / (brx * 1.2)) ** 2) - (((v - by) / (bry * 1.9)) ** 2));
            const inner = k === 0 ? (u - bx) : (bx - u);
            ny -= bw * (st.browY * 0.0038 + (st.browY < 0 ? -st.browY * inner * 0.015 : 0));
          }
          for (let k = 0; k < 2; k++) {
            const [ex, ey, erx, ery] = k === 0 ? lm.leftEye : lm.rightEye;
            const close = 1 - (k === 0 ? st.eyeL : st.eyeR);
            const dx = (u - ex) / (erx * 1.22), arch = Math.exp(-dx * dx * 1.3);
            const meetY = ey + ery * 0.42;
            if (close > 0.005) {
              const upB = Math.exp(-(((v - (ey - ery * 0.30)) / (ery * 1.15)) ** 2));
              ny += (meetY - v) * faceH * upB * arch * Math.sin(close * Math.PI) * 0.22;
            }
            if (st.smile > 0.05) ny -= Math.exp(-(((v - (ey + ery * 1.25)) / (ery * 1.1)) ** 2)) * arch * st.smile * 0.0018;
            const [ix, iy, irx, iry] = k === 0 ? lm.leftIris : lm.rightIris;
            const irisW = Math.exp(-(((u - ix) / (irx * 1.15)) ** 2) - (((v - iy) / (iry * 1.18)) ** 2)) * (1 - close * 0.85);
            su -= st.eyeX * 0.026 * irisW; sv += st.eyeY * 0.018 * irisW;
          }
          const [mx, my, mrx, mry] = lm.mouth;
          if (st.mouthOpen > 0.005) {
            const jawW = smoothstep(my - mry * 0.15, my + mry * 0.55, v) * smoothstep(0.95, 0.82, v) * Math.exp(-(((u - mx) / (mrx * 1.9)) ** 2));
            ny += st.mouthOpen * 0.0042 * jawW;
          }
          if (Math.abs(st.smile) > 0.01) {
            const cw = Math.exp(-(((Math.abs(u - mx) - mrx * 0.8) / (mrx * 0.65)) ** 2) - (((v - my) / (mry * 1.3)) ** 2));
            ny -= st.smile * 0.0026 * cw; nx += Math.sign(u - mx) * st.smile * 0.0018 * cw;
          }
        } else if (id === 'front_hair') {
          // Crown (v < 0.10) stays locked to skullDx; bangs & side-locks sweep strongly ahead of the face sphere!
          const crownFree = smoothstep(0.08, 0.36, v);
          const hang = smoothstep(0.22, 0.96, v), tip = hang * hang;
          const breeze = Math.sin(t * 2.8 + u * 6.5 - v * 4.0) * (0.0022 + Math.abs(st.wind) * 0.0055);
          nx += skullDx + st.headX * 0.025 * crownFree;
          ny += skullDy - st.headY * 0.0045 * crownFree;
          nx += (st.frontX * 0.028 + st.wind * 0.016 + breeze) * tip;
          ny += (st.frontY * 0.014 + Math.abs(st.frontX) * 0.004) * tip;
        } else if (id === 'back_hair') {
          // Crown stays locked to skullDx; back hair behind head pivot shifts strongly opposite for unmistakable 3D yaw!
          const lowerHair = smoothstep(0.16, 0.44, v);
          const hang = smoothstep(0.20, 0.96, v), tip = hang * hang;
          const springX = lerp(st.backLX, st.backRX, smoothstep(0.38, 0.62, u));
          const wave = Math.sin(t * 2.2 - v * 7.0 + u * 5.0) * (0.0038 + Math.abs(st.wind) * 0.012) + Math.sin(t * 3.6 - v * 11.0 - u * 3.0) * (0.0013 + Math.abs(st.wind) * 0.004);
          const earCover = smoothstep(0.46, 0.10, v) * Math.abs(st.headX) * 0.016 * (u - 0.5);
          const airBillow = (u - 0.5) * Math.max(0, st.jumpY) * 0.85 * tip;
          nx += skullDx + earCover + airBillow - st.headX * 0.028 * lowerHair;
          ny += skullDy + st.headY * 0.005 * lowerHair;
          nx += (springX * 0.048 + st.wind * 0.032 + wave) * tip;
          ny += (st.backY * 0.024 + Math.abs(springX) * 0.005) * tip;
        }
        const dx = (nx - hxP) * charAspect, dy = ny - hyP;
        nx = hxP + (dx * cH - dy * sH) / charAspect + headBodyDx;
        ny = hyP + (dx * sH + dy * cH) + headBodyDy;
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
        uvArr[i * 2] = su; uvArr[i * 2 + 1] = sv;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, layer.posBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, posArr);
    if (id === 'face') { gl.bindBuffer(gl.ARRAY_BUFFER, layer.uvBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, uvArr); }
  }

  function layerShade(id, st) {
    if (id === 'leg_l_lower') return 1.0 - clamp(st.kneeL, 0, 1) * 0.15 - Math.max(0, st.bodyTurn) * 0.08;
    if (id === 'leg_r_lower') return 1.0 - clamp(st.kneeR, 0, 1) * 0.15 - Math.max(0, -st.bodyTurn) * 0.08;
    if (id === 'leg_l_upper') return 1.0 - Math.max(0, st.bodyTurn) * 0.07;
    if (id === 'leg_r_upper') return 1.0 - Math.max(0, -st.bodyTurn) * 0.07;
    if (id === 'arm_l') return 1.0 - Math.max(0, st.bodyTurn) * 0.13;
    if (id === 'arm_r') return 1.0 - Math.max(0, -st.bodyTurn) * 0.13;
    return 1.0;
  }

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }
  new ResizeObserver(resize).observe(canvas);

  canvas.addEventListener('pointermove', e => {
    const r = canvas.getBoundingClientRect();
    ptr.tx = clamp(((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -1, 1);
    ptr.ty = clamp(-(((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1), -1, 1);
    if (ptr.dragging) {
      camGoal.x = cam.x = clamp(cam.x - (e.clientX - ptr.lx) / r.height / cam.zoom, -0.45, 0.45);
      camGoal.y = cam.y = clamp(cam.y + (e.clientY - ptr.ly) / r.height / cam.zoom, -0.45, 0.55);
      ptr.lx = e.clientX; ptr.ly = e.clientY;
    }
  });
  canvas.addEventListener('pointerdown', e => { ptr.dragging = true; ptr.lx = e.clientX; ptr.ly = e.clientY; canvas.setPointerCapture?.(e.pointerId); });
  const endDrag = () => { ptr.dragging = false; };
  canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', () => { ptr.tx = ptr.ty = 0; });
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoomFactor = clamp(zoomFactor * (1 - e.deltaY * 0.0012), 0.65, 2.4); }, {passive: false});
  canvas.addEventListener('dblclick', () => { zoomFactor = 1; Object.assign(camGoal, CAM[view] || CAM.portrait); });

  let lastTs = 0, prevHX = 0, prevHY = 0, prevHZ = 0, prevBX = 0, prevJump = 0;
  function loop(now) {
    if (!active) { rafId = 0; return; }
    rafId = requestAnimationFrame(loop);
    const dt = clamp((now - lastTs) * 0.001, 0.001, 0.033), t = now * 0.001;
    lastTs = now;
    if (!layers.length) return;
    resize();

    const preset = PRESETS[previewExpr || dialogueExpr] || PRESETS.neutral;
    Object.assign(target, preset);
    const pr = 1 - Math.exp(-dt * 8), er = 1 - Math.exp(-dt * 24), cr = 1 - Math.exp(-dt * 9.5), mr = 1 - Math.exp(-dt * 8.5);
    for (const k of Object.keys(state)) state[k] = lerp(state[k], target[k], k === 'eyeL' || k === 'eyeR' ? er : pr);
    ptr.x = lerp(ptr.x, ptr.tx, pr); ptr.y = lerp(ptr.y, ptr.ty, pr);

    if (activeMotion !== 'idle') motionT += dt;
    const rawM = sampleMotion(activeMotion, motionT);
    for (const k of Object.keys(motionSmooth)) motionSmooth[k] = lerp(motionSmooth[k], rawM[k], mr);
    const m = motionSmooth;

    const idleX = Math.sin(t * 0.58) * 0.08, idleY = Math.cos(t * 0.44) * 0.05;
    const effHX = clamp(state.headX + m.headX + (ptr.x + idleX) * 0.58, -1.15, 1.15);
    const effHY = clamp(state.headY + m.headY + (ptr.y + idleY) * 0.46, -1, 1);
    const effHZ = clamp(state.headZ + m.headZ - ptr.x * 0.18 + Math.sin(t * 0.85) * 0.04, -1, 1);
    const effBX = clamp(m.bodyX + ptr.x * 0.20, -1, 1);
    const effBZ = clamp(m.bodyZ + ptr.x * 0.10, -1, 1);

    const vHX = (effHX - prevHX) / dt, vHY = (effHY - prevHY) / dt, vHZ = (effHZ - prevHZ) / dt, vBX = (effBX - prevBX) / dt;
    const vJump = (m.jumpY - prevJump) / dt;
    prevHX = effHX; prevHY = effHY; prevHZ = effHZ; prevBX = effBX; prevJump = m.jumpY;

    const blinkMult = 1 - stepBlink(dt);
    const st = {
      headX: effHX, headY: effHY, headZ: effHZ, bodyX: effBX, bodyZ: effBZ,
      bodyTurn: m.bodyTurn, jumpY: m.jumpY, crouch: m.crouch, skirtFlare: m.skirtFlare, wind: m.wind,
      armR: m.armR, armL: m.armL, hipR: m.hipR, hipL: m.hipL, kneeR: m.kneeR, kneeL: m.kneeL,
      eyeL: clamp(state.eyeL * blinkMult, 0, 1), eyeR: clamp(state.eyeR * blinkMult, 0, 1),
      eyeX: clamp(state.eyeX + m.eyeX + ptr.x * 0.58, -1, 1), eyeY: clamp(state.eyeY + m.eyeY + ptr.y * 0.46, -1, 1),
      browY: state.browY,
      mouthOpen: clamp(Math.max(state.mouthOpen, m.mouthOpen, speech.open), 0, 1),
      smile: clamp(state.smile + m.smile * 0.65, -1, 1),
      blush: clamp(Math.max(state.blush, m.blush), 0, 1),
      frontX: springs.frontX.step(dt, -effHZ * 0.35 + m.wind * 0.28, -vHX * 13 - vHZ * 9 - vBX * 6),
      frontY: springs.frontY.step(dt, 0, vHY * 7 + vJump * 85),
      backLX: springs.backLX.step(dt, -effHZ * 0.45 + m.wind * 0.50, -vHX * 16 - vBX * 14),
      backRX: springs.backRX.step(dt, -effHZ * 0.45 + m.wind * 0.50, -vHX * 15 - vBX * 13),
      backY:  springs.backY.step(dt, 0, vHY * 6 + vJump * 105),
      chestY: springs.chestY.step(dt, 0, vHY * 4 + vJump * 115),
      skirtX: springs.skirtX.step(dt, m.wind * 0.38, -vBX * 24),
    };

    cam.x = lerp(cam.x, camGoal.x, cr); cam.y = lerp(cam.y, camGoal.y, cr); cam.zoom = lerp(cam.zoom, (camGoal.zoom + m.zoomAdd) * zoomFactor, cr);
    const viewAspect = canvas.width / Math.max(1, canvas.height);

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.useProgram(bgProg);
    gl.uniform2f(uBgMouse, ptr.x, ptr.y);
    gl.uniform3f(uBgCam, cam.x, cam.y, cam.zoom);
    gl.uniform1f(uBgAspect, viewAspect);
    gl.uniform2f(uBgShadow, effBX * 0.012 * charAspect, clamp(m.jumpY / 0.08, 0, 1));
    gl.bindVertexArray(bgVao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const lm = manifest.faceLandmarks;
    const rig = computeRig(st, t);

    gl.useProgram(meshProg);
    gl.uniform3f(uMesh.uCam, cam.x, cam.y, cam.zoom);
    gl.uniform1f(uMesh.uViewAspect, viewAspect);
    gl.uniform1i(uMesh.uTex, 0);
    gl.uniform1i(uMesh.uClosedTex, 1);
    gl.uniform1f(uMesh.uBodyTurn, st.bodyTurn);
    gl.uniform1f(uMesh.uHeadX, st.headX);
    gl.uniform1f(uMesh.uBlush, st.blush);
    gl.uniform1f(uMesh.uMouthOpen, st.mouthOpen);
    gl.uniform1f(uMesh.uMouthRound, speech.round);
    gl.uniform1f(uMesh.uMouthSpread, speech.spread);
    gl.uniform1f(uMesh.uEyeCloseL, 1 - st.eyeL);
    gl.uniform1f(uMesh.uEyeCloseR, 1 - st.eyeR);
    gl.uniform1f(uMesh.uSmile, st.smile);
    gl.uniform4fv(uMesh.uLeftEye, lm.leftEye); gl.uniform4fv(uMesh.uRightEye, lm.rightEye);
    gl.uniform4fv(uMesh.uMouth, lm.mouth); gl.uniform4fv(uMesh.uLeftCheek, lm.leftCheek); gl.uniform4fv(uMesh.uRightCheek, lm.rightCheek);

    for (const layer of layers) {
      deformLayer(layer, st, rig, t);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, layer.tex);
      if (layer.closedTex) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, layer.closedTex); }
      gl.uniform1i(uMesh.uLayerKind, layer.id === 'face' ? 2 : layer.id === 'torso' ? 1 : 0);
      gl.uniform1f(uMesh.uShade, layerShade(layer.id, st));
      gl.bindVertexArray(layer.vao); gl.drawElements(gl.TRIANGLES, layer.triCount, gl.UNSIGNED_SHORT, 0);
    }
    if (showMesh) {
      gl.useProgram(wireProg);
      gl.uniform3f(uWireCam, cam.x, cam.y, cam.zoom); gl.uniform1f(uWireAspect, viewAspect);
      for (const layer of layers) {
        gl.uniform3fv(uWireColor, layer.meshColor);
        gl.bindVertexArray(layer.wireVao); gl.drawElements(gl.LINES, layer.wireCount, gl.UNSIGNED_SHORT, 0);
      }
    }
  }

  async function ensureLoaded() {
    if (!readyPromise) {
      readyPromise = (async () => {
        const loadImg = url => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
        manifest = await (await fetch('./character/live2d/manifest.json')).json();
        charAspect = manifest.canvas.width / manifest.canvas.height;
        const imgs = await Promise.all(manifest.layers.map(l => loadImg(l.url)));
        const closedImgs = await Promise.all(manifest.layers.map(l => l.closedUrl ? loadImg(l.closedUrl) : null));
        layers = manifest.layers.map((d, i) => ({...buildLayer(d, imgs[i]), closedTex: closedImgs[i] ? createTex(closedImgs[i]) : null}));
      })();
    }
    return readyPromise;
  }

  return {
    async setActive(next) {
      active = next;
      canvas.hidden = !next;
      if (next) {
        await ensureLoaded();
        resize();
        lastTs = performance.now();
        if (!rafId) rafId = requestAnimationFrame(loop);
      }
    },
    setView(nextView, immediate = false) {
      view = nextView === 'full' ? 'full' : 'portrait';
      zoomFactor = 1;
      Object.assign(camGoal, CAM[view]);
      if (immediate) Object.assign(cam, camGoal);
    },
    setSpeech(open, round, spread) { speech.open = open; speech.round = round; speech.spread = spread; },
    setDialogueExpression(expr) { dialogueExpr = expr || 'neutral'; previewExpr = null; },
    setPreviewExpression(expr) { previewExpr = expr === 'neutral' ? null : expr; },
    setMotion(motion) { activeMotion = motion || 'idle'; motionT = 0; },
    setShowMesh(v) { showMesh = Boolean(v); },
  };
}
