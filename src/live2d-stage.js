import {createBlinker} from './stage-utils.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

class Spring {
  constructor(k, c) { this.k = k; this.c = c; this.x = 0; this.v = 0; }
  step(dt, goal = 0, impulse = 0) {
    this.v = clamp(this.v + (-this.k * (this.x - goal) - this.c * this.v + impulse) * dt, -14, 14);
    this.x = clamp(this.x + this.v * dt, -2.5, 2.5);
    return this.x;
  }
}

const PRESETS = {
  neutral:   {headX: 0, headY: 0, headZ: 0, eyeL: 1, eyeR: 1, eyeX: 0, eyeY: 0, browY: 0, mouthOpen: 0, smile: 0.15, blush: 0.08},
  happy:     {headX: 0.08, headY: 0.08, headZ: 0.18, eyeL: 0.90, eyeR: 0.90, eyeX: 0, eyeY: 0.04, browY: 0.25, mouthOpen: 0.22, smile: 0.90, blush: 0.40},
  reply:     {headX: 0.05, headY: 0.04, headZ: 0.10, eyeL: 1, eyeR: 1, eyeX: 0, eyeY: 0, browY: 0.10, mouthOpen: 0, smile: 0.45, blush: 0.16},
  thinking:  {headX: -0.18, headY: 0.16, headZ: -0.22, eyeL: 0.92, eyeR: 0.92, eyeX: 0.55, eyeY: 0.35, browY: 0.15, mouthOpen: 0, smile: -0.10, blush: 0.05},
  concerned: {headX: -0.06, headY: -0.14, headZ: -0.18, eyeL: 0.90, eyeR: 0.90, eyeX: 0, eyeY: -0.15, browY: -0.35, mouthOpen: 0, smile: -0.35, blush: 0.10},
  tsundere:  {headX: 0.42, headY: 0.10, headZ: -0.22, eyeL: 0.90, eyeR: 0.90, eyeX: -0.68, eyeY: 0.08, browY: -0.70, mouthOpen: 0.06, smile: -0.60, blush: 0.62},
  shy:       {headX: -0.22, headY: -0.22, headZ: 0.32, eyeL: 0.86, eyeR: 0.86, eyeX: -0.58, eyeY: -0.25, browY: 0.22, mouthOpen: 0.05, smile: 0.38, blush: 0.96},
  wink:      {headX: 0.16, headY: 0.06, headZ: 0.26, eyeL: 1, eyeR: 0, eyeX: 0.15, eyeY: 0.05, browY: 0.25, mouthOpen: 0.18, smile: 0.85, blush: 0.42},
  surprised: {headX: 0, headY: 0.20, headZ: -0.08, eyeL: 1, eyeR: 1, eyeX: 0, eyeY: 0.10, browY: 0.95, mouthOpen: 0.78, smile: -0.05, blush: 0.28},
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
in vec2 vUv; uniform vec2 uMouse; uniform vec3 uCam; uniform float uViewAspect; uniform vec2 uShadow;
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
in vec2 aPos; in vec2 aUv; in vec2 aLocalUv;
uniform vec3 uCam; uniform float uViewAspect;
out vec2 vUv; out vec2 vLocalUv;
void main() {
  vUv = aUv; vLocalUv = aLocalUv;
  vec2 p = (aPos - uCam.xy) * uCam.z;
  gl_Position = vec4((p.x / uViewAspect) * 2.0, p.y * 2.0, 0.0, 1.0);
}`;

const MESH_FS = `#version 300 es
precision highp float;
in vec2 vUv; in vec2 vLocalUv;
uniform sampler2D uTex;
uniform float uShade, uAlpha, uDirLight;
out vec4 fragColor;
void main() {
  vec4 col = texture(uTex, vUv);
  col.a *= uAlpha;
  if (col.a < 0.012) discard;
  col.rgb *= uShade;
  if (abs(uDirLight) > 0.01) {
    float far = smoothstep(0.42, 0.90, uDirLight > 0.0 ? vLocalUv.x : (1.0 - vLocalUv.x));
    float near = smoothstep(0.42, 0.12, uDirLight > 0.0 ? vLocalUv.x : (1.0 - vLocalUv.x));
    col.rgb *= 1.0 - far * abs(uDirLight) * 0.09 + near * abs(uDirLight) * 0.025;
  }
  fragColor = col;
}`;

const WIRE_VS = `#version 300 es
in vec2 aPos; uniform vec3 uCam; uniform float uViewAspect;
void main(){ vec2 p = (aPos - uCam.xy) * uCam.z; gl_Position = vec4((p.x / uViewAspect) * 2.0, p.y * 2.0, 0.0, 1.0); }`;
const WIRE_FS = `#version 300 es
precision highp float; uniform vec3 uColor; out vec4 fragColor;
void main(){ fragColor = vec4(uColor, 0.42); }`;

// 100% continuous 60fps 2D golden-range photography micro-motions (zero awkward big turns or distortion)
function sampleMotion(name, mt) {
  const m = {
    jumpY: 0, crouch: 0, bodyTurn: 0, skirtFlare: 0, wind: 0,
    armR: 0, armL: 0, elbowR: 0, elbowL: 0, wristR: 0, wristL: 0,
    hipR: 0, hipL: 0, kneeR: 0, kneeL: 0,
    bodyX: 0, bodyZ: 0, headX: 0, headY: 0, headZ: 0,
    eyeX: 0, eyeY: 0, smile: 0, blush: 0, mouthOpen: 0, zoomAdd: 0,
  };
  if (!name || name === 'idle') return m;

  if (name === 'nod') {
    const cyc = mt % 2.10;
    let dip = 0;
    if (cyc < 0.65) dip = Math.sin((cyc / 0.65) * Math.PI);
    else if (cyc < 1.25) dip = Math.sin(((cyc - 0.65) / 0.60) * Math.PI) * 0.72;
    m.headY = -dip * 0.56 + 0.06;
    m.headZ = 0.14 + Math.sin(mt * 1.4) * 0.05;
    m.bodyZ = 0.06 * Math.sin(mt * 1.4);
    m.crouch = dip * 0.16;
    m.armR = 0.06 + dip * 0.04;
    m.armL = 0.06 + dip * 0.04;
    m.smile = 0.78;
    m.blush = 0.28;
    m.mouthOpen = dip * 0.12;
  } else if (name === 'wave') {
    // Articulated shoulder -> elbow -> wrist -> finger greeting wave!
    const env = smoothstep(0, 0.35, mt);
    const waveOsc = Math.sin(mt * 5.2);
    const sway = Math.sin(mt * 1.9);
    m.armR = env * (0.36 + waveOsc * 0.08);
    m.elbowR = env * (0.18 + waveOsc * 0.10);
    m.wristR = env * (0.08 + Math.sin(mt * 5.2 - 0.55) * 0.16);
    m.armL = env * (0.12 + sway * 0.04);
    m.elbowL = env * (0.04 + sway * 0.03);
    m.bodyZ = env * (-0.16 + sway * 0.04);
    m.bodyX = env * (-0.14 + sway * 0.04);
    m.bodyTurn = env * 0.16;
    m.headZ = env * (0.30 - waveOsc * 0.04);
    m.headX = env * 0.16;
    m.headY = env * 0.08;
    m.eyeX = env * -0.10;
    m.skirtFlare = env * (0.18 + Math.abs(sway) * 0.10);
    m.smile = env * 0.90;
    m.blush = env * 0.36;
    m.mouthOpen = env * (0.16 + Math.max(0, waveOsc) * 0.06);
  } else if (name === 'breeze') {
    // Wind-swept portrait photography: silky undulating gusts across 12 back-hair strands, 7 bangs, bow tails & 8 skirt pleats!
    const gust = 0.80 + 0.34 * Math.sin(mt * 1.7) + 0.16 * Math.sin(mt * 3.9);
    m.wind = gust;
    m.skirtFlare = 0.30 + 0.24 * gust;
    m.armR = 0.09 + 0.05 * Math.sin(mt * 1.5);
    m.armL = 0.13 + 0.06 * Math.sin(mt * 1.5 + 0.6);
    m.wristR = 0.06 * Math.sin(mt * 1.9);
    m.wristL = 0.06 * Math.sin(mt * 1.9 + 0.5);
    m.bodyZ = 0.12 * Math.sin(mt * 1.2);
    m.headZ = 0.20 + 0.07 * Math.sin(mt * 1.7);
    m.headX = -0.16;
    m.smile = 0.52;
    m.blush = 0.26;
  } else if (name === 'tilt_pose') {
    const env = smoothstep(0, 0.38, mt);
    const breathe = Math.sin(mt * 1.6);
    m.bodyZ = env * (-0.24 + breathe * 0.04);
    m.bodyTurn = env * 0.20;
    m.armR = env * (0.12 + breathe * 0.03);
    m.armL = env * (0.08 - breathe * 0.03);
    m.elbowR = env * 0.06;
    m.headZ = env * (0.56 + breathe * 0.06);
    m.headX = env * -0.18;
    m.headY = env * -0.08;
    m.eyeX = env * 0.22;
    m.eyeY = env * 0.10;
    m.zoomAdd = env * 0.18;
    m.smile = env * 0.84;
    m.blush = env * 0.50;
  } else if (name === 'jump') {
    const cyc = mt % 1.55;
    if (cyc < 0.26) {
      const u = cyc / 0.26;
      const dip = Math.sin(u * Math.PI);
      m.crouch = dip * 0.82;
      m.jumpY = -dip * 0.015;
      m.armR = -dip * 0.10;
      m.armL = -dip * 0.10;
      m.headY = -dip * 0.24;
      m.skirtFlare = dip * 0.18;
    } else if (cyc < 1.02) {
      const u = (cyc - 0.26) / 0.76;
      const arc = Math.sin(u * Math.PI);
      const hang = Math.pow(arc, 0.84);
      m.jumpY = hang * 0.062;
      m.zoomAdd = -hang * 0.04;
      m.armR = hang * 0.30;
      m.armL = hang * 0.30;
      m.elbowR = hang * 0.10;
      m.elbowL = hang * 0.10;
      m.wristR = hang * 0.12;
      m.wristL = hang * 0.12;
      m.hipL = hang * 0.05;
      m.kneeL = hang * 0.36;
      m.hipR = -hang * 0.03;
      m.kneeR = hang * 0.22;
      m.skirtFlare = hang * 0.80;
      m.headY = hang * 0.26;
      m.headZ = hang * 0.16;
      m.bodyZ = -hang * 0.10;
      m.smile = hang * 0.88;
      m.mouthOpen = hang * 0.28;
      m.blush = hang * 0.28;
    } else if (cyc < 1.32) {
      const u = (cyc - 1.02) / 0.30;
      const land = Math.sin(u * Math.PI);
      m.crouch = land * 0.52;
      m.jumpY = -land * 0.010;
      m.armR = -land * 0.06;
      m.armL = -land * 0.06;
      m.skirtFlare = land * 0.32;
      m.headY = -land * 0.14;
    }
  } else if (name === 'idol_sway') {
    const s = Math.sin(mt * 2.3 + 0.4), c = Math.cos(mt * 2.3 + 0.4);
    m.bodyX = s * 0.30;
    m.bodyZ = s * 0.24;
    m.bodyTurn = s * 0.22;
    m.jumpY = Math.abs(c) * 0.016;
    m.armR = 0.14 + Math.max(0, s) * 0.16 + Math.max(0, -s) * 0.05;
    m.armL = 0.14 + Math.max(0, -s) * 0.16 + Math.max(0, s) * 0.05;
    m.elbowR = Math.max(0, s) * 0.08;
    m.elbowL = Math.max(0, -s) * 0.08;
    m.wristR = s * 0.09;
    m.wristL = -s * 0.09;
    m.kneeL = Math.max(0, -s) * 0.28;
    m.hipL = Math.max(0, -s) * 0.04;
    m.kneeR = Math.max(0, s) * 0.24;
    m.hipR = -Math.max(0, s) * 0.03;
    m.skirtFlare = 0.18 + Math.abs(s) * 0.26;
    m.headZ = -s * 0.30;
    m.headX = -s * 0.20;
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
  const uMesh = Object.fromEntries(['uCam', 'uViewAspect', 'uTex', 'uShade', 'uAlpha', 'uDirLight'].map(n => [n, gl.getUniformLocation(meshProg, n)]));
  const uWireCam = gl.getUniformLocation(wireProg, 'uCam');
  const uWireAspect = gl.getUniformLocation(wireProg, 'uViewAspect');
  const uWireColor = gl.getUniformLocation(wireProg, 'uColor');

  let manifest = null, charAspect = 9 / 16, layers = [], closedMeshes = {}, atlasTex = {}, readyPromise = null;
  let active = false, showMesh = false, rafId = 0, view = 'portrait', zoomFactor = 1;
  let previewExpr = null, dialogueExpr = 'neutral', activeMotion = 'idle', motionT = 0;
  const hiddenLayers = new Set();
  const readyCallbacks = [];
  const cam = {...CAM.portrait}, camGoal = {...CAM.portrait};
  const ptr = {x: 0, y: 0, tx: 0, ty: 0, dragging: false, lx: 0, ly: 0};
  const state = {...PRESETS.neutral}, target = {...PRESETS.neutral};
  const motionSmooth = sampleMotion('idle', 0);
  const speech = {open: 0, round: 0, spread: 0};
  const stepBlink = createBlinker(0.20, 0.42);
  const springs = {
    frontX: new Spring(135, 10.5), frontY: new Spring(150, 11.5),
    backLX: new Spring(70, 7.0), backRX: new Spring(76, 7.4), backY: new Spring(92, 8.8),
    chestY: new Spring(165, 10), skirtX: new Spring(56, 6.0),
    ribbonX: new Spring(145, 7.8), ribbonY: new Spring(160, 8.5),
    hairBowX: new Spring(185, 9.2),
  };

  function createAtlasTex(img) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    // Cap mipmap level to 2 so 10px transparent atlas gutters NEVER bleed across sprites!
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    return tex;
  }

  function buildMesh(def, atlasMeta) {
    const {cols, rows, bounds: [x0, y0, x1, y1], atlasRect: [au0, av0, au1, av1]} = def;
    // Half-texel inset prevents linear-filtering border bleed at sprite edges
    const epsU = 0.5 / atlasMeta.width, epsV = 0.5 / atlasMeta.height;
    const u0 = au0 + epsU, v0 = av0 + epsV, u1 = au1 - epsU, v1 = av1 - epsV;
    const vCount = (cols + 1) * (rows + 1);
    const baseNx = new Float32Array(vCount), baseNy = new Float32Array(vCount);
    const localUv = new Float32Array(vCount * 2), uvArr = new Float32Array(vCount * 2), posArr = new Float32Array(vCount * 2);
    let p = 0;
    for (let r = 0; r <= rows; r++) {
      const v = r / rows, ny = lerp(y0, y1, v), av = lerp(v0, v1, v);
      for (let c = 0; c <= cols; c++) {
        const u = c / cols, nx = lerp(x0, x1, u), au = lerp(u0, u1, u);
        baseNx[p] = nx; baseNy[p] = ny;
        localUv[p * 2] = u; localUv[p * 2 + 1] = v;
        uvArr[p * 2] = au; uvArr[p * 2 + 1] = av;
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
    const uvBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf); gl.bufferData(gl.ARRAY_BUFFER, uvArr, gl.STATIC_DRAW);
    const ul = gl.getAttribLocation(meshProg, 'aUv'); gl.enableVertexAttribArray(ul); gl.vertexAttribPointer(ul, 2, gl.FLOAT, false, 0, 0);
    const luvBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, luvBuf); gl.bufferData(gl.ARRAY_BUFFER, localUv, gl.STATIC_DRAW);
    const ll = gl.getAttribLocation(meshProg, 'aLocalUv'); gl.enableVertexAttribArray(ll); gl.vertexAttribPointer(ll, 2, gl.FLOAT, false, 0, 0);
    const te = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, te); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(tri), gl.STATIC_DRAW);

    const wireVao = gl.createVertexArray(); gl.bindVertexArray(wireVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    const wl = gl.getAttribLocation(wireProg, 'aPos'); gl.enableVertexAttribArray(wl); gl.vertexAttribPointer(wl, 2, gl.FLOAT, false, 0, 0);
    const we = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, we); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(wire), gl.STATIC_DRAW);

    return {
      ...def,
      cx: (x0 + x1) * 0.5, cy: (y0 + y1) * 0.5, bw: x1 - x0, bh: y1 - y0,
      vCount, baseNx, baseNy, localUv, posArr, vao, posBuf, triCount: tri.length, wireVao, wireCount: wire.length,
    };
  }

  function rotPt(nx, ny, px, py, ang) {
    const dx = (nx - px) * charAspect, dy = ny - py;
    const c = Math.cos(ang), s = Math.sin(ang);
    return [px + (dx * c - dy * s) / charAspect, py + (dx * s + dy * c)];
  }

  // Shared hierarchical skeletal rig so all 100 anatomical parts lock sub-pixel across joints!
  function computeRig(st, t) {
    const pv = manifest.pivots;
    const [hxP, hyP] = pv.head, [bxP, byP] = pv.body;
    const bodyAngle = st.bodyZ * 0.075;
    const headAngle = st.headZ * 0.20 + bodyAngle * 0.55;
    const cB = Math.cos(bodyAngle), sB = Math.sin(bodyAngle);
    const cH = Math.cos(headAngle), sH = Math.sin(headAngle);
    const breath = Math.sin(t * 1.9) * 0.55;
    const turnShiftX = st.bodyTurn * 0.010;

    // Shared root body transform (strictly scale=1.0, zero distortion!)
    const applyRoot = (nx, ny) => {
      const upper = smoothstep(0.84, 0.18, ny);
      const crouchW = smoothstep(0.76, 0.22, ny);
      ny += st.crouch * 0.022 * crouchW - breath * 0.0034 * smoothstep(0.38, 0.21, ny);
      if (Math.abs(st.bodyTurn) > 0.001) {
        nx += turnShiftX * smoothstep(0.92, 0.20, ny);
      }
      const dx = (nx - bxP) * charAspect, dy = ny - byP;
      return [
        bxP + (dx * cB - dy * sB) / charAspect + st.bodyX * 0.024 * upper,
        byP + (dx * sB + dy * cB) - st.jumpY,
      ];
    };

    // Head pivot (exact match to torso neck!)
    const [headX, headY] = applyRoot(hxP, hyP);
    const headBodyDx = headX - hxP, headBodyDy = headY - hyP;
    const skullDx = st.headX * 0.0085, skullDy = -st.headY * 0.0028;

    // Helper: transform a head-space point (nx, ny) by skull angle & head-to-body attachment
    const applyHead = (nx, ny) => {
      const dx = (nx - hxP) * charAspect, dy = ny - hyP;
      return [hxP + (dx * cH - dy * sH) / charAspect + headBodyDx, hyP + (dx * sH + dy * cH) + headBodyDy];
    };

    // 3-bone hierarchical Arm FK (shoulder -> elbow -> wrist -> fingers) for both sides
    const buildArm = (side) => {
      const isL = side === 'l';
      const shB = isL ? pv.shoulderL : pv.shoulderR;
      const elB = isL ? pv.elbowL : pv.elbowR;
      const wrB = isL ? pv.wristL : pv.wristR;
      const [shX, shY] = applyRoot(shB[0], shB[1]);
      const isFar = isL ? (st.bodyTurn > 0) : (st.bodyTurn < 0);
      const turnAmt = Math.abs(st.bodyTurn);
      const turnInX = isFar ? (isL ? -turnAmt * 0.020 : turnAmt * 0.020) : (isL ? turnAmt * 0.004 : -turnAmt * 0.004);
      const turnInY = isFar ? -turnAmt * 0.004 : turnAmt * 0.003;
      const lift = (isL ? st.armL : st.armR) + breath * 0.026;
      const sign = isL ? -1 : 1;
      const upperAng = sign * lift + bodyAngle;
      const elbowFlex = (isL ? st.elbowL : st.elbowR) + lift * 0.14 + Math.sin(t * 2.0 + (isL ? 1 : 0)) * 0.010;
      const forearmAng = upperAng + sign * elbowFlex;
      const wristFlex = (isL ? st.wristL : st.wristR) + Math.sin(t * 2.4 + (isL ? 1.2 : 0)) * 0.012;
      const handAng = forearmAng + sign * wristFlex;
      const fingerAng = handAng + sign * wristFlex * 0.45;

      const sX = shX + turnInX, sY = shY + turnInY;
      const [elX, elY] = rotPt(elB[0], elB[1], shB[0], shB[1], upperAng);
      const eX = sX + (elX - shB[0]), eY = sY + (elY - shB[1]);
      const [wrX, wrY] = rotPt(wrB[0], wrB[1], elB[0], elB[1], forearmAng);
      const wX = eX + (wrX - elB[0]), wY = eY + (wrY - elB[1]);
      return {shB, elB, wrB, sX, sY, eX, eY, wX, wY, upperAng, forearmAng, handAng, fingerAng, shade: 1.0 - (isFar ? turnAmt * 0.12 : 0)};
    };
    const armR = buildArm('r'), armL = buildArm('l');

    // 3-bone hierarchical Leg FK (hip -> knee -> ankle) for both sides
    const buildLeg = (side) => {
      const isL = side === 'l';
      const hipB = isL ? pv.hipL : pv.hipR;
      const kneeB = isL ? pv.kneeL : pv.kneeR;
      const ankB = isL ? pv.ankleL : pv.ankleR;
      const staggerX = st.bodyTurn * 0.008;
      const [hipX, hipY] = applyRoot(hipB[0] + staggerX, hipB[1]);
      const hipAng = (isL ? st.hipL : st.hipR) + bodyAngle;
      const [kPreX, kPreY] = rotPt(kneeB[0], kneeB[1], hipB[0], hipB[1], isL ? st.hipL : st.hipR);
      const [kneeX, kneeY] = applyRoot(kPreX + staggerX, kPreY);
      const bend = clamp(isL ? st.kneeL : st.kneeR, 0, 1);
      const isFar = isL ? (st.bodyTurn > 0) : (st.bodyTurn < 0);
      const turnY = isFar ? -Math.abs(st.bodyTurn) * 0.004 : Math.abs(st.bodyTurn) * 0.002;
      const shinAng = (isL ? -1 : 1) * bend * 0.60 + hipAng;
      const foreY = 1.0 - bend * 0.34, foreX = 1.0 - bend * 0.05;
      // Exact transformed ankle position for the loafer shoe layer
      const adx = (ankB[0] - kneeB[0]) * foreX * charAspect;
      const ady = (ankB[1] - kneeB[1]) * foreY;
      const cs = Math.cos(shinAng), ss = Math.sin(shinAng);
      const ankX = kneeX + (adx * cs - ady * ss) / charAspect;
      const ankY = kneeY + (adx * ss + ady * cs) + turnY - bend * 0.005;
      const toeAng = shinAng + (isL ? 1 : -1) * bend * 0.22;
      return {
        hipB, kneeB, ankB, hipX, hipY, kneeX, kneeY, ankX, ankY,
        hipAng, shinAng, toeAng, bend, foreX, foreY, turnY,
        upperShade: 1.0 - (isFar ? Math.abs(st.bodyTurn) * 0.07 : 0),
        lowerShade: 1.0 - bend * 0.15 - (isFar ? Math.abs(st.bodyTurn) * 0.08 : 0),
      };
    };
    const legR = buildLeg('r'), legL = buildLeg('l');

    // Neck bow ribbon pivot in transformed torso space
    const ribB = pv.ribbon;
    const [ribX, ribY] = applyRoot(ribB[0] + st.bodyTurn * 0.017, ribB[1]);

    return {
      pv, hxP, hyP, bodyAngle, headAngle, cH, sH, breath, applyRoot, applyHead,
      headBodyDx, headBodyDy, skullDx, skullDy,
      arms: {r: armR, l: armL}, legs: {r: legR, l: legL},
      ribB, ribX, ribY,
    };
  }

  // Face spherical parallax offset (shared by face_base, blush, nose, mouth, eyes, brows so ZERO feature separation!)
  function faceParallax(nx, ny, st, depthMul = 1.0) {
    // Face center in full canvas coords: (0.500, 0.135), half-size ~(0.10, 0.062)
    const side = clamp((nx - 0.500) / 0.102, -1, 1);
    const vy = clamp((ny - 0.138) / 0.062, -1, 1);
    const inner = smoothstep(1.05, 0.28, Math.hypot(side * 0.95, vy * 0.92));
    const bulge = Math.cos(clamp(side * 1.12, -1.35, 1.35)) * smoothstep(1.05, 0.18, Math.abs(vy));
    const dx = st.headX * 0.0145 * bulge * inner * depthMul - st.headX * side * Math.abs(st.headX) * 0.008 * inner;
    const dy = -st.headY * 0.0062 * bulge * inner * depthMul + side * st.headX * 0.0022 * inner;
    return [dx, dy];
  }

  function deformMesh(layer, st, rig, t) {
    const {vCount, baseNx, baseNy, localUv, posArr, kind, param = {}, cx, cy} = layer;
    const {applyRoot, applyHead, breath, skullDx, skullDy, headBodyDx, headBodyDy, headAngle, arms, legs, ribB, ribX, ribY} = rig;

    if (kind === 'back_hair_base' || kind === 'back_hair_strand') {
      const isStrand = kind === 'back_hair_strand';
      const idx = param.idx || 0;
      const sideSign = param.side || 0;
      const phase = idx * 0.85 + (sideSign < 0 ? 0.0 : 1.7);
      const strandGain = isStrand ? (0.88 + idx * 0.08) : 0.92;
      const springX = sideSign < 0 ? st.backLX : sideSign > 0 ? st.backRX : (st.backLX + st.backRX) * 0.5;
      for (let i = 0; i < vCount; i++) {
        let nx = baseNx[i], ny = baseNy[i];
        // Continuous vertical weight in canvas coordinates (top of hair ~0.04, tips ~0.48)
        const hang = smoothstep(0.11, 0.45, ny), tip = hang * hang;
        const lowerHair = smoothstep(0.10, 0.24, ny);
        const wave = (Math.sin(t * 2.2 - ny * 16.0 + phase) * (0.0036 + Math.abs(st.wind) * 0.012)
                   + Math.sin(t * 3.7 - ny * 26.0 - phase * 0.7) * (0.0014 + Math.abs(st.wind) * 0.0045)) * strandGain;
        const earCover = smoothstep(0.24, 0.08, ny) * Math.abs(st.headX) * 0.012 * (nx - 0.5);
        const airBillow = (nx - 0.5) * Math.max(0, st.jumpY) * 1.15 * tip;
        nx += skullDx + earCover + airBillow - st.headX * 0.019 * lowerHair;
        ny += skullDy + st.headY * 0.0048 * lowerHair;
        nx += (springX * 0.046 * strandGain + st.wind * 0.032 * strandGain + wave) * tip;
        ny += (st.backY * 0.023 + Math.abs(springX) * 0.005) * tip;
        [nx, ny] = applyHead(nx, ny);
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'leg_upper') {
      const lg = legs[param.side];
      const c = Math.cos(lg.hipAng), s = Math.sin(lg.hipAng);
      for (let i = 0; i < vCount; i++) {
        const dx = (baseNx[i] - lg.hipB[0]) * charAspect, dy = baseNy[i] - lg.hipB[1];
        const nx = lg.hipX + (dx * c - dy * s) / charAspect;
        const ny = lg.hipY + (dx * s + dy * c) + lg.turnY;
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'leg_lower') {
      const lg = legs[param.side];
      const c = Math.cos(lg.shinAng), s = Math.sin(lg.shinAng);
      for (let i = 0; i < vCount; i++) {
        let ldx = (baseNx[i] - lg.kneeB[0]) * lg.foreX * charAspect;
        let ldy = baseNy[i] - lg.kneeB[1];
        if (ldy > 0) ldy *= lg.foreY;
        const nx = lg.kneeX + (ldx * c - ldy * s) / charAspect;
        const ny = lg.kneeY + (ldx * s + ldy * c) + lg.turnY - lg.bend * 0.005;
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'leg_shoe') {
      const lg = legs[param.side];
      const c = Math.cos(lg.toeAng), s = Math.sin(lg.toeAng);
      for (let i = 0; i < vCount; i++) {
        const ldx = (baseNx[i] - lg.ankB[0]) * lg.foreX * charAspect;
        const ldy = (baseNy[i] - lg.ankB[1]) * lerp(1.0, lg.foreY, 0.55);
        const nx = lg.ankX + (ldx * c - ldy * s) / charAspect;
        const ny = lg.ankY + (ldx * s + ldy * c);
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'skirt_base' || kind === 'skirt_pleat') {
      const isPleat = kind === 'skirt_pleat';
      const idx = param.idx || 0;
      const phase = idx * 0.72;
      const radialGain = isPleat ? (0.90 + Math.abs((param.uCenter || 0.5) - 0.5) * 0.9) : 0.95;
      for (let i = 0; i < vCount; i++) {
        let nx = baseNx[i], ny = baseNy[i];
        // Skirt waist at ny≈0.365, hem at ny≈0.700
        const sk = smoothstep(0.365, 0.695, ny);
        const flutter = Math.sin(t * 2.6 + nx * 14.0 + phase) * (0.0024 + Math.abs(st.wind) * 0.0062) * radialGain;
        nx += (nx - 0.5) * (st.skirtFlare * 0.125 * radialGain + st.crouch * 0.032) * sk;
        ny -= (st.skirtFlare * 0.0095 - st.backY * 0.007) * sk;
        nx += (st.skirtX * 0.017 + st.wind * 0.024 * radialGain + flutter) * sk;
        if (Math.abs(st.bodyTurn) > 0.002) {
          const cp = Math.exp(-(((nx - 0.5) / 0.14) ** 2)) * smoothstep(0.72, 0.35, ny);
          nx += st.bodyTurn * 0.016 * cp;
        }
        [nx, ny] = applyRoot(nx, ny);
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'arm_upper' || kind === 'arm_forearm' || kind === 'arm_hand' || kind === 'arm_fingers') {
      const ar = arms[param.side];
      let px, py, cxOut, cyOut, ang;
      if (kind === 'arm_upper') { px = ar.shB[0]; py = ar.shB[1]; cxOut = ar.sX; cyOut = ar.sY; ang = ar.upperAng; }
      else if (kind === 'arm_forearm') { px = ar.elB[0]; py = ar.elB[1]; cxOut = ar.eX; cyOut = ar.eY; ang = ar.forearmAng; }
      else if (kind === 'arm_hand') { px = ar.wrB[0]; py = ar.wrB[1]; cxOut = ar.wX; cyOut = ar.wY; ang = ar.handAng; }
      else { px = ar.wrB[0]; py = ar.wrB[1]; cxOut = ar.wX; cyOut = ar.wY; ang = ar.fingerAng; }
      const c = Math.cos(ang), s = Math.sin(ang);
      for (let i = 0; i < vCount; i++) {
        const dx = (baseNx[i] - px) * charAspect, dy = baseNy[i] - py;
        const nx = cxOut + (dx * c - dy * s) / charAspect;
        const ny = cyOut + (dx * s + dy * c);
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'neck') {
      for (let i = 0; i < vCount; i++) {
        let [nx, ny] = applyRoot(baseNx[i], baseNy[i]);
        const neckW = smoothstep(0.225, 0.178, ny);
        nx += (skullDx - Math.sin(headAngle) * 0.008) * neckW;
        ny += (skullDy - Math.max(0, st.headY) * 0.009 - Math.abs(st.headZ) * 0.004) * neckW;
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'torso_base' || kind === 'bust' || kind === 'torso_front') {
      const isBust = kind === 'bust';
      const depth = param.depth || 1.0;
      for (let i = 0; i < vCount; i++) {
        let nx = baseNx[i], ny = baseNy[i];
        const chest = Math.exp(-(((ny - 0.295) / 0.085) ** 2)) * Math.exp(-(((nx - 0.5) / 0.14) ** 2));
        const bustBoost = isBust ? 1.55 : 1.0;
        ny += st.chestY * 0.0068 * chest * bustBoost - (isBust ? breath * 0.0024 : 0);
        nx += (nx - 0.5) * (breath * 0.015 * chest * bustBoost);
        if (Math.abs(st.bodyTurn) > 0.002) {
          const cp = Math.exp(-(((nx - 0.5) / 0.15) ** 2));
          nx += st.bodyTurn * 0.0165 * cp * depth;
        }
        [nx, ny] = applyRoot(nx, ny);
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'ribbon_tail') {
      // Independent silky black bow tails swinging freely from the ribbon knot!
      const side = param.side || 1;
      const swayAng = clamp(st.ribbonX * 0.18 + st.wind * 0.14 + Math.sin(t * 2.8 + side) * (0.018 + Math.abs(st.wind) * 0.03), -0.35, 0.35);
      const liftY = st.ribbonY * 0.006;
      const c = Math.cos(swayAng), s = Math.sin(swayAng);
      for (let i = 0; i < vCount; i++) {
        const lv = localUv[i * 2 + 1];
        const dx = (baseNx[i] - ribB[0]) * charAspect;
        const dy = baseNy[i] - ribB[1];
        // Progressive bend along tail length so top stays locked under knot while tips swing!
        const a = swayAng * smoothstep(0.05, 0.92, lv);
        const ca = Math.cos(a), sa = Math.sin(a);
        const nx = ribX + (dx * ca - dy * sa) / charAspect + st.wind * 0.006 * lv * lv;
        const ny = ribY + (dx * sa + dy * ca) + liftY * lv;
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'ear') {
      // Ears sit behind jawline and exhibit counter-parallax during head turn!
      const side = param.side || 1;
      for (let i = 0; i < vCount; i++) {
        let nx = baseNx[i] + skullDx - st.headX * 0.0045;
        let ny = baseNy[i] + skullDy + st.headY * 0.0022;
        // Tuck receding ear gently inward
        if (st.headX * side > 0) nx -= side * Math.abs(st.headX) * 0.003;
        [nx, ny] = applyHead(nx, ny);
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'face_base') {
      for (let i = 0; i < vCount; i++) {
        const u = localUv[i * 2], v = localUv[i * 2 + 1];
        let nx = baseNx[i], ny = baseNy[i];
        const [pdx, pdy] = faceParallax(nx, ny, st, 1.0);
        const chinAnchor = smoothstep(0.96, 0.72, v);
        nx += skullDx + pdx;
        ny += skullDy + pdy * chinAnchor;
        if (st.mouthOpen > 0.01) {
          const jawW = smoothstep(0.74, 0.88, v) * smoothstep(0.98, 0.86, v) * Math.exp(-(((u - 0.5) / 0.25) ** 2));
          ny += st.mouthOpen * 0.0036 * jawW;
        }
        [nx, ny] = applyHead(nx, ny);
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'blush' || kind === 'face_feat') {
      const depth = param.depth || 1.08;
      const [pdx, pdy] = faceParallax(cx, cy, st, depth);
      for (let i = 0; i < vCount; i++) {
        let nx = baseNx[i] + skullDx + pdx;
        let ny = baseNy[i] + skullDy + pdy;
        [nx, ny] = applyHead(nx, ny);
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'mouth_closed') {
      const [pdx, pdy] = faceParallax(cx, cy, st, 1.15);
      for (let i = 0; i < vCount; i++) {
        const u = localUv[i * 2];
        const corner = Math.abs(u - 0.5) * 2.0; // 0 center, 1 corners
        let nx = baseNx[i] + skullDx + pdx + Math.sign(u - 0.5) * st.smile * 0.0016 * corner;
        let ny = baseNy[i] + skullDy + pdy - st.smile * 0.0022 * corner * corner;
        [nx, ny] = applyHead(nx, ny);
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'mouth_open') {
      const [pdx, pdy] = faceParallax(cx, cy, st, 1.15);
      const sx = lerp(0.68, 1.05, st.mouthOpen) * (1.0 - speech.round * 0.20 + speech.spread * 0.16);
      const sy = clamp(st.mouthOpen * 1.12, 0.18, 1.20) * (1.0 + speech.round * 0.14 - speech.spread * 0.16);
      for (let i = 0; i < vCount; i++) {
        let nx = cx + (baseNx[i] - cx) * sx + skullDx + pdx;
        let ny = cy + (baseNy[i] - cy) * sy + skullDy + pdy + st.mouthOpen * 0.0014;
        [nx, ny] = applyHead(nx, ny);
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'eye_sclera' || kind === 'eye_iris' || kind === 'eye_hl' || kind === 'eye_lash' || kind === 'closed_eye') {
      const isL = param.side === 'L';
      const eyeOpen = isL ? st.eyeL : st.eyeR;
      const close = 1 - eyeOpen;
      const [pdx, pdy] = faceParallax(cx, cy, st, kind === 'eye_lash' || kind === 'closed_eye' ? 1.12 : 1.05);
      // Real translating iris & shimmering catchlights clamped cleanly inside eye socket!
      let gazeX = 0, gazeY = 0;
      if (kind === 'eye_iris') {
        gazeX = st.eyeX * 0.0046 * (1 - close * 0.7);
        gazeY = -st.eyeY * 0.0032 * (1 - close * 0.7);
      } else if (kind === 'eye_hl') {
        gazeX = st.eyeX * 0.0052 * (1 - close * 0.7) + Math.sin(t * 3.1 + (isL ? 0 : 1.2)) * 0.0004;
        gazeY = -st.eyeY * 0.0036 * (1 - close * 0.7) + Math.cos(t * 2.6 + (isL ? 0 : 1.2)) * 0.0003;
      }
      const squashY = (kind === 'eye_iris' || kind === 'eye_sclera' || kind === 'eye_hl') ? lerp(1.0, 0.55, clamp(close * 1.4, 0, 1)) : 1.0;
      const smileLift = (kind === 'eye_lash' || kind === 'closed_eye') ? Math.max(0, st.smile) * 0.0009 : 0;
      for (let i = 0; i < vCount; i++) {
        const lv = localUv[i * 2 + 1];
        let nx = baseNx[i] + skullDx + pdx + gazeX;
        let ny = cy + (baseNy[i] - cy) * squashY + skullDy + pdy + gazeY;
        if (kind === 'eye_lash' && close > 0.01) {
          // Slight natural downward dip of upper lash right before artist-drawn closed-lid snap
          ny += smoothstep(0.65, 0.10, lv) * Math.sin(close * Math.PI) * 0.0022;
        }
        if (smileLift > 0) ny -= smoothstep(0.45, 0.95, lv) * smileLift;
        [nx, ny] = applyHead(nx, ny);
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'brow') {
      const isL = param.side === 'L';
      const [pdx, pdy] = faceParallax(cx, cy, st, 1.16);
      const lift = st.browY * 0.0036;
      const furrow = st.browY < 0 ? -st.browY * 0.0022 : 0;
      for (let i = 0; i < vCount; i++) {
        const u = localUv[i * 2];
        const inner = isL ? u : (1 - u); // 1 near nose bridge, 0 outer temple
        let nx = baseNx[i] + skullDx + pdx;
        let ny = baseNy[i] + skullDy + pdy - lift + furrow * inner;
        [nx, ny] = applyHead(nx, ny);
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'front_hair_crown') {
      for (let i = 0; i < vCount; i++) {
        const lv = localUv[i * 2 + 1];
        let nx = baseNx[i] + skullDx + st.headX * 0.015 * smoothstep(0.10, 0.70, lv);
        let ny = baseNy[i] + skullDy - st.headY * 0.004 * smoothstep(0.10, 0.70, lv);
        [nx, ny] = applyHead(nx, ny);
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'bang') {
      const idx = param.idx || 0;
      const phase = idx * 0.92;
      const swayGain = 0.85 + Math.abs(idx - 3) * 0.08;
      for (let i = 0; i < vCount; i++) {
        const lv = localUv[i * 2 + 1], tip = lv * lv;
        const breeze = Math.sin(t * 2.9 + phase - lv * 3.2) * (0.0018 + Math.abs(st.wind) * 0.0052) * swayGain;
        let nx = baseNx[i] + skullDx + st.headX * 0.017 * smoothstep(0.05, 0.65, lv);
        let ny = baseNy[i] + skullDy - st.headY * 0.0042 * smoothstep(0.05, 0.65, lv);
        nx += (st.frontX * 0.017 * swayGain + st.wind * 0.011 + breeze) * tip;
        ny += (st.frontY * 0.0085 + Math.abs(st.frontX) * 0.0025) * tip;
        [nx, ny] = applyHead(nx, ny);
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'sidelock') {
      const side = param.side || 1;
      const outerBoost = param.layer === 0 ? 1.15 : 0.88;
      const phase = side * 1.1 + (param.layer || 0) * 0.9;
      for (let i = 0; i < vCount; i++) {
        const lv = localUv[i * 2 + 1], tip = lv * lv;
        const breeze = Math.sin(t * 2.5 + phase - lv * 4.2) * (0.0024 + Math.abs(st.wind) * 0.0072) * outerBoost;
        let nx = baseNx[i] + skullDx + st.headX * 0.018 * smoothstep(0.08, 0.45, lv);
        let ny = baseNy[i] + skullDy - st.headY * 0.0042 * smoothstep(0.08, 0.45, lv);
        nx += (st.frontX * 0.028 * outerBoost + st.wind * 0.018 * outerBoost + breeze) * tip;
        ny += (st.frontY * 0.014 + Math.abs(st.frontX) * 0.004) * tip;
        [nx, ny] = applyHead(nx, ny);
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    } else if (kind === 'hair_ribbon') {
      const side = param.side || 1;
      const jiggle = st.hairBowX * 0.14 + st.wind * 0.10 + Math.sin(t * 3.4 + side) * (0.015 + Math.abs(st.wind) * 0.025);
      const c = Math.cos(jiggle), s = Math.sin(jiggle);
      const px = cx - side * layer.bw * 0.25, py = cy - layer.bh * 0.22;
      for (let i = 0; i < vCount; i++) {
        const dx = (baseNx[i] - px) * charAspect, dy = baseNy[i] - py;
        let nx = px + (dx * c - dy * s) / charAspect + skullDx + st.headX * 0.014;
        let ny = py + (dx * s + dy * c) + skullDy - st.headY * 0.003;
        [nx, ny] = applyHead(nx, ny);
        posArr[i * 2] = (nx - 0.5) * charAspect; posArr[i * 2 + 1] = 0.5 - ny;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, layer.posBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, posArr);
  }

  function layerRenderParams(layer, st, rig) {
    const {kind, param = {}} = layer;
    let alpha = 1.0, shade = 1.0, dirLight = 0.0;
    if (kind === 'blush') {
      alpha = clamp(st.blush, 0, 1);
    } else if (kind === 'mouth_open') {
      alpha = smoothstep(0.03, 0.14, st.mouthOpen);
    } else if (kind === 'mouth_closed') {
      alpha = 1.0 - smoothstep(0.05, 0.18, st.mouthOpen);
    } else if (kind === 'eye_sclera' || kind === 'eye_iris' || kind === 'eye_hl' || kind === 'eye_lash') {
      const cl = 1.0 - (param.side === 'L' ? st.eyeL : st.eyeR);
      alpha = 1.0 - smoothstep(0.26, 0.44, cl);
      if (kind === 'eye_hl') alpha *= 0.92 + 0.08 * Math.sin(performance.now() * 0.005);
    } else if (kind === 'closed_eye') {
      const cl = 1.0 - (param.side === 'L' ? st.eyeL : st.eyeR);
      alpha = smoothstep(0.26, 0.44, cl);
    } else if (kind === 'face_base') {
      dirLight = st.headX;
    } else if (kind === 'torso_base') {
      dirLight = st.bodyTurn;
    } else if (kind === 'arm_upper' || kind === 'arm_forearm' || kind === 'arm_hand' || kind === 'arm_fingers') {
      shade = rig.arms[param.side].shade;
    } else if (kind === 'leg_upper') {
      shade = rig.legs[param.side].upperShade;
    } else if (kind === 'leg_lower' || kind === 'leg_shoe') {
      shade = rig.legs[param.side].lowerShade;
    }
    return {alpha, shade, dirLight};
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
    const effBX = clamp(m.bodyX + ptr.x * 0.20, -1, 1);
    const effBZ = clamp(m.bodyZ + ptr.x * 0.10, -1, 1);

    const vHX = (effHX - prevHX) / dt, vHY = (effHY - prevHY) / dt, vHZ = (effHZ - prevHZ) / dt, vBX = (effBX - prevBX) / dt;
    const vJump = (m.jumpY - prevJump) / dt;
    prevHX = effHX; prevHY = effHY; prevHZ = effHZ; prevBX = effBX; prevJump = m.jumpY;

    const blinkMult = 1 - stepBlink(dt);
    const st = {
      headX: effHX, headY: effHY, headZ: effHZ, bodyX: effBX, bodyZ: effBZ,
      bodyTurn: m.bodyTurn, jumpY: m.jumpY, crouch: m.crouch, skirtFlare: m.skirtFlare, wind: m.wind,
      armR: m.armR, armL: m.armL, elbowR: m.elbowR, elbowL: m.elbowL, wristR: m.wristR, wristL: m.wristL,
      hipR: m.hipR, hipL: m.hipL, kneeR: m.kneeR, kneeL: m.kneeL,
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
      ribbonX: springs.ribbonX.step(dt, -effBZ * 0.40 + m.wind * 0.45, -vBX * 22 - vHX * 10),
      ribbonY: springs.ribbonY.step(dt, 0, vJump * 120),
      hairBowX: springs.hairBowX.step(dt, -effHZ * 0.30 + m.wind * 0.30, -vHZ * 14 - vHX * 12),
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
    const rig = computeRig(st, t);

    gl.useProgram(meshProg);
    gl.uniform3f(uMesh.uCam, cam.x, cam.y, cam.zoom);
    gl.uniform1f(uMesh.uViewAspect, viewAspect);
    gl.uniform1i(uMesh.uTex, 0);

    let boundAtlas = null;
    const drawOne = (msh) => {
      const {alpha, shade, dirLight} = layerRenderParams(msh, st, rig);
      if (alpha < 0.008) return;
      deformMesh(msh, st, rig, t);
      if (boundAtlas !== msh.atlas) {
        boundAtlas = msh.atlas;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, atlasTex[boundAtlas]);
      }
      gl.uniform1f(uMesh.uShade, shade);
      gl.uniform1f(uMesh.uAlpha, alpha);
      gl.uniform1f(uMesh.uDirLight, dirLight);
      gl.bindVertexArray(msh.vao);
      gl.drawElements(gl.TRIANGLES, msh.triCount, gl.UNSIGNED_SHORT, 0);
    };

    for (const layer of layers) {
      if (hiddenLayers.has(layer.id)) continue;
      drawOne(layer);
      // Draw artist-drawn closed eye patch right above eye_L_lash / eye_R_lash when blinking/winking!
      if (layer.id === 'eye_L_lash' && closedMeshes.L) drawOne(closedMeshes.L);
      if (layer.id === 'eye_R_lash' && closedMeshes.R) drawOne(closedMeshes.R);
    }

    if (showMesh) {
      gl.useProgram(wireProg);
      gl.uniform3f(uWireCam, cam.x, cam.y, cam.zoom);
      gl.uniform1f(uWireAspect, viewAspect);
      for (const layer of layers) {
        if (hiddenLayers.has(layer.id)) continue;
        const {alpha} = layerRenderParams(layer, st, rig);
        if (alpha < 0.05) continue;
        gl.uniform3fv(uWireColor, layer.meshColor);
        gl.bindVertexArray(layer.wireVao);
        gl.drawElements(gl.LINES, layer.wireCount, gl.UNSIGNED_SHORT, 0);
      }
    }
  }

  async function ensureLoaded() {
    if (!readyPromise) {
      readyPromise = (async () => {
        const loadImg = url => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
        manifest = await (await fetch('./character/live2d/manifest.json')).json();
        charAspect = manifest.canvas.width / manifest.canvas.height;
        const [headImg, bodyImg] = await Promise.all([loadImg(manifest.atlases.head.url), loadImg(manifest.atlases.body.url)]);
        atlasTex = {head: createAtlasTex(headImg), body: createAtlasTex(bodyImg)};
        layers = manifest.layers.map(d => buildMesh(d, manifest.atlases[d.atlas]));
        if (manifest.closedEyes) {
          closedMeshes = {
            L: buildMesh({id: 'closed_eye_L', atlas: 'head', kind: 'closed_eye', cols: 10, rows: 8, bounds: manifest.closedEyes.L.bounds, atlasRect: manifest.closedEyes.L.atlasRect, meshColor: [0.35, 0.90, 0.75], param: {side: 'L'}}, manifest.atlases.head),
            R: buildMesh({id: 'closed_eye_R', atlas: 'head', kind: 'closed_eye', cols: 10, rows: 8, bounds: manifest.closedEyes.R.bounds, atlasRect: manifest.closedEyes.R.atlasRect, meshColor: [0.35, 0.90, 0.75], param: {side: 'R'}}, manifest.atlases.head),
          };
        }
        for (const cb of readyCallbacks) cb(layers);
        readyCallbacks.length = 0;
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
        lastTs = performance.now();
        if (!rafId) rafId = requestAnimationFrame(loop);
      } else if (rafId) {
        cancelAnimationFrame(rafId); rafId = 0;
      }
    },
    setView(next, immediate = false) {
      view = next === 'full' ? 'full' : 'portrait';
      zoomFactor = 1;
      Object.assign(camGoal, CAM[view]);
      if (immediate) Object.assign(cam, camGoal);
    },
    setDialogueExpression(expr) { dialogueExpr = PRESETS[expr] ? expr : 'neutral'; },
    setPreviewExpression(expr) { previewExpr = expr === 'neutral' ? null : (PRESETS[expr] ? expr : null); },
    setMotion(name) { activeMotion = name || 'idle'; motionT = 0; },
    setSpeech(open, round = 0, spread = 0) { speech.open = open; speech.round = round; speech.spread = spread; },
    setShowMesh(show) { showMesh = !!show; },
    getLayers() {
      return layers.map(l => ({id: l.id, label: l.label, group: l.group, cols: l.cols, rows: l.rows, visible: !hiddenLayers.has(l.id)}));
    },
    setLayerVisible(id, visible) {
      if (visible) hiddenLayers.delete(id);
      else hiddenLayers.add(id);
    },
    setAllLayersVisible(visible) {
      if (visible) hiddenLayers.clear();
      else layers.forEach(l => hiddenLayers.add(l.id));
    },
    onReady(cb) {
      if (layers.length) cb(layers);
      else readyCallbacks.push(cb);
    },
  };
}
