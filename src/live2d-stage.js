import {createBlinker} from './stage-utils.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

class Spring {
  constructor(k, c) { this.k = k; this.c = c; this.x = 0; this.v = 0; }
  step(dt, goal = 0, impulse = 0) {
    this.v = clamp(this.v + (-this.k * (this.x - goal) - this.c * this.v + impulse) * dt, -10, 10);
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
in vec2 vUv; uniform vec2 uMouse; out vec4 fragColor;
void main() {
  vec3 topC = vec3(0.118, 0.129, 0.173), midC = vec3(0.155, 0.165, 0.215), botC = vec3(0.102, 0.112, 0.155);
  vec3 col = vUv.y > 0.5 ? mix(midC, topC, (vUv.y - 0.5) * 2.0) : mix(botC, midC, vUv.y * 2.0);
  vec2 gc = vec2(0.50 + uMouse.x * 0.05, 0.58 + uMouse.y * 0.04);
  col += vec3(0.055, 0.062, 0.110) * exp(-dot(vUv - gc, vUv - gc) * 2.8);
  float vig = smoothstep(1.22, 0.25, length((vUv - 0.5) * vec2(1.2, 1.05)));
  fragColor = vec4(col * mix(0.86, 1.0, vig), 1.0);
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
uniform int uIsFace;
uniform float uBlush, uMouthOpen, uMouthRound, uMouthSpread, uEyeCloseL, uEyeCloseR, uSmile;
uniform vec4 uLeftEye, uRightEye, uMouth, uLeftCheek, uRightCheek;
out vec4 fragColor;

void main() {
  vec4 col = texture(uTex, vUv);
  if (col.a < 0.015) discard;

  if (uIsFace == 1) {
    // Pixel-aligned artist-drawn Genshin closed-eye blend per eye (zero procedural lash artifacts)
    if (uEyeCloseL > 0.02 || uEyeCloseR > 0.02) {
      vec4 closed = texture(uClosedTex, vUv);
      for (int i = 0; i < 2; i++) {
        vec4 e = i == 0 ? uLeftEye : uRightEye;
        float cl = i == 0 ? uEyeCloseL : uEyeCloseR;
        if (cl > 0.02) {
          vec2 d = (vUv - e.xy) / (e.zw * vec2(1.52, 1.58));
          float mask = smoothstep(1.22, 0.68, length(d));
          col.rgb = mix(col.rgb, closed.rgb, mask * smoothstep(0.18, 0.55, cl));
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
  const uMesh = Object.fromEntries(['uCam', 'uViewAspect', 'uTex', 'uClosedTex', 'uIsFace', 'uBlush', 'uMouthOpen', 'uMouthRound', 'uMouthSpread', 'uEyeCloseL', 'uEyeCloseR', 'uSmile', 'uLeftEye', 'uRightEye', 'uMouth', 'uLeftCheek', 'uRightCheek'].map(n => [n, gl.getUniformLocation(meshProg, n)]));
  const uWireCam = gl.getUniformLocation(wireProg, 'uCam');
  const uWireAspect = gl.getUniformLocation(wireProg, 'uViewAspect');
  const uWireColor = gl.getUniformLocation(wireProg, 'uColor');

  let manifest = null, charAspect = 9 / 16, layers = [], readyPromise = null;
  let active = false, showMesh = false, rafId = 0, view = 'portrait', zoomFactor = 1;
  let previewExpr = null, dialogueExpr = 'neutral';
  const cam = {...CAM.portrait}, camGoal = {...CAM.portrait};
  const ptr = {x: 0, y: 0, tx: 0, ty: 0, dragging: false, lx: 0, ly: 0};
  const state = {...PRESETS.neutral}, target = {...PRESETS.neutral};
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
    const bodyAngle = st.bodyZ * 0.055, headAngle = st.headZ * 0.18 + bodyAngle * 0.55;
    const cB = Math.cos(bodyAngle), sB = Math.sin(bodyAngle), cH = Math.cos(headAngle), sH = Math.sin(headAngle);
    const breath = Math.sin(t * 1.9) * 0.55;
    const headBodyDx = st.bodyX * 0.015 + Math.sin(bodyAngle) * (byP - hyP) * 0.22;
    const headBodyDy = -breath * 0.0022;
    // Shared rigid skull offset (keeps crown, face, chin, and neck locked as one cohesive head)
    const skullDx = st.headX * 0.007;
    const skullDy = -st.headY * 0.0025;

    for (let i = 0; i < vCount; i++) {
      const u = baseUv[i * 2], v = baseUv[i * 2 + 1];
      let nx = baseNx[i], ny = baseNy[i], su = u, sv = v;

      if (id === 'body') {
        const upper = smoothstep(0.80, 0.18, ny);
        const chest = Math.exp(-(((ny - 0.295) / 0.085) ** 2)) * Math.exp(-(((nx - 0.5) / 0.16) ** 2));
        const skirt = smoothstep(0.37, 0.68, ny) * smoothstep(0.75, 0.62, ny);
        ny -= breath * 0.0036 * smoothstep(0.38, 0.21, ny) - st.chestY * 0.006 * chest;
        nx += (nx - 0.5) * breath * 0.014 * chest + (st.skirtX * 0.014 + Math.sin(t * 2.4 + nx * 12) * 0.0028) * skirt;
        const dx = (nx - bxP) * charAspect, dy = ny - byP;
        nx = bxP + (dx * cB - dy * sB) / charAspect + st.bodyX * 0.018 * upper;
        ny = byP + (dx * sB + dy * cB);
        // Lock neck top seamlessly behind the chin in ALL head X/Y/Z poses (prevents floating-head gap!)
        const neckW = smoothstep(0.218, 0.176, ny) * Math.exp(-(((nx - 0.5) / 0.11) ** 2));
        nx += skullDx * neckW;
        ny += (skullDy - Math.max(0, st.headY) * 0.009 - Math.abs(st.headZ) * 0.003) * neckW;
      } else {
        if (id === 'face') {
          const cx = lm.centerX, side = u - cx;
          // True 2.5D spherical feature shift INSIDE the face silhouette (chin & skull outline stay anchored!)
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
          // Crown (v < 0.25) stays tightly locked to skull; bangs/side-locks get subtle foreground depth & physics
          const crownFree = smoothstep(0.10, 0.42, v);
          const hang = smoothstep(0.22, 0.96, v), tip = hang * hang;
          const breeze = Math.sin(t * 2.6 + u * 6.5 - v * 4.0) * 0.0022;
          nx += skullDx + st.headX * 0.0075 * crownFree;
          ny += skullDy - st.headY * 0.0042 * crownFree;
          nx += (st.frontX * 0.024 + breeze) * tip;
          ny += (st.frontY * 0.009 + Math.abs(st.frontX) * 0.003) * tip;
        } else if (id === 'back_hair') {
          // Upper crown (v < 0.20) stays 100% locked to skull & front_hair; only lower flowing hair gets back-depth parallax & sway
          const lowerHair = smoothstep(0.18, 0.46, v);
          const hang = smoothstep(0.18, 0.96, v), tip = hang * hang;
          const springX = lerp(st.backLX, st.backRX, smoothstep(0.38, 0.62, u));
          const wave = Math.sin(t * 2.1 - v * 7.0 + u * 5.0) * 0.0038 + Math.sin(t * 3.4 - v * 11.0 - u * 3.0) * 0.0013;
          nx += skullDx - st.headX * 0.011 * lowerHair;
          ny += skullDy + st.headY * 0.005 * lowerHair;
          nx += (springX * 0.038 + wave) * tip;
          ny += (st.backY * 0.010 + Math.abs(springX) * 0.004) * tip;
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

  let lastTs = 0, prevHX = 0, prevHY = 0, prevHZ = 0, prevBX = 0;
  function loop(now) {
    if (!active) { rafId = 0; return; }
    rafId = requestAnimationFrame(loop);
    const dt = clamp((now - lastTs) * 0.001, 0.001, 0.033), t = now * 0.001;
    lastTs = now;
    if (!layers.length) return;
    resize();

    const preset = PRESETS[previewExpr || dialogueExpr] || PRESETS.neutral;
    Object.assign(target, preset);
    const pr = 1 - Math.exp(-dt * 8), er = 1 - Math.exp(-dt * 18), cr = 1 - Math.exp(-dt * 11);
    for (const k of Object.keys(state)) state[k] = lerp(state[k], target[k], k === 'eyeL' || k === 'eyeR' ? er : pr);
    ptr.x = lerp(ptr.x, ptr.tx, pr); ptr.y = lerp(ptr.y, ptr.ty, pr);

    const idleX = Math.sin(t * 0.58) * 0.08, idleY = Math.cos(t * 0.44) * 0.05;
    const effHX = clamp(state.headX + (ptr.x + idleX) * 0.62, -1, 1);
    const effHY = clamp(state.headY + (ptr.y + idleY) * 0.50, -1, 1);
    const effHZ = clamp(state.headZ - ptr.x * 0.20 + Math.sin(t * 0.85) * 0.04, -1, 1);
    const effBX = clamp(ptr.x * 0.25, -1, 1), effBZ = clamp(ptr.x * 0.14, -1, 1);

    const vHX = (effHX - prevHX) / dt, vHY = (effHY - prevHY) / dt, vHZ = (effHZ - prevHZ) / dt, vBX = (effBX - prevBX) / dt;
    prevHX = effHX; prevHY = effHY; prevHZ = effHZ; prevBX = effBX;

    const blinkMult = 1 - stepBlink(dt);
    const st = {
      headX: effHX, headY: effHY, headZ: effHZ, bodyX: effBX, bodyZ: effBZ,
      eyeL: clamp(state.eyeL * blinkMult, 0, 1), eyeR: clamp(state.eyeR * blinkMult, 0, 1),
      eyeX: clamp(state.eyeX + ptr.x * 0.62, -1, 1), eyeY: clamp(state.eyeY + ptr.y * 0.50, -1, 1),
      browY: state.browY, mouthOpen: clamp(Math.max(state.mouthOpen, speech.open), 0, 1),
      smile: state.smile, blush: state.blush,
      frontX: springs.frontX.step(dt, -effHZ * 0.35, -vHX * 13 - vHZ * 9),
      frontY: springs.frontY.step(dt, 0, vHY * 7),
      backLX: springs.backLX.step(dt, -effHZ * 0.45, -vHX * 15 - vBX * 11),
      backRX: springs.backRX.step(dt, -effHZ * 0.45, -vHX * 14 - vBX * 10),
      backY:  springs.backY.step(dt, 0, vHY * 6),
      chestY: springs.chestY.step(dt, 0, vHY * 4),
      skirtX: springs.skirtX.step(dt, 0, -vBX * 20),
    };

    cam.x = lerp(cam.x, camGoal.x, cr); cam.y = lerp(cam.y, camGoal.y, cr); cam.zoom = lerp(cam.zoom, camGoal.zoom * zoomFactor, cr);
    const viewAspect = canvas.width / Math.max(1, canvas.height);

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.useProgram(bgProg); gl.uniform2f(uBgMouse, ptr.x, ptr.y);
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
    gl.uniform4fv(uMesh.uLeftEye, lm.leftEye); gl.uniform4fv(uMesh.uRightEye, lm.rightEye);
    gl.uniform4fv(uMesh.uMouth, lm.mouth); gl.uniform4fv(uMesh.uLeftCheek, lm.leftCheek); gl.uniform4fv(uMesh.uRightCheek, lm.rightCheek);

    for (const layer of layers) {
      deformLayer(layer, st, t);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, layer.tex);
      if (layer.closedTex) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, layer.closedTex); }
      gl.uniform1i(uMesh.uIsFace, layer.id === 'face' ? 1 : 0);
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
    setShowMesh(v) { showMesh = Boolean(v); },
  };
}
