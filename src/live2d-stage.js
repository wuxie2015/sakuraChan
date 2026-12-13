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
uniform int uLayerKind; // 0=hair, 1=body, 2=face
uniform float uBlush, uMouthOpen, uMouthRound, uMouthSpread, uEyeCloseL, uEyeCloseR, uSmile, uLegHook, uBodyTurn;
uniform vec4 uLeftEye, uRightEye, uMouth, uLeftCheek, uRightCheek;
out vec4 fragColor;

void main() {
  vec4 col = texture(uTex, vUv);
  if (col.a < 0.015) discard;

  if (uLayerKind == 1) {
    // Subtle 3D depth shading on receding back-hooked left leg & turned far shoulder
    if (uLegHook > 0.02) {
      float legM = smoothstep(0.501, 0.513, vUv.x) * smoothstep(0.655, 0.735, vUv.y);
      col.rgb *= 1.0 - legM * uLegHook * 0.16;
    }
    if (abs(uBodyTurn) > 0.02) {
      float farSide = smoothstep(0.42, 0.86, uBodyTurn > 0.0 ? vUv.x : (1.0 - vUv.x));
      float nearSide = smoothstep(0.42, 0.15, uBodyTurn > 0.0 ? vUv.x : (1.0 - vUv.x));
      col.rgb *= 1.0 - farSide * abs(uBodyTurn) * 0.16 + nearSide * abs(uBodyTurn) * 0.04;
    }
  } else if (uLayerKind == 2) {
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

// Evaluate photography motion & pose overlays smoothly
function sampleMotion(name, mt) {
  const m = {
    jumpY: 0, crouch: 0, bodyTurn: 0, legHook: 0, rightLegLift: 0, armLift: 0, armDiff: 0, skirtFlare: 0,
    wind: 0, bodyX: 0, bodyZ: 0, headX: 0, headY: 0, headZ: 0,
    eyeX: 0, eyeY: 0, smile: 0, blush: 0, mouthOpen: 0, zoomAdd: 0,
  };
  if (!name || name === 'idle') return m;

  if (name === 'jump') {
    // Energetic anime studio jump: deep squash anticipation -> hang-time airborne arc w/ both legs tucked -> cushioned landing rebound
    const cyc = mt % 1.58;
    if (cyc < 0.26) {
      const u = cyc / 0.26;
      const dip = Math.sin(u * Math.PI);
      m.crouch = dip * 1.15;
      m.jumpY = -dip * 0.024;
      m.armLift = -dip * 0.34;
      m.headY = -dip * 0.30;
      m.skirtFlare = dip * 0.22;
    } else if (cyc < 1.06) {
      const u = (cyc - 0.26) / 0.80;
      const arc = Math.sin(u * Math.PI);
      const hang = Math.pow(arc, 0.82);
      m.jumpY = hang * 0.080;
      m.zoomAdd = -hang * 0.06;
      m.armLift = hang * 1.18;
      m.armDiff = Math.sin(u * Math.PI * 2) * 0.14;
      m.legHook = hang * 0.92;
      m.rightLegLift = hang * 0.50;
      m.skirtFlare = hang * 1.05;
      m.headY = hang * 0.32;
      m.headZ = hang * 0.24;
      m.bodyZ = -hang * 0.16;
      m.smile = hang * 0.90;
      m.mouthOpen = hang * 0.34;
      m.blush = hang * 0.28;
    } else if (cyc < 1.38) {
      const u = (cyc - 1.06) / 0.32;
      const land = Math.sin(u * Math.PI);
      m.crouch = land * 0.78;
      m.jumpY = -land * 0.016;
      m.armLift = -land * 0.18;
      m.skirtFlare = land * 0.45;
      m.headY = -land * 0.20;
    }
  } else if (name === 'turn') {
    // Graceful 2.5D cylindrical 3/4 photography turn with lingering over-the-shoulder look-back pauses (回眸转身)
    const phase = Math.sin(mt * 1.12 + 0.85);
    const hold = Math.tanh(phase * 2.4);
    const vel = Math.cos(mt * 1.12 + 0.85);
    m.bodyTurn = hold * 0.96;
    m.bodyZ = -hold * 0.32;
    m.bodyX = hold * 0.36;
    // Counter-turn head & lock gaze back toward the camera for dramatic look-back parallax
    m.headX = -hold * 0.82;
    m.headZ = hold * 0.36;
    m.eyeX = -hold * 0.62;
    // Opposite-phase arm poise (near arm lifts gracefully, far arm tucks slightly)
    m.armLift = 0.24 + Math.abs(hold) * 0.42;
    m.armDiff = hold * 0.62;
    m.skirtFlare = Math.abs(hold) * 0.52;
    m.wind = -vel * 0.85 - hold * 0.22;
    m.smile = 0.58;
    m.blush = 0.28;
  } else if (name === 'leg_hook') {
    // Iconic anime photography playful back-hooked left leg pose (片足曲げ / 向后勾起左腿)
    const env = smoothstep(0, 0.38, mt);
    const sway = Math.sin(mt * 2.1);
    m.legHook = env * (0.96 + sway * 0.04);
    m.bodyX = env * (-0.28 + sway * 0.05);
    m.bodyZ = env * (-0.34 + sway * 0.05);
    m.bodyTurn = env * -0.28;
    m.armLift = env * (0.86 + sway * 0.08);
    m.armDiff = env * -0.26;
    m.skirtFlare = env * 0.42;
    m.headZ = env * (0.44 - sway * 0.06);
    m.headX = env * 0.24;
    m.headY = env * 0.08;
    m.eyeX = env * 0.22;
    m.smile = env * 0.85;
    m.blush = env * 0.38;
    m.mouthOpen = env * 0.16;
  } else if (name === 'breeze') {
    // Wind-swept portrait photography
    const gust = 0.82 + 0.34 * Math.sin(mt * 1.8) + 0.18 * Math.sin(mt * 4.1);
    m.wind = gust;
    m.skirtFlare = 0.35 + 0.26 * gust;
    m.bodyZ = 0.16 * Math.sin(mt * 1.3);
    m.headZ = 0.24 + 0.08 * Math.sin(mt * 1.8);
    m.headX = -0.18;
    m.armLift = 0.28 + 0.12 * Math.sin(mt * 1.6);
    m.smile = 0.48;
    m.blush = 0.24;
  } else if (name === 'tilt_pose') {
    // Classic portrait photography contrapposto head-tilt & lean-in (歪头杀)
    const env = smoothstep(0, 0.38, mt);
    const breathe = Math.sin(mt * 1.7);
    m.bodyZ = env * (-0.34 + breathe * 0.04);
    m.bodyTurn = env * 0.36;
    m.headZ = env * (0.64 + breathe * 0.06);
    m.headX = env * -0.22;
    m.headY = env * -0.10;
    m.eyeX = env * 0.24;
    m.eyeY = env * 0.12;
    m.armLift = env * 0.40;
    m.zoomAdd = env * 0.18;
    m.smile = env * 0.82;
    m.blush = env * 0.50;
  } else if (name === 'idol_sway') {
    // Lively rhythmic photography pose sway
    const s = Math.sin(mt * 2.8 + 0.6), c = Math.cos(mt * 2.8 + 0.6);
    m.bodyX = s * 0.45;
    m.bodyZ = s * 0.38;
    m.bodyTurn = s * 0.48;
    m.jumpY = Math.abs(c) * 0.026;
    m.legHook = Math.max(0, -s) * 0.64;
    m.rightLegLift = Math.max(0, s) * 0.36;
    m.armLift = 0.48 + Math.abs(s) * 0.46;
    m.armDiff = s * 0.36;
    m.skirtFlare = 0.28 + Math.abs(s) * 0.38;
    m.headZ = -s * 0.36;
    m.headX = -s * 0.32;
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
  const uMesh = Object.fromEntries(['uCam', 'uViewAspect', 'uTex', 'uClosedTex', 'uLayerKind', 'uBlush', 'uMouthOpen', 'uMouthRound', 'uMouthSpread', 'uEyeCloseL', 'uEyeCloseR', 'uSmile', 'uLegHook', 'uBodyTurn', 'uLeftEye', 'uRightEye', 'uMouth', 'uLeftCheek', 'uRightCheek'].map(n => [n, gl.getUniformLocation(meshProg, n)]));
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

  function deformLayer(layer, st, t) {
    const {vCount, baseNx, baseNy, baseUv, posArr, uvArr, id} = layer;
    const [hxP, hyP] = manifest.pivots.head, [bxP, byP] = manifest.pivots.body, lm = manifest.faceLandmarks;
    const faceH = layer.bounds[3] - layer.bounds[1];
    const bodyAngle = st.bodyZ * 0.075, headAngle = st.headZ * 0.20 + bodyAngle * 0.55;
    const cB = Math.cos(bodyAngle), sB = Math.sin(bodyAngle), cH = Math.cos(headAngle), sH = Math.sin(headAngle);
    const breath = Math.sin(t * 1.9) * 0.55;
    const turnTheta = st.bodyTurn * 0.58;
    const turnCenterDx = Math.sin(turnTheta) * 0.036;
    // Exact head pivot transform matching the body layer's neck point (sub-pixel lock in all poses & 3/4 turns)
    const hBaseX = hxP + turnCenterDx;
    const hBaseY = hyP + st.crouch * 0.024 - breath * 0.0036;
    const hRelX = (hBaseX - bxP) * charAspect, hRelY = hBaseY - byP;
    const headBodyDx = (bxP + (hRelX * cB - hRelY * sB) / charAspect + st.bodyX * 0.024) - hxP;
    const headBodyDy = (byP + (hRelX * sB + hRelY * cB) - st.jumpY) - hyP;
    const skullDx = st.headX * 0.007;
    const skullDy = -st.headY * 0.0025;

    for (let i = 0; i < vCount; i++) {
      const u = baseUv[i * 2], v = baseUv[i * 2 + 1];
      let nx = baseNx[i], ny = baseNy[i], su = u, sv = v;

      if (id === 'body') {
        const upper = smoothstep(0.84, 0.18, ny);
        const chest = Math.exp(-(((ny - 0.295) / 0.085) ** 2)) * Math.exp(-(((nx - 0.5) / 0.16) ** 2));
        // Clean bell-skirt mask in body UV space: 0 at waistband (v=0.25), 1 at hem (v=0.625), 0 before knees (v=0.646)
        const skirt = smoothstep(0.25, 0.625, v) * smoothstep(0.646, 0.625, v);

        // 1. Expressive asymmetric arm poise strictly split inside the measured skirt-to-sleeve transparent gap
        if ((Math.abs(st.armLift) > 0.005 || Math.abs(st.armDiff) > 0.005) && v > 0.05 && v < 0.55) {
          const armVert = smoothstep(0.55, 0.49, v) * smoothstep(0.05, 0.11, v);
          const rightBoundary = v < 0.22 ? 0.675 : (0.672 + (v - 0.22) * 0.74);
          const leftBoundary = 1.0 - rightBoundary;
          const ramp = v < 0.19 ? 0.032 : 0.009; // soft cloth blend at armpit, crisp alpha-gap split below v=0.19
          if (armVert > 0.001 && (u > rightBoundary - ramp - 0.01 || u < leftBoundary + ramp + 0.01)) {
            const isRightSide = u > 0.5;
            const shU = isRightSide ? 0.70 : 0.30, shV = 0.072;
            const sideM = isRightSide
              ? smoothstep(rightBoundary - ramp, rightBoundary + ramp, u)
              : smoothstep(leftBoundary + ramp, leftBoundary - ramp, u);
            const armW = sideM * armVert;
            if (armW > 0.001) {
              const sideLift = st.armLift + (isRightSide ? -st.armDiff : st.armDiff) * 0.50;
              const ang = (isRightSide ? -1 : 1) * clamp(sideLift, -1.2, 1.2) * 0.28 * armW;
              const shNx = lerp(layer.bounds[0], layer.bounds[2], shU);
              const shNy = lerp(layer.bounds[1], layer.bounds[3], shV);
              const adx = (nx - shNx) * charAspect, ady = ny - shNy;
              const ca = Math.cos(ang), sa = Math.sin(ang);
              nx = shNx + (adx * ca - ady * sa) / charAspect;
              ny = shNy + (adx * sa + ady * ca);
            }
          }
        }

        // 2a. Articulated left-leg back-hook pose (向后勾起左腿: split strictly inside transparent gap u in [0.500, 0.514])
        if (st.legHook > 0.005 && u > 0.500 && v > 0.642) {
          const legCol = smoothstep(0.501, 0.513, u); // 0 on right leg & col 36 (0.500), 1 on col 37 (0.514) & left leg!
          const belowKnee = smoothstep(0.652, 0.705, v);
          const legM = legCol * belowKnee;
          if (legM > 0.001) {
            const kNx = lerp(layer.bounds[0], layer.bounds[2], 0.598);
            const kNy = lerp(layer.bounds[1], layer.bounds[3], 0.665);
            const h = st.legHook * legM;
            // Bend calf backward behind knee (foreshortened Y) & playfully kick heel outward-up
            let ldx = (nx - kNx) * charAspect;
            let ldy = (ny - kNy) * (1.0 - h * 0.48);
            const ang = -h * 0.68;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            const rx = ldx * ca - ldy * sa;
            const ry = ldx * sa + ldy * ca;
            nx = kNx + rx / charAspect + h * 0.018;
            ny = kNy + ry - h * 0.015;
          }
        }

        // 2b. Complementary right-leg airborne knee tuck during jump/idol_sway (split strictly inside transparent gap u in [0.486, 0.500])
        if (st.rightLegLift > 0.005 && u < 0.500 && v > 0.642) {
          const rLegCol = smoothstep(0.499, 0.487, u);
          const belowKnee = smoothstep(0.652, 0.708, v);
          const rM = rLegCol * belowKnee;
          if (rM > 0.001) {
            const kNx = lerp(layer.bounds[0], layer.bounds[2], 0.402);
            const kNy = lerp(layer.bounds[1], layer.bounds[3], 0.665);
            const h = st.rightLegLift * rM;
            let ldx = (nx - kNx) * charAspect;
            let ldy = (ny - kNy) * (1.0 - h * 0.30);
            const ang = h * 0.36;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            nx = kNx + (ldx * ca - ldy * sa) / charAspect - h * 0.008;
            ny = kNy + (ldx * sa + ldy * ca) - h * 0.010;
          }
        }

        // 3. Real squash-and-stretch anticipation crouch & landing knee-bend
        if (st.crouch > 0.005) {
          const kneeBend = smoothstep(0.72, 0.22, ny);
          ny += st.crouch * 0.024 * kneeBend;
          // Subtle outward knee-bend & skirt compression during squat
          const kneeZone = Math.exp(-(((v - 0.68) / 0.11) ** 2));
          nx += (nx - 0.5) * st.crouch * (0.045 * skirt + 0.055 * kneeZone);
        }

        // 4. Breathing, chest bounce, and dynamic jump/wind skirt hem flare
        ny -= breath * 0.0036 * smoothstep(0.38, 0.21, ny) - st.chestY * 0.008 * chest;
        nx += (nx - 0.5) * (breath * 0.014 * chest + st.skirtFlare * 0.14 * skirt);
        ny -= (st.skirtFlare * 0.012 - st.backY * 0.010) * skirt;
        nx += (st.skirtX * 0.018 + st.wind * 0.024 + Math.sin(t * 2.5 + nx * 12) * (0.0024 + Math.abs(st.wind) * 0.005)) * skirt;

        // 5. True 2.5D Cylindrical Perspective Body Turn (centerline ribbon/buttons slide across chest + near/far shoulder foreshortening!)
        if (Math.abs(st.bodyTurn) > 0.002) {
          const turnW = smoothstep(0.92, 0.18, ny);
          const rx = nx - 0.5;
          // Cylindrical depth profile: front center (ribbon/buttons) shifts further than outer silhouette edges!
          const cylDepth = Math.cos(clamp(rx * 4.2, -1.55, 1.55));
          const isFar = (st.bodyTurn * rx) > 0;
          const perspScale = isFar ? (1.0 - Math.abs(st.bodyTurn) * 0.30) : (1.0 + Math.abs(st.bodyTurn) * 0.06);
          const turnedX = 0.5 + rx * lerp(1.0, perspScale, turnW) + turnCenterDx * cylDepth * turnW;
          // Subtle perspective vertical tilt (near shoulder slightly lower/closer, far shoulder higher/further)
          const perspY = rx * st.bodyTurn * 0.028 * smoothstep(0.75, 0.18, ny);
          nx = turnedX;
          ny += perspY;
        }

        // 6. Global body sway & jump arc around ankle/stance pivot
        const dx = (nx - bxP) * charAspect, dy = ny - byP;
        nx = bxP + (dx * cB - dy * sB) / charAspect + st.bodyX * 0.024 * upper;
        ny = byP + (dx * sB + dy * cB) - st.jumpY;

        // 7. Lock neck top seamlessly behind the chin in ALL poses (including strong head tilts, turns & jumps)
        const neckW = smoothstep(0.222, 0.176, ny) * Math.exp(-(((nx - (0.5 + headBodyDx)) / 0.12) ** 2));
        nx += (skullDx - Math.sin(headAngle) * 0.009) * neckW;
        ny += (skullDy - Math.max(0, st.headY) * 0.011 - Math.abs(st.headZ) * 0.006) * neckW;
      } else {
        if (id === 'face') {
          const cx = lm.centerX, side = u - cx;
          const innerFace = smoothstep(0.92, 0.35, Math.hypot(side * 1.55, (v - 0.52) * 1.45));
          const chinAnchor = smoothstep(0.96, 0.72, v);
          const bulge = Math.cos(clamp(side * 2.4, -1.4, 1.4)) * smoothstep(0.92, 0.22, Math.abs(v - 0.54));
          nx += skullDx + st.headX * 0.009 * bulge * innerFace - st.headX * side * Math.abs(st.headX) * 0.010 * innerFace;
          ny += skullDy - st.headY * 0.0065 * bulge * innerFace * chinAnchor;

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
          const crownFree = smoothstep(0.10, 0.42, v);
          const hang = smoothstep(0.22, 0.96, v), tip = hang * hang;
          const breeze = Math.sin(t * 2.8 + u * 6.5 - v * 4.0) * (0.0022 + Math.abs(st.wind) * 0.0055);
          nx += skullDx + st.headX * 0.0075 * crownFree;
          ny += skullDy - st.headY * 0.0042 * crownFree;
          nx += (st.frontX * 0.028 + st.wind * 0.016 + breeze) * tip;
          ny += (st.frontY * 0.014 + Math.abs(st.frontX) * 0.004) * tip;
        } else if (id === 'back_hair') {
          const lowerHair = smoothstep(0.24, 0.52, v);
          const hang = smoothstep(0.20, 0.96, v), tip = hang * hang;
          const springX = lerp(st.backLX, st.backRX, smoothstep(0.38, 0.62, u));
          const wave = Math.sin(t * 2.2 - v * 7.0 + u * 5.0) * (0.0038 + Math.abs(st.wind) * 0.012) + Math.sin(t * 3.6 - v * 11.0 - u * 3.0) * (0.0013 + Math.abs(st.wind) * 0.004);
          // Slight outward fullness behind ears/jaw during strong turns so zero background slivers ever appear
          const earCover = smoothstep(0.45, 0.12, v) * Math.abs(st.headX) * 0.010 * (u - 0.5);
          // Jump air billow: long silver hair fans outward gracefully when airborne
          const airBillow = (u - 0.5) * Math.max(0, st.jumpY) * 0.85 * tip;
          nx += skullDx + earCover + airBillow - st.headX * 0.010 * lowerHair;
          ny += skullDy + st.headY * 0.004 * lowerHair;
          nx += (springX * 0.048 + st.wind * 0.032 + wave) * tip;
          ny += (st.backY * 0.024 + Math.abs(springX) * 0.005) * tip;
        }
        const dx = (nx - hxP) * charAspect, dy = ny - hyP;
        nx = hxP + (dx * cH - dy * sH) / charAspect + headBodyDx;
        ny = hyP + (dx * sH + dy * cH) + headBodyDy;
      }
      posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      uvArr[i * 2] = su; uvArr[i * 2 + 1] = sv;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, layer.posBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, posArr);
    if (id === 'face') { gl.bindBuffer(gl.ARRAY_BUFFER, layer.uvBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, uvArr); }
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
    const effHX = clamp(state.headX + m.headX + (ptr.x + idleX) * 0.58, -1, 1);
    const effHY = clamp(state.headY + m.headY + (ptr.y + idleY) * 0.46, -1, 1);
    const effHZ = clamp(state.headZ + m.headZ - ptr.x * 0.18 + Math.sin(t * 0.85) * 0.04, -1, 1);
    const effBX = clamp(m.bodyX + ptr.x * 0.22, -1, 1);
    const effBZ = clamp(m.bodyZ + ptr.x * 0.12, -1, 1);

    const vHX = (effHX - prevHX) / dt, vHY = (effHY - prevHY) / dt, vHZ = (effHZ - prevHZ) / dt, vBX = (effBX - prevBX) / dt;
    const vJump = (m.jumpY - prevJump) / dt;
    prevHX = effHX; prevHY = effHY; prevHZ = effHZ; prevBX = effBX; prevJump = m.jumpY;

    const blinkMult = 1 - stepBlink(dt);
    const st = {
      headX: effHX, headY: effHY, headZ: effHZ, bodyX: effBX, bodyZ: effBZ,
      bodyTurn: m.bodyTurn, jumpY: m.jumpY, crouch: m.crouch, legHook: m.legHook, rightLegLift: m.rightLegLift, armLift: m.armLift, armDiff: m.armDiff, skirtFlare: m.skirtFlare, wind: m.wind,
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
    gl.useProgram(meshProg);
    gl.uniform3f(uMesh.uCam, cam.x, cam.y, cam.zoom);
    gl.uniform1f(uMesh.uViewAspect, viewAspect);
    gl.uniform1i(uMesh.uTex, 0);
    gl.uniform1i(uMesh.uClosedTex, 1);
    gl.uniform1f(uMesh.uBlush, st.blush);
    gl.uniform1f(uMesh.uMouthOpen, st.mouthOpen);
    gl.uniform1f(uMesh.uMouthRound, speech.round);
    gl.uniform1f(uMesh.uMouthSpread, speech.spread);
    gl.uniform1f(uMesh.uEyeCloseL, 1 - st.eyeL);
    gl.uniform1f(uMesh.uEyeCloseR, 1 - st.eyeR);
    gl.uniform1f(uMesh.uSmile, st.smile);
    gl.uniform1f(uMesh.uLegHook, st.legHook);
    gl.uniform1f(uMesh.uBodyTurn, st.bodyTurn);
    gl.uniform4fv(uMesh.uLeftEye, lm.leftEye); gl.uniform4fv(uMesh.uRightEye, lm.rightEye);
    gl.uniform4fv(uMesh.uMouth, lm.mouth); gl.uniform4fv(uMesh.uLeftCheek, lm.leftCheek); gl.uniform4fv(uMesh.uRightCheek, lm.rightCheek);

    for (const layer of layers) {
      deformLayer(layer, st, t);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, layer.tex);
      if (layer.closedTex) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, layer.closedTex); }
      gl.uniform1i(uMesh.uLayerKind, layer.id === 'face' ? 2 : layer.id === 'body' ? 1 : 0);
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
