/* 一竿风月 · 池塘壁纸 —— WebGL2 渲染（斜俯视）
   世界：水面是一张平面，坐标用“世界像素”（x 向右，z 朝向镜头，y 向上）。
   通道：水波模拟 → 光照图 → 水下层（池底、锦鲤、倒影）→ 水面层（落叶、咬钩光圈）
        —— 以上都画在俯视的世界贴图里 ——
        → 屏幕：每个像素沿视线打到水面，取世界贴图合成水面（折射、光晕、光斑、光纹、波峰高光）
        → 3D 乌篷小舟、渔翁、桨、渔竿（卡通着色 + 描边）→ 鱼线、浮漂、萤火、浮尘
        → 泛光 → 天光光柱、色调映射 → 屏幕
   交互：鼠标划过荡出涟漪；点击水面，渔翁划船过去；浮漂被拖下水时点击提竿。 */
(function () {
  'use strict';
  const C = window.POND_CONFIG;
  const S = C.settings;
  const A = window.POND_ASSETS;
  const META = window.POND_META;
  const BM = META.boat;
  const B3 = window.BOAT3D;
  const canvas = document.getElementById('c');
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
  if (!gl) {
    document.getElementById('msg').textContent = '当前环境不支持 WebGL2';
    return;
  }
  const floatOK = !!gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('OES_texture_float_linear');
  const MAXTEX = gl.getParameter(gl.MAX_TEXTURE_SIZE);

  /* ================================================================ 矩阵 */
  const m4 = {
    mul(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
      }
      return o;
    },
    persp(fy, asp, n, f) {
      const t = 1 / Math.tan(fy / 2), o = new Float32Array(16);
      o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = (2 * f * n) / (n - f);
      return o;
    },
    look(e, c, up) {
      const f = norm3([c[0] - e[0], c[1] - e[1], c[2] - e[2]]);
      const s = norm3(cross3(f, up)), u = cross3(s, f);
      return new Float32Array([s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -dot3(s, e), -dot3(u, e), dot3(f, e), 1]);
    },
    inv(m) {
      const a = m, o = new Float32Array(16);
      const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4];
      const b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6];
      const b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12];
      const b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
      const d = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
      o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * d; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * d;
      o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * d; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * d;
      o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * d; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * d;
      o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * d; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * d;
      o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * d; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * d;
      o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * d; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * d;
      o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * d; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * d;
      o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * d; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * d;
      return o;
    },
    xf(m, v) {
      return [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12] * v[3], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13] * v[3],
        m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * v[3], m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15] * v[3]];
    },
    // 平移 · 绕 y 转（让局部 +x 指向世界 (cos h, sin h)）· 均匀缩放
    trs(x, y, z, h, k, pitch) {
      const c = Math.cos(h), s = Math.sin(h);
      const cp = Math.cos(pitch || 0), sp = Math.sin(pitch || 0);
      // 先绕 z 俯仰（+x 端朝下为正），再绕 y
      return new Float32Array([
        c * cp * k, -sp * k, s * cp * k, 0,
        c * sp * k, cp * k, s * sp * k, 0,
        -s * k, 0, c * k, 0,
        x, y, z, 1]);
    },
  };
  function norm3(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

  /* ================================================================ GL 小工具 */
  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => i + 1 + ': ' + l).join('\n'));
    return s;
  }
  function program(vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i);
      u[info.name.replace('[0]', '')] = gl.getUniformLocation(p, info.name);
    }
    return { p, u };
  }
  function texture(w, h, internal, format, type, filter) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  function target(w, h, kind, depth) {
    let t;
    if (kind === 'sim') t = texture(w, h, gl.RG16F, gl.RG, gl.HALF_FLOAT, gl.LINEAR);
    else if (kind === 'hdr' && floatOK) t = texture(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR);
    else t = texture(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    let rb = null;
    if (depth) {
      rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { t, f, w, h, rb };
  }
  function imageTexture(img, mip) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

  /* ================================================================ 着色器 */
  const HEAD = '#version 300 es\nprecision highp float;\n';
  const VS_FULL = HEAD + 'in vec2 aPos; out vec2 vUv; void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }';
  const TO_CLIP = 'gl_Position = vec4(p / uRes * 2.0 - 1.0, 0.0, 1.0); gl_Position.y = -gl_Position.y;';

  const NOISE = `
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
  `;
  // 世界像素坐标 sp；uNorm 是屏幕高度（让光斑、光晕的大小跟着屏幕走）
  const LIGHT_UNI = `
  uniform float uTime; uniform vec2 uRes; uniform vec2 uCenter; uniform float uNorm;
  uniform vec3 uAmb; uniform vec3 uGlow; uniform vec3 uSun; uniform float uEdge; uniform float uGlowR; uniform float uSplashTh;
  vec2 nrm(vec2 sp){ return sp / uNorm; }
  `;
  const FS_LIGHTMAP = HEAD + LIGHT_UNI + NOISE + `
  in vec2 vUv; out vec4 o;
  float splashField(vec2 sp){
    vec2 p = nrm(sp), c = nrm(uCenter);
    float t = uTime;
    vec2 ax = normalize(vec2(-0.5, 0.86));
    vec2 d = p - (c + vec2(-0.14, 0.16));
    float along = dot(d, ax), across = dot(d, vec2(ax.y, -ax.x));
    float region = exp(-pow(along / 0.3, 2.0) - pow(across / 0.13, 2.0));
    vec2 d2 = p - (c + vec2(0.46, -0.3));
    region = max(region, 0.8 * exp(-dot(d2, d2) / 0.01));
    vec2 d3 = p - (c + vec2(0.55, 0.26));
    region = max(region, 0.7 * exp(-dot(d3, d3) / 0.01));
    vec2 q = p * 4.6;
    q += 0.6 * vec2(fbm(q * 0.8 + vec2(t * 0.03, 1.7)), fbm(q * 0.8 + vec2(4.1, -t * 0.025)));
    float n = fbm(q + vec2(t * 0.012, -t * 0.009));
    float n2 = fbm(q * 2.7 + vec2(3.3, -t * 0.02));
    float holes = fbm(p * 16.0 + vec2(-t * 0.02, t * 0.015));
    return region * 1.08 + (n - 0.5) * 0.85 + (n2 - 0.5) * 0.5 - smoothstep(0.5, 0.68, holes) * 0.62;
  }
  float dappleField(vec2 sp){
    vec2 p = nrm(sp);
    float n = fbm(p * 12.0 + vec2(uTime * 0.02, -uTime * 0.017));
    float m = fbm(p * 2.0 + 9.0 + uTime * 0.006);
    vec2 d = (p - nrm(uCenter)) * vec2(0.8, 1.0);
    return n * smoothstep(0.42, 0.68, m) * smoothstep(0.95, 0.25, length(d));
  }
  void main(){
    vec2 sp = vec2(vUv.x, 1.0 - vUv.y) * uRes;
    o = vec4(clamp(splashField(sp) * 0.4 + 0.3, 0.0, 1.0), dappleField(sp), 0.0, 1.0);
  }`;
  const LIGHT = LIGHT_UNI + `
  uniform sampler2D uLightMap;
  vec2 wuv(vec2 sp){ return vec2(sp.x / uRes.x, 1.0 - sp.y / uRes.y); }
  // 卡通分档：连续的明暗变成几档硬边色阶
  float toon(float x, float n){ float q = max(x, 0.0) * n; return (floor(q) + smoothstep(0.3, 0.7, fract(q))) / n; }
  vec4 lmap(vec2 sp){ return texture(uLightMap, wuv(sp)); }
  float splashOf(vec4 m){ return smoothstep(uSplashTh, uSplashTh + 0.018, (m.r - 0.3) / 0.4); }
  float dappleOf(vec4 m){ return smoothstep(0.6, 0.625, m.g); }
  float glow(vec2 sp){ vec2 d = (nrm(sp) - nrm(uCenter)) * vec2(0.78, 1.0); float r2 = dot(d, d) / (uGlowR * uGlowR);
    return exp(-r2) + 0.3 * exp(-r2 * 0.22); }
  float canopy(vec2 sp){ vec2 d = (nrm(sp) - nrm(uCenter)); return smoothstep(1.05, 0.12, length(d * vec2(0.72, 0.95))); }
  vec3 lightAt(vec2 sp, float sunK){
    vec4 m = lmap(sp);
    return (uAmb + uGlow * toon(glow(sp), 4.0) + uSun * (splashOf(m) + dappleOf(m) * 0.75) * sunK) * mix(uEdge, 1.0, toon(canopy(sp), 4.0));
  }
  `;

  const FS_SIM = HEAD + `
  in vec2 vUv; out vec4 o;
  uniform sampler2D uPrev; uniform vec2 uTexel; uniform float uC2; uniform float uDamp; uniform vec2 uSimRes;
  uniform vec4 uDrops[24]; uniform int uN;
  void main(){
    vec4 c = texture(uPrev, vUv);
    float h = c.r, p = c.g;
    vec2 l = texture(uPrev, vUv - vec2(uTexel.x, 0.0)).rg;
    vec2 r = texture(uPrev, vUv + vec2(uTexel.x, 0.0)).rg;
    vec2 d = texture(uPrev, vUv - vec2(0.0, uTexel.y)).rg;
    vec2 u = texture(uPrev, vUv + vec2(0.0, uTexel.y)).rg;
    float lh = l.x + r.x + d.x + u.x - 4.0 * h;
    float lp = l.y + r.y + d.y + u.y - 4.0 * p;
    float nh = (2.0 * h - p + uC2 * lh + 0.022 * (lh - lp)) * uDamp;
    vec2 cell = vUv * uSimRes;
    for (int i = 0; i < 24; i++) {
      if (i >= uN) break;
      vec4 dr = uDrops[i];
      vec2 dd = cell - dr.xy;
      float q = dot(dd, dd) / (dr.z * dr.z);
      nh += dr.w * (exp(-q) - 0.5 * exp(-q * 0.5));
    }
    vec2 e = min(vUv, 1.0 - vUv);
    nh *= mix(0.93, 1.0, smoothstep(0.0, 0.025, min(e.x, e.y)));
    o = vec4(clamp(nh, -4.0, 4.0), h, 0.0, 1.0);
  }`;

  const FS_FLOOR = HEAD + `
  in vec2 vUv; out vec4 o;
  uniform sampler2D uTex; uniform vec2 uRes; uniform vec2 uFloorPx;
  void main(){
    vec2 sp = vec2(vUv.x, 1.0 - vUv.y) * uRes;
    // 池底贴图按“世界像素”铺开，四周镜像延伸
    vec2 f = sp / uFloorPx;
    f = abs(mod(f + 1.0, 2.0) - 1.0);
    o = vec4(texture(uTex, f, 0.7).rgb, 1.0);
  }`;

  const VS_FISH = HEAD + `
  in vec2 aPos; in vec4 iA; in vec4 iB;
  uniform vec2 uRes; uniform vec2 uOff; uniform float uShadow;
  out vec2 vUv; out float vDepth;
  void main(){
    float u = aPos.x;
    float tail = pow(1.0 - u, 1.7);
    float bend = sin(iB.x - u * 5.5) * iB.y * tail;
    float L = iA.w;
    vec2 local = vec2((u - 0.62) * L, aPos.y * L * 0.5 + bend * L * 0.16);
    float c = cos(iA.z), s = sin(iA.z);
    vec2 p = iA.xy + vec2(local.x * c - local.y * s, local.x * s + local.y * c) + uOff * uShadow * (0.6 + max(iB.w, 0.0));
    ${TO_CLIP}
    float idx = iB.z;
    vec2 cell = vec2(mod(idx, 2.0), floor(idx / 2.0));
    vUv = (cell + vec2(u, aPos.y + 0.5)) / vec2(2.0, 4.0);
    vDepth = iB.w;
  }`;
  const FS_FISH = HEAD + `
  in vec2 vUv; in float vDepth; out vec4 o;
  uniform sampler2D uTex; uniform float uShadow; uniform vec3 uWater; uniform float uFade; uniform float uShadowK; uniform float uBright;
  void main(){
    if (uShadow > 0.5) {
      float a = texture(uTex, vUv, 3.0).a;
      o = vec4(0.0, 0.02, 0.02, a * uShadowK * uFade);
      return;
    }
    vec4 t = texture(uTex, vUv);
    vec3 c = mix(t.rgb, uWater, clamp(0.08 + vDepth * 0.32, 0.0, 1.0)) * uBright;
    o = vec4(c, t.a * uFade);
  }`;

  const VS_SPRITE = HEAD + `
  in vec2 aPos; in vec4 iA; in vec4 iB;
  uniform vec2 uRes; uniform sampler2D uSim; uniform vec2 uGrid; uniform vec2 uOff;
  out vec2 vUv; out vec2 vSp; out float vAlpha; out float vTilt;
  void main(){
    vec2 suv = vec2(iA.x / uRes.x, 1.0 - iA.y / uRes.y);
    vec2 tx = vec2(10.0 / uRes.x, 10.0 / uRes.y);
    float hl = texture(uSim, suv - vec2(tx.x, 0.0)).r, hr = texture(uSim, suv + vec2(tx.x, 0.0)).r;
    float hd = texture(uSim, suv - vec2(0.0, tx.y)).r, hu = texture(uSim, suv + vec2(0.0, tx.y)).r;
    vec2 g = vec2(hr - hl, hd - hu) * iB.w;
    float sc = iA.w * (1.0 + (hl + hr + hd + hu) * 0.04 * iB.w);
    float c = cos(iA.z), s = sin(iA.z);
    vec2 q = aPos * sc * vec2(1.0, iB.z);
    vec2 p = iA.xy + vec2(q.x * c - q.y * s, q.x * s + q.y * c) + g * 26.0 + uOff;
    ${TO_CLIP}
    float idx = iB.x;
    vec2 cell = vec2(mod(idx, uGrid.x), floor(idx / uGrid.x));
    vUv = (cell + aPos + 0.5) / uGrid;
    vSp = p;
    vAlpha = iB.y;
    vTilt = clamp((g.x - g.y) * 3.0, -0.35, 0.35);
  }`;
  const FS_SHADOW = HEAD + `
  in vec2 vUv; in vec2 vSp; in float vAlpha; in float vTilt; out vec4 o;
  uniform sampler2D uTex; uniform float uK; uniform float uBias; uniform vec3 uCol; uniform float uCrisp;
  void main(){ float a = texture(uTex, vUv, uBias).a; if (uCrisp > 0.5) a = smoothstep(0.3, 0.42, a); o = vec4(uCol, a * uK * vAlpha); }`;
  const FS_SURFACE = HEAD + LIGHT + `
  in vec2 vUv; in vec2 vSp; in float vAlpha; in float vTilt; out vec4 o;
  uniform sampler2D uTex; uniform float uSunK; uniform float uSat; uniform float uFloorL; uniform float uGain;
  uniform vec3 uLamp; uniform vec2 uLampPos; uniform float uLampK;
  void main(){
    vec4 t = texture(uTex, vUv);
    if (t.a < 0.01) discard;
    vec3 L = lightAt(vSp, uSunK);
    float lum = dot(L, vec3(0.33));
    float lb = toon(lum, 3.0);
    L *= lb / max(lum, 1e-3);
    lum = lb;
    vec3 Ln = max(mix(vec3(lum), L, uSat), vec3(uFloorL));
    vec3 col = t.rgb * Ln * (1.0 + vTilt) * uGain;
    float ld = length((vSp - uLampPos) / uNorm);
    col += t.rgb * uLamp * uLampK * exp(-ld * ld * 40.0) * 1.4;
    o = vec4(col, t.a * vAlpha);
  }`;

  // 不打光的精灵（池底的小动物、屏幕上飞的蜻蜓、跳起来的青蛙）
  const FS_PLAIN = HEAD + `
  in vec2 vUv; in vec2 vSp; in float vAlpha; in float vTilt; out vec4 o;
  uniform sampler2D uTex; uniform vec3 uTint;
  void main(){ vec4 t = texture(uTex, vUv); if (t.a < 0.01) discard; o = vec4(t.rgb * uTint, t.a * vAlpha); }`;

  // 水面合成（屏幕空间）：每个像素沿视线打到水面 y=0，再取世界贴图
  const FS_WATER = HEAD + LIGHT + `
  in vec2 vUv; out vec4 o;
  uniform sampler2D uUW; uniform sampler2D uSurf; uniform sampler2D uSim; uniform sampler2D uUnder; uniform vec2 uSimTexel;
  uniform mat4 uInvVP; uniform vec3 uEye;
  uniform vec3 uCaust; uniform float uRefract; uniform vec3 uSpecCol; uniform vec3 uDeep; uniform vec3 uSky;
  uniform vec3 uLamp; uniform vec2 uLampPos; uniform float uLampK; uniform float uDbg;
  vec2 h2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
  float cell(vec2 p, float t){
    vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y)); vec2 o2 = h2(i + g); o2 = 0.5 + 0.42 * sin(t + 6.2831 * o2);
      float d = length(g + o2 - f); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    return d2 - d1;
  }
  float caustic(vec2 p, float t){
    p += 0.18 * sin(p.yx * 1.7 + t * 0.45);
    return smoothstep(0.075, 0.05, cell(p, t * 0.6)) * 0.85 + smoothstep(0.045, 0.03, cell(p * 1.9 + 7.3, t * 0.9)) * 0.3;
  }
  void main(){
    vec4 pn = uInvVP * vec4(vUv * 2.0 - 1.0, -1.0, 1.0);
    vec4 pf = uInvVP * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
    vec3 a = pn.xyz / pn.w, b = pf.xyz / pf.w;
    vec3 dir = normalize(b - a);
    vec3 hit = a + dir * (-a.y / dir.y);
    vec2 sp = hit.xz;
    vec2 uv = wuv(sp);
    float hc = texture(uSim, uv).r;
    float hl = texture(uSim, uv - vec2(uSimTexel.x, 0.0)).r, hr = texture(uSim, uv + vec2(uSimTexel.x, 0.0)).r;
    float hd = texture(uSim, uv - vec2(0.0, uSimTexel.y)).r, hu = texture(uSim, uv + vec2(0.0, uSimTexel.y)).r;
    vec2 g = vec2(hr - hl, hu - hd);
    vec2 t2 = uSimTexel * 1.6;
    float lap = (texture(uSim, uv - vec2(t2.x, 0.0)).r + texture(uSim, uv + vec2(t2.x, 0.0)).r
               + texture(uSim, uv - vec2(0.0, t2.y)).r + texture(uSim, uv + vec2(0.0, t2.y)).r - 4.0 * hc) / 2.56;
    float t = uTime;
    vec2 q = sp / uNorm * 9.0;
    vec2 amb = vec2(cos(q.x * 1.3 + t * 0.9 + q.y * 0.4) + cos(q.x * 2.9 - t * 1.3 + q.y * 1.7) * 0.5,
                    cos(q.y * 1.1 - t * 0.8 + q.x * 0.6) + cos(q.y * 3.1 + t * 1.1 - q.x * 1.2) * 0.5) * 0.025;
    vec2 slope = g + amb;
    vec2 rs = slope / (1.0 + length(slope) * 3.0);
    vec2 off = rs * uRefract * uNorm / uRes;
    vec4 uw = texture(uUW, uv + off);
    vec4 ud = texture(uUnder, vUv + vec2(rs.x, rs.y) * uRefract * 0.35);
    uw.rgb = mix(uw.rgb, ud.rgb, ud.a);
    float udA = ud.a;
    vec2 spr = sp - vec2(off.x, -off.y) * uRes;
    vec2 spl = spr + vec2(slope.x, -slope.y) * uNorm * 0.07;
    vec4 m = lmap(spl);
    float SPL = splashOf(m), DAP = dappleOf(m);
    float GL = toon(glow(spr), 4.0);
    float edge = mix(uEdge, 1.0, toon(canopy(spr), 4.0));
    vec3 Lf = (uAmb + uGlow * GL + uSun * (SPL + DAP * 0.75)) * edge;
    // 锦鲤保住本色：照在鱼身上的光去掉大半青绿
    float fishK = clamp((1.0 - uw.a) * 1.4, 0.0, 1.0) * (1.0 - udA);
    vec3 Lw = mix(Lf, vec3(dot(Lf, vec3(0.3333))) * 1.05, fishK * 0.75);
    vec3 col = uw.rgb * Lw;
    col += (uGlow * GL * 0.16 + uSun * SPL * 0.06) * edge;
    col = mix(uDeep, col, smoothstep(0.0, 0.5, dot(Lf, vec3(0.4))) * 0.75 + 0.25);
    vec2 dc = (nrm(spr) - nrm(uCenter)) * vec2(0.78, 1.0);
    float core = exp(-dot(dc, dc) / (uGlowR * uGlowR));
    float lit = toon(core, 3.0) * 0.9 + SPL * 1.2 + DAP * 0.4;
    float cst = caustic(spr / uNorm * 11.0 + slope * 4.0, t * 1.3);
    col += uCaust * cst * lit * edge * 0.3;
    // 卡通涟漪：波峰一道干净的白线，波谷一圈平平的暗带
    float crest = smoothstep(0.15, 0.22, -lap * 3.4);
    float trough = smoothstep(0.15, 0.22, lap * 3.4);
    col = mix(col, col + vec3(0.8, 1.0, 0.94) * (0.1 + lit * 0.5) * edge, crest);
    col *= 1.0 - trough * 0.16;
    // 斜看水面：远处反射更多天光（菲涅耳）
    vec3 N = normalize(vec3(-slope.x * 3.0, 1.0, slope.y * 3.0));
    vec3 V = normalize(uEye - hit);
    float fres = toon(pow(1.0 - max(dot(N, V), 0.0), 4.0), 3.0);
    col += uSky * fres * edge * 0.8;
    vec3 Ld = normalize(vec3(-0.4, 0.75, -0.55));
    vec3 H = normalize(Ld + V);
    float spec = smoothstep(0.32, 0.4, pow(max(dot(N, H), 0.0), 140.0));
    float ripK = clamp(length(g) * 7.0, 0.0, 1.0);
    col += uSpecCol * spec * (0.12 + lit * 0.7) * (0.3 + ripK * 1.2) * edge;
    float ld = length((sp - uLampPos) / uNorm);
    col += uLamp * uLampK * (exp(-ld * ld * 18.0) * 0.4 + exp(-ld * ld * 150.0) * 0.3);
    // 水面上的落叶层（已在世界贴图里打好光，预乘透明度）
    vec4 sf = texture(uSurf, uv);
    col = col * (1.0 - sf.a) + sf.rgb;
    float grade = mix(mix(uw.a, 0.5, udA), 0.22, sf.a);
    o = vec4(col, grade);
    if (uDbg > 0.5) o = vec4(0.5 + hc * 2.0, 0.5 - hc * 2.0, 0.5 + lap * 8.0, 1.0);
  }`;

  // 3D 小船：卡通着色（三档明暗 + 轮廓光）+ 外描边
  const VS_MESH = HEAD + `
  in vec3 aPos; in vec3 aNrm; in vec2 aUV; in float aMat;
  uniform mat4 uVP; uniform mat4 uModel; uniform float uInflate; uniform float uTime;
  out vec3 vW; out vec3 vN; out vec2 vUV; out float vM;
  void main(){
    vec3 p = aPos;
    if (aMat > 18.5 && aMat < 19.5) {   // 水草随水轻摆
      float h = max(p.y, 0.0);
      p.x += sin(uTime * 1.3 + uModel[3].x * 0.02 + p.z * 2.0) * h * h * 0.08;
      p.z += cos(uTime * 1.1 + uModel[3].z * 0.02 + p.x * 2.0) * h * h * 0.07;
    }
    vec4 w = uModel * vec4(p + aNrm * uInflate, 1.0);
    vW = w.xyz; vN = mat3(uModel) * aNrm; vUV = aUV; vM = aMat;
    gl_Position = uVP * w;
  }`;
  const FS_MESH = HEAD + `
  in vec3 vW; in vec3 vN; in vec2 vUV; in float vM; out vec4 o;
  uniform vec3 uEye; uniform vec3 uSunDir; uniform vec3 uLightCol; uniform vec3 uShadeCol; uniform vec3 uRimCol;
  uniform vec3 uLampPos; uniform vec3 uLampCol; uniform float uLampK; uniform vec3 uWaterCol;
  uniform float uOutline; uniform vec3 uOutlineCol; uniform float uFlip;
  uniform float uMode; uniform float uCutY; uniform float uPx; uniform vec3 uFoamCol;
  float h1(float x){ return fract(sin(x * 91.7) * 43758.5453); }
  float stripes(float x, float w){ float f = fract(x); return smoothstep(0.0, w, f) * smoothstep(1.0, 1.0 - w, f); }
  vec3 baseColor(int m, vec2 uv, out float emit){
    emit = 0.0;
    if (m == 0) { float b = uv.y * 12.0; return vec3(0.34, 0.21, 0.12) * (0.88 + 0.14 * h1(floor(b))) * mix(0.68, 1.0, stripes(b, 0.07)); }
    if (m == 1) { float b = uv.y * 14.0; return vec3(0.72, 0.44, 0.22) * (0.9 + 0.12 * h1(floor(b) + 3.0)) * mix(0.72, 1.0, stripes(b, 0.06)); }
    if (m == 2) return vec3(0.4, 0.25, 0.14);
    if (m == 3) {
      float w1 = step(0.0, sin(uv.x * 240.0 + floor(uv.y * 60.0) * 1.7)) * 0.16 + 0.92;
      float rib = 1.0 - 0.35 * (1.0 - stripes(uv.x * 9.0, 0.06));
      return vec3(0.24, 0.19, 0.15) * w1 * rib;
    }
    if (m == 4) return vec3(0.07, 0.055, 0.045);
    if (m == 5) { float b = uv.x * 3.0 + uv.y * 0.2; return vec3(0.66, 0.4, 0.2) * mix(0.8, 1.0, stripes(b, 0.08)); }
    if (m == 6) {
      float ring = mix(0.86, 1.0, stripes(uv.y * 10.0, 0.12));
      float spoke = 0.94 + 0.08 * step(0.7, sin(uv.x * 300.0));
      return vec3(0.84, 0.67, 0.38) * ring * spoke;
    }
    if (m == 7) { float s = 0.85 + 0.2 * step(0.2, sin(uv.x * 170.0 + uv.y * 9.0 + sin(uv.x * 40.0) * 2.0)); return vec3(0.5, 0.43, 0.25) * s * (0.85 + 0.2 * uv.y); }
    if (m == 8) return vec3(0.2, 0.25, 0.31);
    if (m == 9) return vec3(0.86, 0.63, 0.47);
    if (m == 10) { emit = 0.18 + uLampK * 1.4; return vec3(0.9, 0.36, 0.2) * mix(0.82, 1.0, stripes(uv.y * 7.0, 0.1)); }
    if (m == 11) return vec3(0.68, 0.43, 0.22);
    if (m == 12) return vec3(0.12, 0.1, 0.09);
    if (m == 13) { float w2 = 0.88 + 0.18 * step(0.0, sin(uv.y * 80.0) * sin(uv.x * 30.0)); return vec3(0.72, 0.6, 0.36) * w2; }
    if (m == 14) { float b = uv.y * 8.0; return vec3(0.7, 0.44, 0.24) * (0.9 + 0.1 * h1(floor(b) + 7.0)) * mix(0.7, 1.0, stripes(b, 0.05)); }
    if (m == 15) { float node = 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.06, uv.x)); return vec3(0.82, 0.68, 0.42) * node; }
    if (m == 16) return mix(vec3(1.0, 0.97, 0.95), vec3(0.97, 0.6, 0.72), pow(uv.y, 1.6) * 0.85);
    if (m == 17) return vec3(1.0, 0.82, 0.28);
    if (m == 18) return mix(vec3(0.36, 0.43, 0.45), vec3(0.55, 0.61, 0.61), smoothstep(0.2, 0.9, uv.y)) * (0.9 + 0.14 * uv.x);
    if (m == 19) return mix(vec3(0.16, 0.42, 0.3), vec3(0.42, 0.72, 0.36), uv.y) * (0.9 + 0.15 * step(0.45, abs(uv.x - 0.5) * 2.0));
    if (m == 20) return vec3(0.5, 0.36, 0.22) * mix(0.8, 1.0, stripes(uv.y * 3.0, 0.08));
    if (m == 21) return vec3(0.86, 0.74, 0.52);
    return vec3(1.0, 0.0, 1.0);
  }
  void main(){
    // 水上一遍只画水面以上；水下一遍只画水面以下（之后再透过水面合成，带折射和光纹）
    if (uMode < 0.5 && vW.y < uCutY) discard;
    if (uMode > 0.5 && vW.y > uCutY + 0.5) discard;
    if (uOutline > 0.5) { o = vec4(uOutlineCol, 1.0); return; }
    int m = int(vM + 0.5);
    float emit;
    vec3 base = baseColor(m, vUV, emit);
    vec3 N = normalize(vN) * uFlip;
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(uEye - vW);
    float d = dot(N, uSunDir);
    float band = 0.5 * smoothstep(-0.06, 0.04, d) + 0.5 * smoothstep(0.42, 0.52, d);
    vec3 col = base * mix(uShadeCol, uLightCol, band);
    float rim = smoothstep(0.62, 0.7, 1.0 - max(dot(N, V), 0.0));
    col += uRimCol * rim * 0.28 * (0.4 + 0.6 * band);
    vec3 tl = uLampPos - vW; float ld = length(tl);
    col += base * uLampCol * uLampK * max(dot(N, tl / max(ld, 1.0)), 0.2) / (1.0 + ld * ld / 6000.0) * 2.2;
    col += base * emit;
    if (uMode > 0.5) {
      o = vec4(base * mix(0.6, 1.0, band) + base * emit, 1.0);
      return;
    }
    // 卡通水线：船壳、石头、水草出水的地方一圈白
    if (m == 0 || m == 18 || m == 19 || m == 20) {
      float wl = 1.0 - smoothstep(1.0, 2.4, vW.y / uPx);
      col = mix(col, uFoamCol, wl * 0.9);
    }
    o = vec4(col, 1.0);
  }`;

  // 带状几何（屏幕空间）：鱼线
  const VS_RIBBON = HEAD + `in vec2 aPos; in vec2 aUV; uniform vec2 uRes; out vec2 vUV;
    void main(){ vec2 p = aPos; vUV = aUV; ${TO_CLIP} }`;
  const FS_RIBBON = HEAD + `in vec2 vUV; out vec4 o; uniform vec3 uCol; uniform float uAlpha;
    void main(){ float aa = smoothstep(1.0, 0.4, abs(vUV.y)); o = vec4(uCol, aa * uAlpha); }`;

  // 点精灵：0 闪光，1 萤火，2 浮漂，3 咬钩光圈，4 浮尘，5 灯晕
  const VS_POINT = HEAD + `in vec4 aP; in vec4 aQ; uniform vec2 uRes; out vec4 vQ;
    void main(){ vQ = aQ; vec2 p = aP.xy; ${TO_CLIP} gl_PointSize = aP.z; }`;
  const FS_POINT = HEAD + `in vec4 vQ; out vec4 o;
    void main(){
      vec2 p = gl_PointCoord - 0.5; float d = length(p);
      float k = vQ.x;
      if (k < 0.5) {
        float cr = max(0.0, 1.0 - abs(p.x) * 14.0) * max(0.0, 1.0 - abs(p.y) * 2.1) + max(0.0, 1.0 - abs(p.y) * 14.0) * max(0.0, 1.0 - abs(p.x) * 2.1);
        float a = (cr * 0.9 + exp(-d * d * 60.0)) * vQ.y;
        o = vec4(vec3(1.0, 0.97, 0.85) * a, a);
      } else if (k < 1.5) {
        float a = exp(-d * d * 18.0) * vQ.y;
        o = vec4(vec3(0.85, 1.0, 0.55) * a, a);
      } else if (k < 2.5) {
        // 浮漂：从斜上方看，红顶白身
        vec2 q = p * vec2(1.0, 1.25);
        float dq = length(q);
        float a = smoothstep(0.5, 0.4, dq);
        vec3 c = mix(vec3(0.96, 0.94, 0.88), vec3(0.88, 0.2, 0.14), smoothstep(0.05, -0.08, q.y + 0.05));
        c = mix(c, vec3(1.0), smoothstep(0.14, 0.0, length(q + vec2(0.12, 0.18))) * 0.6);
        o = vec4(c * vQ.z, a * vQ.y);
      } else if (k < 3.5) {
        float a = exp(-pow((d - 0.4) / 0.03, 2.0)) * vQ.y + exp(-pow((d - 0.25) / 0.05, 2.0)) * vQ.y * 0.3;
        o = vec4(vec3(1.0, 0.95, 0.75) * a, a);
      } else if (k < 4.5) {
        float a = exp(-d * d * 30.0) * vQ.y;
        o = vec4(vec3(0.85, 1.0, 0.92) * a, a);
      } else if (k < 5.5) {
        float a = exp(-d * d * 9.0) * vQ.y;
        o = vec4(vec3(1.0, 0.62, 0.3) * a, a);
      } else if (k < 6.5) {
        float a = smoothstep(0.035, 0.0, abs(d - 0.44)) * vQ.y;
        o = vec4(vec3(0.88, 1.0, 0.95) * a, a);
      } else {
        float a = smoothstep(0.5, 0.15, d) * vQ.y;
        o = vec4(0.0, 0.03, 0.03, a);
      }
    }`;
  // 世界层里的点（咬钩光圈，画进水面层；坐标是世界像素，按透视压扁成椭圆无需处理）
  const FS_BRIGHT = HEAD + 'in vec2 vUv; out vec4 o; uniform sampler2D uTex; void main(){ vec3 c = texture(uTex, vUv).rgb; float l = max(c.r, max(c.g, c.b)); o = vec4(c * smoothstep(0.7, 1.3, l), 1.0); }';
  const FS_BLUR = HEAD + `in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uDir;
    void main(){ vec3 s = texture(uTex, vUv).rgb * 0.227;
      s += (texture(uTex, vUv + uDir * 1.385).rgb + texture(uTex, vUv - uDir * 1.385).rgb) * 0.316;
      s += (texture(uTex, vUv + uDir * 3.231).rgb + texture(uTex, vUv - uDir * 3.231).rgb) * 0.07; o = vec4(s, 1.0); }`;
  const FS_FINAL = HEAD + NOISE + `in vec2 vUv; out vec4 o;
    uniform sampler2D uScene; uniform sampler2D uBloom; uniform float uBloomK; uniform float uTime; uniform vec2 uRes;
    uniform vec3 uRamp[8]; uniform float uGrade; uniform vec3 uBeam; uniform float uExpo;
    vec3 ramp(float x){
      x = clamp(x, 0.0, 1.0);
      float s[8] = float[8](0.0, 0.06, 0.15, 0.29, 0.46, 0.64, 0.82, 1.0);
      vec3 c = uRamp[0];
      for (int i = 1; i < 8; i++) c = mix(c, uRamp[i], smoothstep(s[i - 1], s[i], x));
      return c;
    }
    void main(){
      vec4 sc = texture(uScene, vUv);
      vec3 c = sc.rgb + texture(uBloom, vUv).rgb * uBloomK;
      vec2 sp = vec2(vUv.x, 1.0 - vUv.y) * uRes;
      vec2 p = sp / uRes.y;
      vec2 o0 = vec2(uRes.x / uRes.y * 0.5 + 0.02, -0.08);
      vec2 dir = normalize(vec2(-0.12, 1.0));
      vec2 rel = p - o0;
      float along = dot(rel, dir);
      float across = dot(rel, vec2(dir.y, -dir.x));
      float wdt = 0.05 + along * 0.2;
      float streak = 0.75 + 0.25 * vnoise(vec2(across * 38.0 / (0.6 + along), uTime * 0.25));
      float beam = exp(-across * across / (wdt * wdt)) * smoothstep(-0.02, 0.15, along) * smoothstep(0.75, 0.15, along) * streak;
      c += uBeam * beam * (0.85 + 0.15 * sin(uTime * 0.6));
      c = 1.0 - exp(-c * uExpo);
      float l = dot(c, vec3(0.3, 0.56, 0.14));
      vec3 g = ramp(pow(l, 0.92));
      c = mix(c, g, uGrade * sc.a);
      vec2 d = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
      c *= mix(0.8, 1.0, smoothstep(1.1, 0.35, length(d * vec2(0.92, 1.0))));
      float n = fract(sin(dot(vUv * uRes + uTime, vec2(12.9898, 78.233))) * 43758.5453);
      c += (n - 0.5) * 0.016;
      o = vec4(c, 1.0);
    }`;

  /* ================================================================ 程序与几何 */
  let P;
  try {
    P = {
      sim: program(VS_FULL, FS_SIM), lightmap: program(VS_FULL, FS_LIGHTMAP), floor: program(VS_FULL, FS_FLOOR),
      fish: program(VS_FISH, FS_FISH), shadow: program(VS_SPRITE, FS_SHADOW), surface: program(VS_SPRITE, FS_SURFACE),
      water: program(VS_FULL, FS_WATER), plain: program(VS_SPRITE, FS_PLAIN), mesh: program(VS_MESH, FS_MESH), ribbon: program(VS_RIBBON, FS_RIBBON), point: program(VS_POINT, FS_POINT),
      bright: program(VS_FULL, FS_BRIGHT), blur: program(VS_FULL, FS_BLUR), final: program(VS_FULL, FS_FINAL),
    };
  } catch (e) {
    console.error(e);
    document.getElementById('msg').textContent = '着色器编译失败';
    return;
  }

  const full = gl.createVertexArray();
  gl.bindVertexArray(full);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  function instanced(prog, baseVerts, nInst) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, baseVerts, gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog.p, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, ib);
    gl.bufferData(gl.ARRAY_BUFFER, nInst * 32, gl.DYNAMIC_DRAW);
    for (const [name, off] of [['iA', 0], ['iB', 16]]) {
      const loc = gl.getAttribLocation(prog.p, name);
      if (loc < 0) continue;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, off);
      gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindVertexArray(null);
    return { vao, ib, count: baseVerts.length / 2, n: 0, max: nInst };
  }
  const strip = [];
  const SEG = 18;
  for (let i = 0; i < SEG; i++) {
    const u0 = i / SEG, u1 = (i + 1) / SEG;
    strip.push(u0, -0.5, u1, -0.5, u1, 0.5, u0, -0.5, u1, 0.5, u0, 0.5);
  }
  const quad = new Float32Array([-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5]);
  const MAXF = 48, MAXL = 360;
  const fishVAO = instanced(P.fish, new Float32Array(strip), MAXF);
  const leafVAO = instanced(P.surface, quad, MAXL);
  const leafShadowVAO = instanced(P.shadow, quad, MAXL);
  const padVAO = instanced(P.surface, quad, 120);
  const padShadowVAO = instanced(P.shadow, quad, 120);
  const crUwVAO = instanced(P.plain, quad, 64);
  const crShVAO = instanced(P.shadow, quad, 96);
  const crSurfVAO = instanced(P.surface, quad, 64);
  const crScrVAO = instanced(P.plain, quad, 16);
  const spriteShadowVAO = instanced(P.shadow, quad, 8);

  // 网格（9 floats / 顶点）
  function meshVAO(data, dynamicMax) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    if (dynamicMax) gl.bufferData(gl.ARRAY_BUFFER, dynamicMax * 36, gl.DYNAMIC_DRAW);
    else gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const p = P.mesh.p;
    const L = (n) => gl.getAttribLocation(p, n);
    const attrs = [['aPos', 3, 0], ['aNrm', 3, 12], ['aUV', 2, 24], ['aMat', 1, 32]];
    for (const [n, size, off] of attrs) {
      const loc = L(n);
      if (loc < 0) continue;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 36, off);
    }
    gl.bindVertexArray(null);
    return { vao, buf, count: data ? data.length / 9 : 0 };
  }
  const boatMesh = meshVAO(B3.buildBoat());
  const oarMesh = meshVAO(B3.buildOar());
  const lilyMesh = meshVAO(B3.buildLily());
  const rockMeshes = [3, 7, 11, 19, 23].map((k) => meshVAO(B3.buildRock(k)));
  const plantMeshes = [5, 9, 13].map((k) => meshVAO(B3.buildPlant(k)));
  const reedMeshes = [2, 6, 10].map((k) => meshVAO(B3.buildReeds(k)));
  const dynMesh = meshVAO(null, 12000);

  const ribbonVAO = gl.createVertexArray();
  gl.bindVertexArray(ribbonVAO);
  const ribbonBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, ribbonBuf);
  gl.bufferData(gl.ARRAY_BUFFER, 4096 * 16, gl.DYNAMIC_DRAW);
  const ra = gl.getAttribLocation(P.ribbon.p, 'aPos'), rb = gl.getAttribLocation(P.ribbon.p, 'aUV');
  gl.enableVertexAttribArray(ra);
  gl.vertexAttribPointer(ra, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(rb);
  gl.vertexAttribPointer(rb, 2, gl.FLOAT, false, 16, 8);

  const MAXP = 260;
  const pointVAO = gl.createVertexArray();
  gl.bindVertexArray(pointVAO);
  const pointBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, pointBuf);
  gl.bufferData(gl.ARRAY_BUFFER, MAXP * 32, gl.DYNAMIC_DRAW);
  const pa = gl.getAttribLocation(P.point.p, 'aP'), pq = gl.getAttribLocation(P.point.p, 'aQ');
  gl.enableVertexAttribArray(pa);
  gl.vertexAttribPointer(pa, 4, gl.FLOAT, false, 32, 0);
  gl.enableVertexAttribArray(pq);
  gl.vertexAttribPointer(pq, 4, gl.FLOAT, false, 32, 16);
  gl.bindVertexArray(null);
  const pointData = new Float32Array(MAXP * 8);

  /* ================================================================ 状态 */
  const TAU = Math.PI * 2;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  function angleTo(a, b) {
    let d = (b - a) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
  }

  const st = {
    W: 1, H: 1, SW: 1, SH: 1, dpr: 1, s: 1, t: 0,
    simW: 1, simH: 1, simA: null, simB: null,
    drops: [], echoes: [],
    mouse: { x: -1, y: -1, px: -1, py: -1, t: -99, speed: 0, lastDrop: { x: -999, y: -999 } },
    fish: [], leaves: [], sparks: [], flies: [], motes: [], rocks: [], plants: [], reeds: [], pads: [],
    lastInput: 0,
  };
  const cam = { elev: 50 * Math.PI / 180, fov: 30 * Math.PI / 180, VP: null, inv: null, eye: [0, 0, 0] };
  const boat = { x: 0, y: 0, heading: -0.38, v: 0, target: null, rowing: false, phase: 0, oarA: 1.15, wakeT: 0, ringT: 0, ringI: 0, bob: 0 };
  const fishing = { state: 'none', t: 0, timer: 2, rod: 0, lift: 0, bobber: null, hooked: null, jump: null, nibbles: 0, auto: false };
  let tex = {};

  /* ================================================================ 镜头 */
  function buildCamera(cx, cz) {
    const D = st.SH / (2 * Math.tan(cam.fov / 2));
    const e = cam.elev;
    const eye = [cx, D * Math.sin(e), cz + D * Math.cos(e)];
    const V = m4.look(eye, [cx, 0, cz], [0, 1, 0]);
    const Pm = m4.persp(cam.fov, st.SW / st.SH, D * 0.2, D * 4);
    cam.eye = eye;
    cam.VP = m4.mul(Pm, V);
    cam.inv = m4.inv(cam.VP);
  }
  // 屏幕坐标（CSS 像素）→ 水面上的世界坐标
  function screenToWorld(x, y) {
    const nx = (x / st.SW) * 2 - 1, ny = 1 - (y / st.SH) * 2;
    const a = m4.xf(cam.inv, [nx, ny, -1, 1]), b = m4.xf(cam.inv, [nx, ny, 1, 1]);
    const A = [a[0] / a[3], a[1] / a[3], a[2] / a[3]], B = [b[0] / b[3], b[1] / b[3], b[2] / b[3]];
    const d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const t = -A[1] / d[1];
    return { x: A[0] + d[0] * t, y: A[2] + d[2] * t };
  }
  // 世界坐标（x, 高度 h, z）→ 屏幕坐标（CSS 像素）与深度
  function project(x, h, z) {
    const c = m4.xf(cam.VP, [x, h, z, 1]);
    return { x: (c[0] / c[3] * 0.5 + 0.5) * st.SW, y: (0.5 - c[1] / c[3] * 0.5) * st.SH, w: c[3] };
  }
  // 某处 1 个世界像素在屏幕上有多长
  function pxScale(x, z) {
    const a = project(x, 0, z), b = project(x + 10, 0, z);
    return Math.hypot(b.x - a.x, b.y - a.y) / 10;
  }

  function free(tg) {
    if (!tg) return;
    gl.deleteTexture(tg.t);
    gl.deleteFramebuffer(tg.f);
    if (tg.rb) gl.deleteRenderbuffer(tg.rb);
  }
  function resize() {
    for (const k of ['simA', 'simB', 'uw', 'surf', 'scene', 'under', 'light', 'bloomA', 'bloomB']) { free(st[k]); st[k] = null; }
    const q = S.quality;
    const dprMax = q === 'high' ? 2 : q === 'low' ? 0.75 : 1.25;
    st.dpr = Math.min(window.devicePixelRatio || 1, dprMax);
    const oldW = st.W, oldH = st.H;
    st.SW = window.innerWidth;
    st.SH = window.innerHeight;
    st.s = Math.min(st.SH / 1080, st.SW / 1100);
    const pw = Math.max(2, Math.round(st.SW * st.dpr)), ph = Math.max(2, Math.round(st.SH * st.dpr));
    canvas.width = pw;
    canvas.height = ph;
    st.pw = pw;
    st.ph = ph;
    // 先以 (0,0) 为镜头目标，求屏幕四角落在水面上的范围，定出世界的大小
    buildCamera(0, 0);
    const pts = [[0, 0], [st.SW, 0], [0, st.SH], [st.SW, st.SH]].map(([x, y]) => screenToWorld(x, y));
    const pad = 60 * st.s;
    const minX = Math.min(...pts.map((p) => p.x)) - pad, maxX = Math.max(...pts.map((p) => p.x)) + pad;
    const minZ = Math.min(...pts.map((p) => p.y)) - pad, maxZ = Math.max(...pts.map((p) => p.y)) + pad;
    st.W = maxX - minX;
    st.H = maxZ - minZ;
    st.cx = -minX;
    st.cy = -minZ;
    buildCamera(st.cx, st.cy);
    // 世界贴图分辨率
    const wsc = Math.min(q === 'high' ? 1.4 : q === 'low' ? 0.6 : 1.0, (MAXTEX * 0.95) / Math.max(st.W, st.H));
    st.wpw = Math.max(2, Math.round(st.W * wsc));
    st.wph = Math.max(2, Math.round(st.H * wsc));
    const div = q === 'low' ? 5 : 4;
    st.simW = Math.max(16, Math.round(st.W / div));
    st.simH = Math.max(16, Math.round(st.H / div));
    st.simScale = st.simW / st.W;
    if (floatOK) {
      st.simA = target(st.simW, st.simH, 'sim');
      st.simB = target(st.simW, st.simH, 'sim');
      for (const tgt of [st.simA, st.simB]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, tgt.f);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
    }
    st.uw = target(st.wpw, st.wph);
    st.surf = target(st.wpw, st.wph);
    st.light = target(Math.max(2, st.wpw >> 1), Math.max(2, st.wph >> 1), 'hdr');
    st.scene = target(pw, ph, 'hdr', true);
    st.under = target(pw, ph, null, true);
    st.bloomA = target(Math.max(2, pw >> 2), Math.max(2, ph >> 2), 'hdr');
    st.bloomB = target(Math.max(2, pw >> 2), Math.max(2, ph >> 2), 'hdr');
    if (oldW > 1 && boat.x) {
      boat.x = (boat.x / oldW) * st.W;
      boat.y = (boat.y / oldH) * st.H;
    } else {
      boat.x = st.cx;
      boat.y = st.cy + 30 * st.s;
    }
    layoutScene();
    layoutCritters();
    layoutLeaves();
  }

  /* ================================================================ 水波 */
  function drop(x, y, strength, radius) {
    if (st.drops.length >= 24) st.drops.shift();
    st.drops.push([x * st.simScale, (1 - y / st.H) * st.simH, (radius || 2.2), strength]);
  }
  function echo(x, y, strength, radius, n) {
    st.echoes.push({ x, y, s: strength, r: radius, n, t: st.t + 0.26 });
    if (st.echoes.length > 120) st.echoes.shift();
  }
  function splash(x, y, strength, radius, n) {
    drop(x, y, strength, radius);
    if (n) echo(x, y, strength, radius, n);
  }
  function runEchoes() {
    for (const e of st.echoes) {
      if (e.n > 0 && st.t >= e.t) {
        e.s *= 0.55;
        drop(e.x, e.y, e.s, e.r * 1.08);
        e.n--;
        e.t += 0.26;
      }
    }
    st.echoes = st.echoes.filter((e) => e.n > 0);
  }
  const dropArr = new Float32Array(96);
  function stepSim() {
    if (!floatOK) return;
    const p = P.sim;
    gl.useProgram(p.p);
    gl.bindVertexArray(full);
    gl.viewport(0, 0, st.simW, st.simH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, st.simB.f);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, st.simA.t);
    gl.uniform1i(p.u.uPrev, 0);
    gl.uniform2f(p.u.uTexel, 1 / st.simW, 1 / st.simH);
    gl.uniform2f(p.u.uSimRes, st.simW, st.simH);
    gl.uniform1f(p.u.uC2, 0.14);
    gl.uniform1f(p.u.uDamp, 0.9962);
    dropArr.fill(0);
    st.drops.forEach((d, i) => dropArr.set(d, i * 4));
    gl.uniform4fv(p.u.uDrops, dropArr);
    gl.uniform1i(p.u.uN, st.drops.length);
    st.drops.length = 0;
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const tmp = st.simA;
    st.simA = st.simB;
    st.simB = tmp;
  }

  /* ================================================================ 小船几何 */
  const boatK = () => 0.38 * st.s;            // 船身单位 → 世界像素
  // 船身坐标 (lx, ly高度, lz) → 世界 (x, h, z)
  function boatLocal(lx, ly, lz) {
    const k = boatK(), c = Math.cos(boat.heading), s = Math.sin(boat.heading);
    return [boat.x + (lx * c - lz * s) * k, ly * k + boatBob(), boat.y + (lx * s + lz * c) * k];
  }
  function boatBob() { return Math.sin(boat.bob * 1.3) * 1.2 * st.s; }
  // 兼容俯视图的锚点（船身图像素）→ 水面世界坐标
  function boatPoint(px, py) {
    const p = boatLocal(px - BM.size / 2, 0, py - BM.size / 2);
    return { x: p[0], y: p[2] };
  }
  function rotLocal(dx, dy, a) {
    const c = Math.cos(a), s = Math.sin(a);
    return { x: dx * c - dy * s, y: dx * s + dy * c };
  }
  function hullCapsule() {
    return { a: boatPoint(BM.stern[0] + 30, BM.stern[1]), b: boatPoint(BM.bow[0] - 40, BM.bow[1]), r: BM.beam * 0.5 * boatK() };
  }
  function distToSeg(px, py, a, b) {
    const vx = b.x - a.x, vy = b.y - a.y;
    const t = clamp(((px - a.x) * vx + (py - a.y) * vy) / (vx * vx + vy * vy), 0, 1);
    const qx = a.x + vx * t, qy = a.y + vy * t;
    return { d: Math.hypot(px - qx, py - qy), nx: px - qx, ny: py - qy };
  }
  const J3 = B3.fisherJoints();
  const ROD_ANG = 0.98;
  const rodLen = () => 330 * boatK();
  // 竿：竿根在手里，向右舷前方斜挑起来
  function rodGeom() {
    const base = boatLocal(...J3.rodButt);
    const lift = fishing.lift || 0;
    const yaw = boat.heading + ROD_ANG * (0.35 + 0.65 * fishing.rod) + lift * 0.35;
    const pitch = 0.36 + lift * 0.62 - (1 - fishing.rod) * 0.2;
    const len = rodLen() * (0.25 + 0.75 * fishing.rod);
    const hd = Math.cos(pitch) * len;
    const tip = [base[0] + Math.cos(yaw) * hd, base[1] + Math.sin(pitch) * len, base[2] + Math.sin(yaw) * hd];
    return { base, tip, yaw, pitch, len };
  }
  function bobberHome() {
    const base = boatLocal(...J3.rodButt);
    const yaw = boat.heading + ROD_ANG;
    const hd = Math.cos(0.36) * rodLen() + 120 * st.s;
    return { x: base[0] + Math.cos(yaw) * hd, y: base[2] + Math.sin(yaw) * hd };
  }

  /* ================================================================ 景物：石头、水草、芦苇、睡莲 */
  // 是否在屏幕里（留边）
  function onScreen(x, z, h, m) {
    const p = project(x, h || 0, z);
    return p.x > -m && p.x < st.SW + m && p.y > -m && p.y < st.SH + m;
  }
  function layoutScene() {
    const R = Math.random;
    const s = st.s;
    const far = (x, z, list, d) => list.every((o) => Math.hypot(o.x - x, o.z - z) > d + o.r);
    const nearBoat = (x, z, d) => Math.hypot(x - boat.x, z - boat.y) < d;
    const rand = () => ({ x: st.cx + (R() - 0.5) * st.SW * 1.15, z: st.cy + (R() - 0.55) * st.SH * 1.25 });
    // 石头：大大小小，有的露出水面，有的整块沉在水下
    st.rocks = [];
    for (let guard = 0; st.rocks.length < 22 && guard < 900; guard++) {
      const p = rand();
      const big = R() < 0.35;
      const r = (big ? 48 + R() * 46 : 20 + R() * 26) * s;
      const dc = Math.hypot((p.x - st.cx) / st.SH, (p.z - st.cy) / st.SH);
      if (dc < 0.16 || nearBoat(p.x, p.z, r + 170 * s) || !far(p.x, p.z, st.rocks, r * 0.9) || !onScreen(p.x, p.z, 0, 40)) continue;
      const up = R() < 0.5 ? 0.12 + R() * 0.3 : -0.25 - R() * 0.5;   // 露出（>0）或沉没
      const sy = 0.62;
      const y = (up - sy) * r;
      const wl = y < 0 && y + sy * r > 0 ? r * Math.sqrt(Math.max(0, 1 - (y / (sy * r)) ** 2)) * 1.05 : 0;
      st.rocks.push({ x: p.x, z: p.z, r, y, rot: R() * TAU, m: Math.floor(R() * rockMeshes.length), wl, block: wl > 0 });
    }
    // 水草与芦苇：多长在石头边和画面四周
    st.plants = [];
    st.reeds = [];
    for (let guard = 0; (st.plants.length < 14 || st.reeds.length < 9) && guard < 900; guard++) {
      let p = rand();
      if (R() < 0.5 && st.rocks.length) {
        const rk = st.rocks[Math.floor(R() * st.rocks.length)];
        const a = R() * TAU;
        p = { x: rk.x + Math.cos(a) * (rk.r + 18 * s), z: rk.z + Math.sin(a) * (rk.r + 18 * s) };
      }
      const dc = Math.hypot((p.x - st.cx) / st.SH, (p.z - st.cy) / st.SH);
      if (dc < 0.2 || nearBoat(p.x, p.z, 200 * s) || !onScreen(p.x, p.z, 0, 30)) continue;
      if (!st.rocks.every((o) => Math.hypot(o.x - p.x, o.z - p.z) > o.r * 0.9)) continue;
      if (st.plants.length < 14 && R() < 0.62) st.plants.push({ x: p.x, z: p.z, r: (44 + R() * 34) * s, rot: R() * TAU, m: Math.floor(R() * plantMeshes.length) });
      else if (st.reeds.length < 9) st.reeds.push({ x: p.x, z: p.z, r: (50 + R() * 34) * s, rot: R() * TAU, m: Math.floor(R() * reedMeshes.length) });
    }
    // 睡莲：几簇叶子，有的开着花
    st.pads = [];
    for (let c = 0, guard = 0; c < 9 && guard < 400; guard++) {
      const p = rand();
      const dc = Math.hypot((p.x - st.cx) / st.SH, (p.z - st.cy) / st.SH);
      if (dc < 0.14 || nearBoat(p.x, p.z, 190 * s) || !onScreen(p.x, p.z, 0, 0)) continue;
      if (!st.rocks.every((o) => Math.hypot(o.x - p.x, o.z - p.z) > o.r + 50 * s)) continue;
      c++;
      const n = 3 + Math.floor(R() * 5);
      for (let i = 0; i < n; i++) {
        const a = R() * TAU, d = Math.sqrt(R()) * 70 * s;
        const size = (40 + R() * 46) * s;
        const ax = p.x + Math.cos(a) * d, az = p.z + Math.sin(a) * d;
        st.pads.push({ ax, az, x: ax, y: az, vx: 0, vy: 0, rot: R() * TAU, vr: 0, size, idx: Math.floor(R() * 8), flower: R() < 0.34 ? { s: (15 + R() * 8) * s, rot: R() * TAU, ox: (R() - 0.5) * size * 0.25, oz: (R() - 0.5) * size * 0.25 } : null });
      }
    }
  }
  function updateScene(dt) {
    // 睡莲叶被拨动后慢慢回到原处
    for (const P of st.pads) {
      P.vx += (P.ax - P.x) * 0.6 * dt;
      P.vy += (P.az - P.y) * 0.6 * dt;
      P.vx *= Math.pow(0.4, dt);
      P.vy *= Math.pow(0.4, dt);
      P.vr *= Math.pow(0.5, dt);
      P.x += P.vx * dt;
      P.y += P.vy * dt;
      P.rot += P.vr * dt + Math.sin(st.t * 0.4 + P.ax * 0.01) * 0.01 * dt;
    }
    // 落叶、睡莲叶碰到露出水面的石头就被挡开
    for (const rk of st.rocks) {
      if (!rk.block) continue;
      for (const L of st.leaves.concat(st.pads)) {
        const dx = L.x - rk.x, dy = L.y - rk.z, d = Math.hypot(dx, dy), lim = rk.wl + L.size * 0.3;
        if (d < lim && d > 0.01) { L.x += (dx / d) * (lim - d); L.y += (dy / d) * (lim - d); }
      }
    }
  }

  /* ================================================================ 小动物：蟹、虾、龟、螺、蛙、水黾、蜻蜓 */
  const CR = { CRAB: 0, CRAB_RED: 3, SHRIMP: 6, TURTLE: 8, FROG: 10, FLY: 12, STRIDER: 14, SNAIL: 15 };
  st.clicks = [];
  st.critters = { crabs: [], shrimps: [], turtles: [], snails: [], frogs: [], striders: [], flies: [] };
  // 附近有没有吓着它的东西：刚点过的地方、飞快划过的鼠标、划过来的船
  function threat(x, y, r) {
    let best = null, bd = 1e9;
    const consider = (tx, ty, rr) => { const d = Math.hypot(x - tx, y - ty); if (d < rr && d < bd) { bd = d; best = { x: tx, y: ty, d }; } };
    for (const c of st.clicks) if (st.t - c.t < 0.5) consider(c.x, c.y, r * 1.6);
    const m = st.mouse;
    if (st.t - m.t < 0.4 && m.speed > 800 * st.s) consider(m.x, m.y, r);
    consider(boat.x, boat.y, boat.v > 10 * st.s || boat.rowing ? r * 1.3 : r * 0.7);
    return best;
  }
  function inView(x, y, margin) { return onScreen(x, y, 0, -margin); }
  function randInView(margin) {
    for (let i = 0; i < 40; i++) {
      const p = { x: st.cx + rnd(-0.6, 0.6) * st.SW, y: st.cy + rnd(-0.55, 0.5) * st.SH };
      if (inView(p.x, p.y, margin)) return p;
    }
    return { x: st.cx, y: st.cy };
  }
  function freeOfBoat(p, d) { return Math.hypot(p.x - boat.x, p.y - boat.y) > d; }
  function layoutCritters() {
    const C = st.critters, s = st.s;
    const spot = (m, d) => { for (let i = 0; i < 30; i++) { const p = randInView(m); if (freeOfBoat(p, d)) return p; } return randInView(m); };
    C.crabs = [];
    for (let i = 0; i < 6; i++) {
      // 多在石头边上
      let p = spot(60, 160 * s);
      if (st.rocks.length && Math.random() < 0.6) {
        const rk = st.rocks[Math.floor(Math.random() * st.rocks.length)];
        const a = Math.random() * TAU;
        p = { x: rk.x + Math.cos(a) * rk.r * 1.1, y: rk.z + Math.sin(a) * rk.r * 1.1 };
      }
      const red = i % 3 === 2;
      C.crabs.push({ k: red ? CR.CRAB_RED : CR.CRAB, x: p.x, y: p.y, face: Math.random() * TAU, dir: 1, v: 0, state: 'idle', timer: rnd(0.5, 3), ph: 0, size: (red ? 80 : 98) * s });
    }
    C.shrimps = [];
    for (let i = 0; i < 9; i++) {
      const p = spot(50, 120 * s);
      C.shrimps.push({ x: p.x, y: p.y, a: Math.random() * TAU, v: 0, flick: 0, timer: rnd(0.5, 4), size: 68 * s * rnd(0.85, 1.15), ph: Math.random() * 10 });
    }
    C.turtles = [];
    for (let i = 0; i < 2; i++) {
      const p = spot(80, 200 * s);
      C.turtles.push({ x: p.x, y: p.y, a: Math.random() * TAU, v: 0, tx: p.x, ty: p.y, rest: rnd(0, 3), ph: 0, size: (118 + i * 20) * s, bubble: rnd(6, 16), flee: 0 });
    }
    C.snails = [];
    for (let i = 0; i < 4; i++) {
      const p = spot(40, 0);
      C.snails.push({ x: p.x, y: p.y, a: Math.random() * TAU, ph: Math.random() * 10, size: 44 * s });
    }
    // 青蛙蹲在睡莲叶上
    C.frogs = [];
    const pads = st.pads.slice().filter((P) => P.size > 52 * s && !P.flower && inView(P.x, P.y, 40)).sort(() => Math.random() - 0.5);
    for (let i = 0; i < Math.min(3, pads.length); i++) {
      C.frogs.push({ state: 'sit', pad: pads[i], x: pads[i].x, y: pads[i].y, rot: Math.random() * TAU, t: 0, timer: rnd(10, 30), h: 0, size: 100 * s, kick: 0 });
    }
    C.striders = [];
    const home = spot(120, 220 * s);
    for (let i = 0; i < 7; i++) {
      C.striders.push({ x: home.x + rnd(-120, 120) * s, y: home.y + rnd(-90, 90) * s, a: Math.random() * TAU, v: 0, timer: rnd(0.2, 2), size: 64 * s });
    }
    C.flies = [];
    for (let i = 0; i < 2; i++) {
      const p = randInView(120);
      C.flies.push({ x: p.x, y: p.y, h: rnd(90, 150) * s, vx: 0, vy: 0, vh: 0, state: 'fly', tgt: { ...randInView(140), h: rnd(80, 160) * s }, timer: 0, perch: null, rot: 0, size: 96 * s, tint: i ? [0.82, 1.08, 0.9] : [1, 1, 1] });
    }
  }
  function freePad(except, near, maxD) {
    const used = new Set(st.critters.frogs.map((f) => f.pad).filter(Boolean));
    let best = null, bd = 1e9;
    for (const P of st.pads) {
      if (P === except || used.has(P) || P.flower || P.size < 44 * st.s || !inView(P.x, P.y, 40)) continue;
      const d = Math.hypot(P.x - near.x, P.y - near.y);
      if (d < maxD && d < bd && freeOfBoat(P, 120 * st.s)) { bd = d; best = P; }
    }
    return best;
  }
  function perchSpots() {
    const out = [];
    for (const r of st.reeds) out.push({ x: r.x, y: r.z, h: r.r * 0.95 });
    for (const P of st.pads) if (P.flower) out.push({ x: P.x, y: P.y, h: 0.8 * st.s + P.flower.s * 0.3 });
    return out;
  }
  function updateCritters(dt, pal) {
    const C = st.critters, s = st.s, m = st.mouse;
    st.clicks = st.clicks.filter((c) => st.t - c.t < 1);
    // ---- 蟹：横着走，见人举钳，受惊就横着跑
    for (const c of C.crabs) {
      const th = threat(c.x, c.y, 170 * s);
      const dm = Math.hypot(m.x - c.x, m.y - c.y);
      const sx = -Math.sin(c.face), sy = Math.cos(c.face);
      if (th && c.state !== 'flee') {
        c.state = 'flee';
        c.timer = rnd(1.2, 2.0);
        c.dir = (c.x - th.x) * sx + (c.y - th.y) * sy >= 0 ? 1 : -1;
      } else if (c.state !== 'flee' && st.t - m.t < 2.5 && dm < 150 * s && m.speed < 500 * s) {
        if (c.state !== 'wave') c.timer = 1.4;
        c.state = 'wave';
        c.face += clamp(angleTo(c.face, Math.atan2(m.y - c.y, m.x - c.x)), -2 * dt, 2 * dt);
      }
      c.timer -= dt;
      let want = 0;
      if (c.state === 'idle') { if (c.timer < 0) { c.state = 'walk'; c.dir = Math.random() < 0.5 ? -1 : 1; c.timer = rnd(1.5, 4); c.face += rnd(-0.6, 0.6); } }
      else if (c.state === 'walk') { want = 24 * s; if (c.timer < 0) { c.state = 'idle'; c.timer = rnd(1, 5); } }
      else if (c.state === 'flee') { want = 130 * s; if (c.timer < 0) { c.state = 'idle'; c.timer = rnd(2, 4); } }
      else if (c.state === 'wave' && c.timer < 0) { c.state = 'idle'; c.timer = rnd(0.5, 2); }
      if (!inView(c.x, c.y, 50)) {
        c.dir = (st.cx - c.x) * sx + (st.cy - c.y) * sy >= 0 ? 1 : -1;
        if (c.state === 'idle') { c.state = 'walk'; c.timer = 2.5; }
      }
      c.v += (want - c.v) * Math.min(1, dt * 7);
      c.x += sx * c.dir * c.v * dt;
      c.y += sy * c.dir * c.v * dt;
      c.ph += dt * c.v / (5 * s);
      c.frame = c.state === 'wave' ? c.k + 2 : c.v > 3 * s ? c.k + (Math.floor(c.ph) % 2) : c.k;
    }
    // ---- 虾：慢慢游，受惊向后一弹
    for (const p of C.shrimps) {
      p.ph += dt;
      const th = threat(p.x, p.y, 150 * s);
      if (th && p.flick <= 0) {
        p.a = Math.atan2(th.y - p.y, th.x - p.x) + rnd(-0.4, 0.4);
        p.v = -rnd(260, 340) * s;
        p.flick = 0.4;
      }
      p.timer -= dt;
      if (p.flick > 0) {
        p.flick -= dt;
        p.v *= Math.pow(0.006, dt);
      } else {
        if (p.timer < 0) {
          p.timer = rnd(1.5, 5);
          p.a += rnd(-0.9, 0.9);
          if (!inView(p.x, p.y, 40)) p.a = Math.atan2(st.cy - p.y, st.cx - p.x);
          p.v = rnd(14, 26) * s;
        }
        p.v *= Math.pow(0.45, dt);
      }
      p.x += Math.cos(p.a) * p.v * dt;
      p.y += Math.sin(p.a) * p.v * dt;
      p.frame = p.flick > 0.12 ? CR.SHRIMP + 1 : CR.SHRIMP;
    }
    // ---- 乌龟：慢悠悠地划水，偶尔冒个泡
    for (const t of C.turtles) {
      const th = threat(t.x, t.y, 160 * s);
      if (th) { t.flee = 2; t.tx = t.x + (t.x - th.x) * 2; t.ty = t.y + (t.y - th.y) * 2; }
      if (t.flee > 0) t.flee -= dt;
      if (Math.hypot(t.tx - t.x, t.ty - t.y) < 30 * s || !inView(t.tx, t.ty, 80)) {
        if (t.rest <= 0 && Math.random() < 0.4) t.rest = rnd(2, 6);
        const p = randInView(90);
        t.tx = p.x; t.ty = p.y;
      }
      let want = t.flee > 0 ? 48 * s : 14 * s;
      if (t.rest > 0 && t.flee <= 0) { t.rest -= dt; want = 0; }
      t.a += clamp(angleTo(t.a, Math.atan2(t.ty - t.y, t.tx - t.x)), -0.5 * dt, 0.5 * dt) * (t.flee > 0 ? 3 : 1);
      t.v += (want - t.v) * Math.min(1, dt * 1.2);
      t.x += Math.cos(t.a) * t.v * dt;
      t.y += Math.sin(t.a) * t.v * dt;
      t.ph += dt * (0.5 + t.v / (12 * s));
      t.frame = CR.TURTLE + (Math.floor(t.ph) % 2);
      t.bubble -= dt;
      if (t.bubble < 0) {
        t.bubble = rnd(10, 22);
        const hx = t.x + Math.cos(t.a) * t.size * 0.3, hy = t.y + Math.sin(t.a) * t.size * 0.3;
        splash(hx, hy, -0.35, 1.8, 1);
        st.sparks.push({ x: hx, y: hy, h: 0, life: 0, max: 0.8, size: 12 });
      }
    }
    // ---- 田螺：一点点往前挪
    for (const n of C.snails) {
      n.ph += dt;
      n.a += Math.sin(n.ph * 0.3) * 0.08 * dt;
      if (!inView(n.x, n.y, 30)) n.a += clamp(angleTo(n.a, Math.atan2(st.cy - n.y, st.cx - n.x)), -0.3 * dt, 0.3 * dt);
      n.x += Math.cos(n.a) * 2.2 * s * dt;
      n.y += Math.sin(n.a) * 2.2 * s * dt;
    }
    // ---- 青蛙：蹲在睡莲叶上，被惊动就跳开，跳进水里就游到另一片叶子上
    for (const f of C.frogs) {
      f.t += dt;
      if (f.state === 'sit') {
        if (!f.pad) { f.state = 'swim'; continue; }
        f.x = f.pad.x; f.y = f.pad.y;
        f.timer -= dt;
        const th = threat(f.x, f.y, 130 * s);
        if (th || f.timer < 0) {
          const pad = freePad(f.pad, f, 420 * s);
          f.from = { x: f.x, y: f.y };
          if (pad && Math.random() < (th ? 0.5 : 0.75)) { f.to = pad; f.toPt = null; }
          else {
            f.to = null;
            const away = th ? Math.atan2(f.y - th.y, f.x - th.x) : Math.random() * TAU;
            let pt = { x: f.x + Math.cos(away) * rnd(150, 240) * s, y: f.y + Math.sin(away) * rnd(150, 240) * s };
            if (!inView(pt.x, pt.y, 60)) pt = randInView(80);
            f.toPt = pt;
          }
          const tgt = f.to || f.toPt;
          f.dist = Math.hypot(tgt.x - f.x, tgt.y - f.y);
          f.dur = 0.5 + f.dist / (700 * s);
          f.rot = Math.atan2(tgt.y - f.y, tgt.x - f.x);
          f.pad = null;
          f.state = 'jump';
          f.t = 0;
          splash(f.x, f.y, -0.5, 2.2, 0);
        }
      } else if (f.state === 'jump') {
        const tgt = f.to || f.toPt;
        const k = Math.min(1, f.t / f.dur);
        f.x = f.from.x + (tgt.x - f.from.x) * k;
        f.y = f.from.y + (tgt.y - f.from.y) * k;
        f.h = Math.sin(k * Math.PI) * (40 * s + f.dist * 0.3);
        if (k >= 1) {
          f.h = 0;
          if (f.to) {
            f.state = 'sit'; f.pad = f.to; f.timer = rnd(14, 40);
            splash(f.x, f.y, -0.6, 2.4, 1);
            f.to.vx += Math.cos(f.rot) * 30 * s; f.to.vy += Math.sin(f.rot) * 30 * s; f.to.vr += rnd(-0.6, 0.6);
          } else {
            f.state = 'swim'; f.timer = rnd(2, 5);
            splash(f.x, f.y, -1.3, 3.0, 2);
            spark(f.x, f.y, 5);
          }
          f.t = 0;
        }
      } else if (f.state === 'swim') {
        // 蛙泳：一蹬一停
        f.timer -= dt;
        const pad = f.timer < 0 ? freePad(null, f, 900 * s) : null;
        const tgt = pad || f.toPt || randInView(80);
        const dx = tgt.x - f.x, dy = tgt.y - f.y, d = Math.hypot(dx, dy);
        f.rot += clamp(angleTo(f.rot, Math.atan2(dy, dx)), -1.5 * dt, 1.5 * dt);
        const kickT = (f.t % 1.1) / 1.1;
        if (kickT < dt / 1.1 + 0.001) { f.kick = 1; drop(f.x, f.y, -0.35, 2.2); }
        f.kick *= Math.pow(0.05, dt);
        const sp = 70 * s * f.kick;
        f.x += Math.cos(f.rot) * sp * dt;
        f.y += Math.sin(f.rot) * sp * dt;
        if (pad && d < pad.size * 0.35) { f.state = 'sit'; f.pad = pad; f.timer = rnd(14, 40); splash(f.x, f.y, -0.5, 2.2, 0); }
      }
      f.frame = f.state === 'sit' ? CR.FROG : CR.FROG + 1;
    }
    // ---- 水黾：一下一下地滑，脚下点出小涟漪
    for (const w of C.striders) {
      w.timer -= dt;
      const th = threat(w.x, w.y, 140 * s);
      if (w.timer < 0 || (th && w.v < 40 * s)) {
        w.a = th ? Math.atan2(w.y - th.y, w.x - th.x) + rnd(-0.5, 0.5) : w.a + rnd(-1.4, 1.4);
        if (!inView(w.x, w.y, 80)) w.a = Math.atan2(st.cy - w.y, st.cx - w.x) + rnd(-0.4, 0.4);
        w.v = (th ? rnd(200, 260) : rnd(80, 150)) * s;
        w.timer = rnd(0.7, 2.4);
        drop(w.x, w.y, -0.2, 1.4);
      }
      w.v *= Math.pow(0.03, dt);
      w.x += Math.cos(w.a) * w.v * dt;
      w.y += Math.sin(w.a) * w.v * dt;
    }
    // ---- 蜻蜓：飞一阵、停一停、点一下水，或者落在芦苇尖、睡莲花上
    for (const d of C.flies) {
      d.timer -= dt;
      const sp = project(d.x, d.h, d.y);
      const near = st.t - m.t < 0.6 && m.sx != null && Math.hypot(m.sx - sp.x, m.sy - sp.y) < 110 * s;
      const clicked = st.clicks.some((c) => st.t - c.t < 0.3 && Math.hypot(c.sx - sp.x, c.sy - sp.y) < 160 * s);
      if ((near || clicked) && d.state !== 'fly') { d.state = 'fly'; d.perch = null; d.tgt = { ...randInView(140), h: rnd(110, 170) * s }; d.fast = 1.6; }
      if (pal.night > 0.5 && d.state !== 'perch' && !d.perch) {
        const ps = perchSpots();
        if (ps.length) { d.perch = ps[Math.floor(Math.random() * ps.length)]; d.tgt = d.perch; d.state = 'fly'; }
      }
      if (d.state === 'fly' || d.state === 'dip') {
        const t = d.tgt;
        const dx = t.x - d.x, dy = t.y - d.y, dh = t.h - d.h;
        const dist = Math.hypot(dx, dy, dh);
        const spd = (d.state === 'dip' ? 120 : 160) * s * (d.fast || 1);
        const k = Math.min(1, dt * 3);
        d.vx += ((dx / (dist || 1)) * spd - d.vx) * k;
        d.vy += ((dy / (dist || 1)) * spd - d.vy) * k;
        d.vh += ((dh / (dist || 1)) * spd - d.vh) * k;
        d.fast = Math.max(1, (d.fast || 1) - dt * 0.5);
        if (dist < 14 * s) {
          if (d.state === 'dip') {
            splash(d.x, d.y, -0.9, 2.2, 2);
            spark(d.x, d.y, 3);
            d.state = 'fly';
            d.tgt = { x: d.x + rnd(-80, 80) * s, y: d.y + rnd(-60, 60) * s, h: rnd(90, 150) * s };
          } else if (d.perch) {
            d.state = 'perch'; d.timer = pal.night > 0.5 ? 1e9 : rnd(5, 14); d.vx = d.vy = d.vh = 0;
          } else { d.state = 'hover'; d.timer = rnd(0.4, 1.6); }
        }
      } else if (d.state === 'hover') {
        d.vx *= 0.8; d.vy *= 0.8; d.vh *= 0.8;
        d.x += Math.sin(st.t * 9 + d.size) * 6 * s * dt;
        if (d.timer < 0) {
          const r = Math.random();
          if (r < 0.25) { d.state = 'dip'; d.tgt = { x: d.x + rnd(-60, 60) * s, y: d.y + rnd(-40, 40) * s, h: 0 }; }
          else if (r < 0.5) {
            const ps = perchSpots();
            if (ps.length) { d.perch = ps[Math.floor(Math.random() * ps.length)]; d.tgt = d.perch; d.state = 'fly'; }
            else { d.state = 'fly'; d.tgt = { ...randInView(140), h: rnd(80, 160) * s }; }
          } else { d.state = 'fly'; d.tgt = { ...randInView(140), h: rnd(80, 160) * s }; }
        }
      } else if (d.state === 'perch') {
        if (d.timer < 0 && pal.night <= 0.5) { d.state = 'fly'; d.perch = null; d.tgt = { ...randInView(140), h: rnd(80, 160) * s }; }
      }
      if (d.state !== 'perch') {
        d.x += d.vx * dt; d.y += d.vy * dt; d.h = Math.max(0, d.h + d.vh * dt);
        if (Math.hypot(d.vx, d.vy) > 10 * s) d.rot += clamp(angleTo(d.rot, Math.atan2(d.vy, d.vx)), -5 * dt, 5 * dt);
      }
      d.frame = d.state === 'perch' ? CR.FLY : CR.FLY + (Math.floor(st.t * 30) % 2);
    }
  }
  // 画到池底（世界贴图）里的：蟹、虾、龟、螺
  function floorCritterInst() {
    const C = st.critters, out = [];
    for (const n of C.snails) out.push(n.x, n.y, n.a, n.size, CR.SNAIL, 1, 1, 0);
    for (const c of C.crabs) out.push(c.x, c.y, c.face, c.size * (c.state === 'wave' ? 1 + 0.03 * Math.sin(st.t * 12) : 1), c.frame, 1, 1, 0);
    for (const p of C.shrimps) out.push(p.x, p.y, p.a, p.size * (1 + 0.03 * Math.sin(p.ph * 3)), p.frame, 0.92, 1, 0);
    for (const t of C.turtles) out.push(t.x, t.y, t.a, t.size, t.frame, 1, 1, 0);
    return out;
  }
  // 画在水面层里的：蹲着、游着的青蛙，水黾
  function surfaceCritterInst() {
    const C = st.critters, out = [];
    for (const f of C.frogs) if (f.state !== 'jump') out.push(f.x, f.y, f.rot, f.size * (f.state === 'swim' ? 0.95 : 1), f.frame, f.state === 'swim' ? 0.88 : 1, 1, f.state === 'swim' ? (floatOK ? 0.5 : 0) : 0);
    for (const w of C.striders) out.push(w.x, w.y, w.a, w.size, CR.STRIDER, 1, 1, 0);
    return out;
  }

  /* ================================================================ 落叶 */
  function newLeaf(x, y) {
    const dark = Math.random() < 0.42;
    const idx = dark ? [8, 9, 10, 11, 15][Math.floor(Math.random() * 5)] : [0, 1, 2, 3, 4, 5, 6, 7, 12, 13, 14][Math.floor(Math.random() * 11)];
    return { x, y, rot: Math.random() * TAU, vr: rnd(-0.05, 0.05), size: rnd(52, 118) * st.s, idx, vx: 0, vy: 0, a: 1, ph: Math.random() * 10, fall: 0, fade: 0 };
  }
  function layoutLeaves() {
    st.leaves = [];
    const n = Math.round(60 * S.leaves * (st.W * st.H) / (1920 * 1080));
    let guard = 0;
    while (st.leaves.length < Math.min(MAXL - 10, n) && guard++ < 8000) {
      const x = Math.random() * st.W, y = Math.random() * st.H;
      const d = Math.hypot((x - st.cx) / st.SH, (y - st.cy) / st.SH);
      const db = Math.hypot((x - boat.x) / st.SH, (y - boat.y) / st.SH);
      if (Math.random() > Math.min(1, 0.04 + d * d * 2.4) || db < 0.24) continue;
      st.leaves.push(newLeaf(x, y));
    }
  }

  /* ================================================================ 锦鲤 */
  const KOI_KINDS = [0, 0, 0, 1, 1, 1, 2, 2, 4, 3];
  const KOI_NAMES = ['红白锦鲤', '大正三色', '橙黄金', '山吹黄金', '乌鲤', '银鳞小鱼', '蝌蚪', '泥鳅'];
  const KOI_INFO = [
    { en: 'Kohaku Koi', where: '浅滩光斑', color: '#e2533d', desc: '白身托着几块朱红，最爱在光斑里慢慢地游。' },
    { en: 'Taisho Sanke', where: '石缝水草', color: '#d9473a', desc: '红白之间点着几粒墨斑，性子温和，常在石头边打转。' },
    { en: 'Orange Ogon', where: '睡莲叶下', color: '#f0902a', desc: '通身橙金，日头底下像一块会游的琥珀。' },
    { en: 'Yamabuki Ogon', where: '暖水浅湾', color: '#e8c23a', desc: '嫩黄如山吹花，傍晚最爱浮到水面上来。' },
    { en: 'Karasu', where: '深潭暗影', color: '#33363c', desc: '一身墨色，喜欢藏在暗处的石头底下。' },
    { en: 'Silver Minnow', where: '成群浅游', color: '#8aa3a0', desc: '成群结队的小银鱼，一惊就四散开。' },
    { en: 'Tadpole', where: '浅水', color: '#3a332b', desc: '小蝌蚪找妈妈。' },
    { en: 'Pond Loach', where: '泥底石缝', color: '#8f7c55', desc: '滑溜溜的泥鳅，平时贴着池底钻来钻去，一不留神就从手里溜走。' },
  ];
  function newFish(edge) {
    const kind = KOI_KINDS[Math.floor(Math.random() * KOI_KINDS.length)];
    const side = Math.random() < 0.5;
    const f = {
      x: edge ? (side ? -120 : st.W + 120) : rnd(0.15, 0.85) * st.W,
      y: rnd(0.15, 0.9) * st.H,
      a: edge ? (side ? 0 : Math.PI) : Math.random() * TAU, v: 0,
      base: rnd(26, 44), L: rnd(95, 150) * st.s, kind, depth: rnd(0.15, 0.85),
      ph: Math.random() * 10, amp: 0.4, tx: 0, ty: 0, flee: 0, rest: 0, fade: edge ? 0 : 1, hook: null,
    };
    pickTarget(f);
    return f;
  }
  function smallSchool(kind, L0, L1, n, base) {
    kind = kind == null ? 5 : kind;
    L0 = L0 || 46; L1 = L1 || 60; n = n || 5; base = base || rnd(45, 65);
    const cx = st.cx + rnd(-0.4, 0.4) * st.SW, cy = st.cy + rnd(-0.3, 0.3) * st.SH;
    const lead = { x: cx, y: cy, a: Math.random() * TAU, v: 0, base, L: rnd(L0, L1) * st.s, kind, depth: kind === 6 ? 0.1 : rnd(0.3, 0.7), ph: 0, amp: kind === 6 ? 0.9 : 0.5, tx: 0, ty: 0, flee: 0, rest: 0, fade: 1, school: true };
    pickTarget(lead);
    const out = [lead];
    for (let i = 0; i < n; i++) {
      out.push({ ...lead, x: cx - rnd(20, 70) * st.s, y: cy + rnd(-30, 30) * st.s, ph: Math.random() * 10, L: rnd(L0 * 0.85, L1 * 0.95) * st.s, leader: lead, ox: -rnd(20, 80) * st.s * (L1 / 60), oy: rnd(-36, 36) * st.s * (L1 / 60) });
    }
    return out;
  }
  function pickTarget(f) {
    f.tx = st.cx + rnd(-0.6, 0.6) * st.SW;
    f.ty = st.cy + rnd(-0.45, 0.4) * st.SH;
  }
  function populateFish() {
    st.fish = [];
    for (let i = 0; i < S.fish; i++) st.fish.push(newFish(false));
    if (S.fish > 0) {
      st.fish.push(...smallSchool());
      st.fish.push(...smallSchool());
      st.fish.push(...smallSchool(6, 30, 38, 9, 30));         // 一群小蝌蚪
      for (let i = 0; i < 2; i++) {                            // 贴着池底的泥鳅
        const f = newFish(false);
        Object.assign(f, { kind: 7, L: rnd(100, 125) * st.s, base: rnd(14, 22), depth: 0.85, lazy: true });
        st.fish.push(f);
      }
    }
    fishing.hooked = null;
  }
  function updateFish(dt) {
    const m = st.mouse;
    const recent = st.t - m.t < 3;
    const bob = fishing.bobber;
    for (const f of st.fish) {
      f.fade = Math.min(1, f.fade + dt * 0.5);
      let tx = f.tx, ty = f.ty, want = f.base * st.s, turn = 1.3;
      if (f.leader) {
        const L = f.leader, c = Math.cos(L.a), s = Math.sin(L.a);
        tx = L.x + f.ox * c - f.oy * s;
        ty = L.y + f.ox * s + f.oy * c;
        want = Math.max(10, L.v * (0.85 + Math.hypot(tx - f.x, ty - f.y) / (120 * st.s)));
        turn = 3;
      } else if (f.hook && bob) {
        const dx = bob.x - f.x, dy = bob.y - f.y, d = Math.hypot(dx, dy);
        const stopAt = f.L * 0.42;
        tx = bob.x - (dx / (d || 1)) * stopAt;
        ty = bob.y - (dy / (d || 1)) * stopAt;
        want = clamp(d - stopAt, 0, 200) * 0.5 + 6 * st.s;
        if (f.hook === 'bite') { tx = bob.x - Math.cos(f.a) * stopAt; ty = bob.y - Math.sin(f.a) * stopAt; want = 4 * st.s; }
        turn = 2.2;
        if (d < stopAt * 1.4) f.a += clamp(angleTo(f.a, Math.atan2(dy, dx)), -2 * dt, 2 * dt);
      } else {
        const dm = Math.hypot(m.x - f.x, m.y - f.y);
        if (recent && m.speed > 1100 * st.s && dm < 230 * st.s) f.flee = 1.3;
        if (f.flee > 0) {
          f.flee -= dt;
          const fx = f.fleeX != null ? f.fleeX : m.x, fy = f.fleeY != null ? f.fleeY : m.y;
          tx = f.x + (f.x - fx) * 3;
          ty = f.y + (f.y - fy) * 3;
          want = 230 * st.s;
          turn = 4;
          if (f.flee <= 0) f.fleeX = f.fleeY = null;
        } else if (recent && dm < 330 * st.s && m.speed < 700 * st.s) {
          const ang = st.t * 0.5 + f.ph;
          tx = m.x + Math.cos(ang) * 70 * st.s;
          ty = m.y + Math.sin(ang) * 70 * st.s;
          want = f.base * st.s * 0.8;
        } else if (Math.hypot(f.tx - f.x, f.ty - f.y) < 40 * st.s) {
          if (f.rest <= 0 && Math.random() < (f.lazy ? 0.75 : 0.25)) f.rest = f.lazy ? rnd(3, 8) : rnd(1, 3);
          pickTarget(f);
        }
        if (f.rest > 0) {
          f.rest -= dt;
          want *= 0.15;
        }
      }
      const da = angleTo(f.a, Math.atan2(ty - f.y, tx - f.x));
      if (!(f.hook && bob && Math.hypot(bob.x - f.x, bob.y - f.y) < f.L * 0.6)) f.a += clamp(da, -turn * dt, turn * dt);
      f.v += (want - f.v) * Math.min(1, dt * 1.5);
      f.x += Math.cos(f.a) * f.v * dt;
      f.y += Math.sin(f.a) * f.v * dt;
      f.ph += dt * (3 + f.v / (14 * st.s)) + (f.hook === 'bite' ? dt * 6 : 0);
      f.amp = 0.35 + Math.min(0.6, f.v / (110 * st.s)) + (f.hook === 'bite' ? 0.25 : 0);
      if (!f.leader && !f.hook && (f.x < -260 || f.x > st.W + 260 || f.y < -260 || f.y > st.H + 260)) pickTarget(f);
    }
  }

  /* ================================================================ 划船 */
  // 船只能停在镜头看得见的范围里
  function clampToView(x, y) {
    const mx = 0.1 * st.SW, my = 0.14 * st.SH;
    let p = { x, y };
    for (let i = 0; i < 2; i++) {
      const s = project(p.x, 0, p.y);
      const sx = clamp(s.x, mx, st.SW - mx), sy = clamp(s.y, my * 1.3, st.SH - my);
      p = screenToWorld(sx, sy);
    }
    return p;
  }
  function setTarget(x, y) {
    if (!S.sail) return;
    let t = clampToView(x, y);
    for (const rk of st.rocks) {
      if (!rk.block) continue;
      const dx = t.x - rk.x, dz = t.y - rk.z, d = Math.hypot(dx, dz) || 1, lim = rk.wl + 90 * st.s;
      if (d < lim) t = { x: rk.x + (dx / d) * lim, y: rk.z + (dz / d) * lim };
    }
    boat.target = t;
    if (['cast', 'wait', 'nibble', 'bite', 'escape', 'settle'].includes(fishing.state)) stow();
    else if (fishing.state === 'none') boat.rowing = true;
  }
  function oarGeom(side) {
    const ol = B3.oarlock(side);
    const piv = boatLocal(...ol);
    const yaw = boat.heading + side * (Math.PI / 2 + boat.oarA);
    // 划水时桨叶压进水里，回桨时抬起
    let pitch = 0.17;
    if (boat.rowing) pitch = boat.phase < 0.55 ? 0.2 : 0.08;
    boat.oarPitch = boat.oarPitch == null ? pitch : boat.oarPitch + (pitch - boat.oarPitch) * 0.25;
    const k = boatK();
    const L = 300 * k;
    const tip = { x: piv[0] + Math.cos(yaw) * Math.cos(boat.oarPitch) * L, y: piv[2] + Math.sin(yaw) * Math.cos(boat.oarPitch) * L };
    const handle = [piv[0] - Math.cos(yaw) * 50 * k, piv[1] + Math.sin(boat.oarPitch) * 50 * k, piv[2] - Math.sin(yaw) * 50 * k];
    return { piv, yaw, pitch: boat.oarPitch, tip, handle };
  }
  function bladeSplash(s, r) {
    for (const side of [-1, 1]) {
      const o = oarGeom(side);
      drop(o.tip.x, o.tip.y, s, r);
    }
  }
  function updateBoat(dt) {
    boat.bob += dt;
    updateScene(dt);
    const tgt = boat.target;
    if (tgt && fishing.state === 'none') boat.rowing = true;
    let thrust = 0;
    if (boat.rowing && tgt) {
      const dx = tgt.x - boat.x, dy = tgt.y - boat.y, d = Math.hypot(dx, dy);
      // 绕开露出水面的石头
      let vx = dx / (d || 1), vy = dy / (d || 1);
      for (const rk of st.rocks) {
        if (!rk.block) continue;
        const ox = boat.x - rk.x, oz = boat.y - rk.z, od = Math.hypot(ox, oz), R = rk.wl + 120 * st.s;
        if (od < R && od > 1) {
          const w = ((R - od) / R) * 2.2;
          vx += (ox / od) * w;
          vy += (oz / od) * w;
        }
      }
      const err = angleTo(boat.heading, Math.atan2(vy, vx));
      boat.heading += clamp(err, -1, 1) * 0.9 * dt;
      const prev = boat.phase;
      boat.phase = (boat.phase + dt * 0.72) % 1;
      if (boat.phase < 0.55) thrust = 170 * st.s * (Math.abs(err) > 1.1 ? 0.35 : 1);
      if (prev > boat.phase) bladeSplash(-0.9, 3.0);
      if (prev < 0.55 && boat.phase >= 0.55) bladeSplash(-0.45, 2.6);
      if (d < 46 * st.s || (d < 140 * st.s && Math.abs(err) > 2.2)) {
        boat.rowing = false;
        boat.target = null;
        fishing.state = 'settle';
        fishing.t = 0;
      }
    }
    boat.v += thrust * dt;
    boat.v -= boat.v * 0.95 * dt;
    if (Math.abs(boat.v) < 0.5) boat.v = 0;
    boat.x += Math.cos(boat.heading) * boat.v * dt;
    boat.y += Math.sin(boat.heading) * boat.v * dt;
    for (const rk of st.rocks) {
      if (!rk.block) continue;
      const ox = boat.x - rk.x, oz = boat.y - rk.z, od = Math.hypot(ox, oz), lim = rk.wl + 46 * st.s;
      if (od < lim && od > 0.1) { boat.x = rk.x + (ox / od) * lim; boat.y = rk.z + (oz / od) * lim; boat.v *= 0.9; }
    }
    let a;
    if (boat.rowing) {
      const ph = boat.phase;
      a = ph < 0.55 ? -0.5 + 1.0 * ease(ph / 0.55) : 0.5 - 1.0 * ease((ph - 0.55) / 0.45);
    } else a = 1.15;
    boat.oarA += (a - boat.oarA) * Math.min(1, dt * (boat.rowing ? 12 : 2.2));
    boat.wakeT -= dt;
    if (boat.v > 12 * st.s && boat.wakeT < 0) {
      boat.wakeT = 0.14;
      const k = clamp(boat.v / (90 * st.s), 0, 1.3);
      const b = boatPoint(BM.bow[0] - 20, BM.bow[1]);
      drop(b.x, b.y, -0.5 * k, 2.6);
      const sgn = Math.random() < 0.5 ? -1 : 1;
      const s2 = boatPoint(BM.stern[0] + 10, BM.stern[1] + sgn * 60);
      drop(s2.x, s2.y, -0.45 * k, 3.2);
    }
    boat.ringT -= dt;
    if (boat.ringT < 0) {
      boat.ringT = boat.v > 12 * st.s ? 0.3 : 0.6;
      const H = BM.hullRing[boat.ringI++ % BM.hullRing.length];
      const q = boatPoint(H[0], H[1]);
      drop(q.x, q.y, -0.32, 3.0);
    }
    const cap = hullCapsule();
    for (const L of st.leaves.concat(st.pads)) {
      const r = distToSeg(L.x, L.y, cap.a, cap.b);
      const lim = cap.r + L.size * 0.32;
      if (r.d < lim && r.d > 0.01) {
        const push = (lim - r.d);
        L.x += (r.nx / r.d) * push * 0.5;
        L.y += (r.ny / r.d) * push * 0.5;
        L.vx += (r.nx / r.d) * (20 + boat.v * 0.6);
        L.vy += (r.ny / r.d) * (20 + boat.v * 0.6);
        L.vr += (Math.random() - 0.5) * 0.3;
      }
    }
  }

  /* ================================================================ 垂钓 */
  function stow() {
    fishing.state = 'stow';
    fishing.t = 0;
    releaseHooked(false);
  }
  function releaseHooked(flee) {
    const f = fishing.hooked;
    if (f) {
      f.hook = null;
      if (flee) { f.flee = 2; f.fleeX = fishing.bobber ? fishing.bobber.x : boat.x; f.fleeY = fishing.bobber ? fishing.bobber.y : boat.y; }
    }
    fishing.hooked = null;
  }
  function pickHookFish() {
    const b = fishing.bobber;
    let best = null, bd = 1e9;
    for (const f of st.fish) {
      if (f.leader || f.school || f.hook || f.fade < 1 || f.flee > 0) continue;
      const d = Math.hypot(f.x - b.x, f.y - b.y);
      if (d < bd) { bd = d; best = f; }
    }
    if (best && bd < 900 * st.s) {
      best.hook = 'approach';
      fishing.hooked = best;
    }
  }
  function tryPull() {
    if (fishing.state !== 'bite') return false;
    startPull();
    return true;
  }
  function startPull() {
    const b = fishing.bobber;
    fishing.state = 'pull';
    fishing.t = 0;
    const f = fishing.hooked;
    let kind, L;
    if (f) {
      kind = f.kind;
      L = f.L;
      st.fish.splice(st.fish.indexOf(f), 1);
    } else {
      kind = KOI_KINDS[Math.floor(Math.random() * KOI_KINDS.length)];
      L = rnd(95, 150) * st.s;
    }
    fishing.hooked = null;
    fishing.jump = { kind, L, x0: b.x, y0: b.y, p: [b.x, 0, b.y], h: 0 };
    splash(b.x, b.y, -1.6, 3.2, 3);
    spark(b.x, b.y, 12);
  }
  function updateFishing(dt) {
    const F = fishing;
    F.t += dt;
    const mode = S.fishing;
    if (boat.target && ['cast', 'wait', 'nibble', 'escape', 'settle'].includes(F.state)) stow();
    const home = bobberHome();
    const rodTarget = { none: 0, stow: 0, settle: 0 }[F.state] !== undefined ? 0 : 1;
    F.rod += (rodTarget - F.rod) * Math.min(1, dt * (rodTarget ? 3 : 5));
    if (F.state !== 'pull') F.lift = Math.max(0, (F.lift || 0) - dt * 2);
    if (F.bobber && F.state !== 'cast' && F.state !== 'pull' && F.state !== 'stow') {
      F.bobber.x += (home.x - F.bobber.x) * Math.min(1, dt * 0.8);
      F.bobber.y += (home.y - F.bobber.y) * Math.min(1, dt * 0.8);
    }
    const g = rodGeom();
    switch (F.state) {
      case 'none':
        F.bobber = null;
        if (mode !== 'off' && !boat.target && !boat.rowing && boat.v < 8 * st.s && F.t > 1.5) { F.state = 'cast'; F.t = 0; }
        break;
      case 'stow':
        if (F.bobber) {
          F.bobber.x += (g.tip[0] - F.bobber.x) * Math.min(1, dt * 6);
          F.bobber.y += (g.tip[2] - F.bobber.y) * Math.min(1, dt * 6);
          F.bobber.h = (F.bobber.h || 0) + (g.tip[1] - (F.bobber.h || 0)) * Math.min(1, dt * 6);
          F.bobber.dip = 0;
        }
        if (F.t > 0.45) { F.state = 'none'; F.t = 0; F.bobber = null; }
        break;
      case 'settle':
        if (F.t > 1.1) { F.state = mode === 'off' ? 'none' : 'cast'; F.t = 0; }
        break;
      case 'cast': {
        const k = clamp((F.t - 0.5) / 0.75, 0, 1);
        if (k <= 0) F.bobber = { x: g.tip[0], y: g.tip[2], h: g.tip[1], dip: 0 };
        else {
          F.bobber.x = g.tip[0] + (home.x - g.tip[0]) * ease(k);
          F.bobber.y = g.tip[2] + (home.y - g.tip[2]) * ease(k);
          F.bobber.h = g.tip[1] * (1 - k) + Math.sin(k * Math.PI) * 60 * st.s;
        }
        if (k >= 1) {
          F.bobber.h = 0;
          splash(F.bobber.x, F.bobber.y, -0.9, 2.6, 2);
          F.state = 'wait';
          F.t = 0;
          F.timer = rnd(5, 13);
        }
        break;
      }
      case 'wait':
        F.bobber.dip *= 0.9;
        F.ringT = (F.ringT || 0) - dt;
        if (F.ringT < 0) { F.ringT = rnd(2.0, 3.2); splash(F.bobber.x, F.bobber.y, -0.42, 2.4, 2); }
        if (!F.hooked && F.t > 0.5 && F.timer - F.t < 5.5) pickHookFish();
        if (F.t > F.timer && (!F.hooked || Math.hypot(F.hooked.x - F.bobber.x, F.hooked.y - F.bobber.y) < F.hooked.L * 0.75)) {
          F.state = 'nibble';
          F.t = 0;
          F.nibbles = 1 + Math.floor(Math.random() * 3);
        }
        if (F.t > F.timer + 9) { releaseHooked(false); F.t = 0; F.timer = rnd(3, 8); }
        break;
      case 'nibble': {
        const per = 0.95;
        const k = (F.t % per) / per;
        F.bobber.dip = Math.max(0, Math.sin(k * Math.PI * 2.2)) * 0.45 * (k < 0.5 ? 1 : 0);
        if (F.t > per * F.nibbles) {
          F.state = 'bite';
          F.t = 0;
          F.auto = mode === 'auto' ? rnd(0.45, 0.9) : -1;
          if (F.hooked) F.hooked.hook = 'bite';
          splash(F.bobber.x, F.bobber.y, -1.0, 2.8, 2);
        } else if (Math.abs((F.t % per) - 0.1) < dt) drop(F.bobber.x, F.bobber.y, -0.45, 2.0);
        break;
      }
      case 'bite':
        F.bobber.dip = Math.min(1, F.bobber.dip + dt * 7);
        if (Math.random() < dt * 6) drop(F.bobber.x + rnd(-8, 8), F.bobber.y + rnd(-8, 8), -0.35, 2.2);
        if (F.auto > 0 && F.t > F.auto) {
          if (Math.random() < 0.8) startPull();
          else { F.state = 'escape'; F.t = 0; }
        } else if (F.t > 1.7) {
          F.state = 'escape';
          F.t = 0;
        }
        break;
      case 'escape':
        if (F.t < dt * 1.5) {
          splash(F.bobber.x, F.bobber.y, -0.8, 2.6, 1);
          releaseHooked(true);
          toast('鱼跑了……', '下次早点提竿', true);
        }
        F.bobber.dip *= 0.85;
        if (F.t > 1.2) { F.state = 'wait'; F.t = 0; F.timer = rnd(4, 9); }
        break;
      case 'pull': {
        const J = F.jump;
        F.lift = F.t < 1.9 ? ease(F.t / 0.35) : 1 - ease((F.t - 1.9) / 0.5);
        const hang = J ? [g.tip[0], g.tip[1] - J.L * 0.55, g.tip[2]] : null;
        if (J && F.t < 0.6) {
          const k = ease(F.t / 0.6);
          J.p = [J.x0 + (hang[0] - J.x0) * k, hang[1] * k + Math.sin(k * Math.PI) * 30 * st.s, J.y0 + (hang[2] - J.y0) * k];
        } else if (J && F.t < 1.8) {
          J.p = [hang[0] + Math.sin(st.t * 3) * 4 * st.s, hang[1], hang[2]];
          if (!J.toasted) {
            J.toasted = true;
            showCatch(J.kind, Math.round(J.L / st.s / (J.kind === 7 ? 6.5 : 3.1)));
          }
        } else if (J && F.t < 2.35) {
          const k = ease((F.t - 1.8) / 0.55);
          const out = rotLocal(0, 90 * st.s, boat.heading);
          J.rx = J.rx || g.tip[0] + out.x;
          J.rz = J.rz || g.tip[2] + out.y;
          J.p = [J.p[0] + (J.rx - J.p[0]) * Math.min(1, dt * 8), J.p[1] * (1 - k), J.p[2] + (J.rz - J.p[2]) * Math.min(1, dt * 8)];
        } else {
          if (J && !J.released) {
            J.released = true;
            splash(J.p[0], J.p[2], -1.3, 3.0, 2);
            spark(J.p[0], J.p[2], 6);
            const f = newFish(false);
            Object.assign(f, { x: J.p[0], y: J.p[2], kind: J.kind, L: J.L, a: boat.heading + Math.PI / 2, v: 120 * st.s, flee: 1.6, fleeX: boat.x, fleeY: boat.y, depth: 0.15 });
            st.fish.push(f);
            F.jump = null;
          }
          if (F.t > 3.2) { F.state = 'wait'; F.t = 0; F.timer = rnd(6, 14); F.bobber = { ...home, h: 0, dip: 0 }; splash(home.x, home.y, -0.7, 2.4, 1); }
        }
        break;
      }
    }
  }
  // 渔获记录：今天几尾、一共几尾、每种鱼的最好成绩（存在本地，出错就只记在内存里）
  const REC_KEY = 'fengyue.pond.records';
  let rec = { day: '', dayN: 0, total: 0, best: {} };
  try { rec = Object.assign(rec, JSON.parse(localStorage.getItem(REC_KEY) || '{}')); } catch (e) { /* 忽略 */ }
  function record(kind, cm) {
    const day = new Date().toDateString();
    if (rec.day !== day) { rec.day = day; rec.dayN = 0; }
    rec.dayN++;
    rec.total++;
    const isNew = cm > (rec.best[kind] || 0);
    if (isNew) rec.best[kind] = cm;
    try { localStorage.setItem(REC_KEY, JSON.stringify(rec)); } catch (e) { /* 忽略 */ }
    return isNew;
  }
  const cardEl = document.getElementById('card');
  const tallyEl = document.getElementById('tally');
  const bangEl = document.getElementById('bang');
  let cardTimer = 0;
  function timeLabel() {
    const h = hourNow();
    return h >= 5 && h < 9 ? '清晨' : h >= 9 && h < 16.5 ? '白昼' : h >= 16.5 && h < 19.5 ? '黄昏' : '夜晚';
  }
  function showCatch(kind, cm) {
    const isNew = record(kind, cm);
    updateTally();
    if (!S.toast || !cardEl) return;
    const info = KOI_INFO[kind];
    cardEl.querySelector('.where').textContent = `${timeLabel()} · ${info.where}`;
    cardEl.querySelector('.name').textContent = KOI_NAMES[kind];
    cardEl.querySelector('.len b').textContent = cm;
    cardEl.querySelector('.en').textContent = info.en;
    cardEl.querySelector('.desc').textContent = info.desc + ' 看一眼，放回水里。';
    cardEl.querySelector('.ico').style.fill = info.color;
    cardEl.classList.toggle('new', isNew);
    cardEl.classList.add('on');
    st.cardUntil = st.t + 4.6;
  }
  function updateTally() {
    if (!tallyEl) return;
    const today = rec.day === new Date().toDateString() ? rec.dayN : 0;
    tallyEl.querySelector('span').textContent = `今天 ${today} 尾 · 共 ${rec.total} 尾`;
    tallyEl.classList.toggle('on', !!S.toast && rec.total > 0);
  }
  const toastEl = document.getElementById('toast');
  let toastTimer = 0;
  function toast(title, sub, quiet) {
    if (!S.toast || !toastEl) return;
    toastEl.innerHTML = `<div class="t1">${title}</div>${sub ? `<div class="t2">${sub}</div>` : ''}`;
    toastEl.classList.toggle('quiet', !!quiet);
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('on'), quiet ? 1800 : 3600);
  }

  /* ================================================================ 输入（屏幕坐标 → 水面坐标） */
  function moveTo(sx, sy) {
    const w = screenToWorld(sx, sy);
    const x = w.x, y = w.y;
    const m = st.mouse;
    const now = st.t;
    const d = Math.hypot(x - m.px, y - m.py);
    const dtm = Math.max(0.016, now - m.t);
    if (m.px >= 0) m.speed = m.speed * 0.6 + (d / dtm) * 0.4;
    m.x = x; m.y = y; m.px = x; m.py = y; m.t = now; m.sx = sx; m.sy = sy;
    const ld = Math.hypot(x - m.lastDrop.x, y - m.lastDrop.y);
    if (ld > 13 * st.s) {
      const k = Math.min(1, 0.3 + m.speed / (1500 * st.s)) * S.ripple;
      if (k > 0) splash(x, y, -1.15 * k, 3.8, 2);
      m.lastDrop.x = x; m.lastDrop.y = y;
      for (const L of st.leaves.concat(st.pads)) {
        const dx = L.x - x, dy = L.y - y, dd = Math.hypot(dx, dy);
        if (dd < 80 * st.s && dd > 0.1) {
          const push = (1 - dd / (80 * st.s)) * Math.min(260, m.speed * 0.25) * st.s;
          L.vx += (dx / dd) * push * 0.6;
          L.vy += (dy / dd) * push * 0.6;
          L.vr += (Math.random() - 0.5) * 0.8;
        }
      }
    }
  }
  const press = { x: 0, y: 0, t: 0, used: false, down: false };
  function onDown(sx, sy) {
    st.lastInput = st.t;
    press.x = sx; press.y = sy; press.t = performance.now(); press.down = true;
    press.used = tryPull();
    const w = screenToWorld(sx, sy);
    st.clicks.push({ x: w.x, y: w.y, sx, sy, t: st.t });
    if (st.clicks.length > 8) st.clicks.shift();
    if (S.ripple > 0) splash(w.x, w.y, -2.0 * S.ripple, 4.0, 3);
    if (!press.used) {
      for (const f of st.fish) if (!f.hook && Math.hypot(f.x - w.x, f.y - w.y) < 260 * st.s) f.flee = 1.2;
      for (const L of st.leaves) {
        const dx = L.x - w.x, dy = L.y - w.y, dd = Math.hypot(dx, dy);
        if (dd < 160 * st.s && dd > 0.1) { L.vx += (dx / dd) * 120 * st.s; L.vy += (dy / dd) * 120 * st.s; }
      }
    }
  }
  function onUp(sx, sy) {
    if (!press.down) return;
    press.down = false;
    if (press.used) return;
    const moved = Math.hypot(sx - press.x, sy - press.y);
    if (moved > 12 || performance.now() - press.t > 600) return;
    // 点在船上（按屏幕上船的样子判断）不动
    const c = project(boat.x, 40 * st.s, boat.y);
    if (Math.hypot(sx - c.x, (sy - c.y) * 1.2) < 85 * st.s) return;
    const w = screenToWorld(sx, sy);
    setTarget(w.x, w.y);
  }
  window.addEventListener('pointermove', (e) => moveTo(e.clientX, e.clientY));
  window.addEventListener('pointerdown', (e) => onDown(e.clientX, e.clientY));
  window.addEventListener('pointerup', (e) => onUp(e.clientX, e.clientY));
  if (window.fengyueHost) {
    const h = window.fengyueHost;
    if (h.onCursor) h.onCursor((p) => moveTo(p.x, p.y));
    if (h.onClick) h.onClick((p) => { onDown(p.x, p.y); onUp(p.x, p.y); });
  }
  // 桌面应用的「亲自垂钓」全屏窗口：Esc 回到桌面
  if (C.role === 'interactive') {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && window.fengyueHost && window.fengyueHost.exitInteractive) window.fengyueHost.exitInteractive();
    });
    const hint = document.createElement('div');
    hint.className = 'esc-hint';
    hint.textContent = '点击水面划船 · 浮漂下沉时点击提竿 · Esc 返回桌面';
    document.body.appendChild(hint);
    setTimeout(() => hint.classList.add('off'), 5000);
  }

  /* ================================================================ 时辰调色 */
  const RAMP_DAY = [[0.008, 0.03, 0.03], [0.02, 0.09, 0.08], [0.045, 0.2, 0.17], [0.11, 0.4, 0.32], [0.27, 0.68, 0.52], [0.58, 0.9, 0.72], [0.92, 0.97, 0.8], [1.0, 0.97, 0.88]];
  const RAMP_DUSK = [[0.012, 0.025, 0.03], [0.03, 0.08, 0.08], [0.07, 0.17, 0.16], [0.17, 0.33, 0.28], [0.42, 0.55, 0.42], [0.8, 0.72, 0.5], [0.98, 0.84, 0.6], [1.0, 0.93, 0.8]];
  const RAMP_NIGHT = [[0.006, 0.015, 0.03], [0.015, 0.05, 0.08], [0.03, 0.12, 0.17], [0.07, 0.25, 0.32], [0.18, 0.46, 0.55], [0.45, 0.72, 0.8], [0.8, 0.9, 0.95], [1.0, 0.95, 0.85]];
  const KEYS = [
    [0, { amb: [0.1, 0.15, 0.21], glow: [0.16, 0.42, 0.5], sun: [0.55, 0.7, 0.95], caust: [0.5, 0.75, 1.0], spec: [0.6, 0.75, 0.95], sky: [0.03, 0.06, 0.1], deep: [0.02, 0.05, 0.08], lamp: 1, beam: [0.025, 0.05, 0.08], edge: 0.42, th: 0.66, warm: 0, night: 1 }],
    [5.8, { amb: [0.19, 0.27, 0.27], glow: [0.28, 0.6, 0.55], sun: [1.7, 1.3, 0.85], caust: [1.0, 0.85, 0.6], spec: [1.0, 0.85, 0.65], sky: [0.1, 0.1, 0.09], deep: [0.04, 0.1, 0.1], lamp: 0.35, beam: [0.2, 0.16, 0.1], edge: 0.6, th: 0.62, warm: 0.7, night: 0.2 }],
    [9, { amb: [0.24, 0.38, 0.35], glow: [0.36, 0.95, 0.74], sun: [2.0, 1.85, 1.45], caust: [1.0, 1.0, 0.75], spec: [1.0, 1.0, 0.88], sky: [0.1, 0.16, 0.15], deep: [0.05, 0.14, 0.125], lamp: 0, beam: [0.16, 0.3, 0.3], edge: 0.6, th: 0.6, warm: 0, night: 0 }],
    [16, { amb: [0.24, 0.38, 0.35], glow: [0.36, 0.92, 0.72], sun: [2.0, 1.8, 1.35], caust: [1.0, 0.97, 0.72], spec: [1.0, 0.95, 0.8], sky: [0.11, 0.15, 0.13], deep: [0.05, 0.14, 0.125], lamp: 0, beam: [0.16, 0.28, 0.26], edge: 0.6, th: 0.6, warm: 0.1, night: 0 }],
    [18.4, { amb: [0.18, 0.23, 0.23], glow: [0.3, 0.55, 0.5], sun: [2.0, 1.2, 0.65], caust: [1.0, 0.75, 0.45], spec: [1.0, 0.78, 0.5], sky: [0.14, 0.1, 0.07], deep: [0.04, 0.09, 0.09], lamp: 0.75, beam: [0.14, 0.08, 0.04], edge: 0.6, th: 0.61, warm: 1, night: 0 }],
    [20, { amb: [0.1, 0.15, 0.21], glow: [0.16, 0.42, 0.5], sun: [0.55, 0.7, 0.95], caust: [0.5, 0.75, 1.0], spec: [0.6, 0.75, 0.95], sky: [0.03, 0.06, 0.1], deep: [0.02, 0.05, 0.08], lamp: 1, beam: [0.025, 0.05, 0.08], edge: 0.42, th: 0.66, warm: 0, night: 1 }],
    [24, null],
  ];
  KEYS[KEYS.length - 1][1] = KEYS[0][1];
  let cycle0 = null;
  function hourNow() {
    if (S.time === 'cycle') {
      if (cycle0 == null) cycle0 = performance.now();
      return (6 + ((performance.now() - cycle0) / 1000) * (24 / 180)) % 24;
    }
    cycle0 = null;
    if (S.time === 'auto') {
      const d = new Date();
      return d.getHours() + d.getMinutes() / 60;
    }
    return +S.time;
  }
  function palette(h) {
    let i = 0;
    while (i < KEYS.length - 2 && KEYS[i + 1][0] <= h) i++;
    const a = KEYS[i][1], b = KEYS[i + 1][1];
    let t = (h - KEYS[i][0]) / (KEYS[i + 1][0] - KEYS[i][0]);
    t = t * t * (3 - 2 * t);
    const o = {};
    for (const k in a) o[k] = Array.isArray(a[k]) ? a[k].map((v, j) => v + (b[k][j] - v) * t) : a[k] + (b[k] - a[k]) * t;
    o.ramp = new Float32Array(24);
    for (let j = 0; j < 8; j++) for (let c = 0; c < 3; c++) {
      const day = RAMP_DAY[j][c] + (RAMP_DUSK[j][c] - RAMP_DAY[j][c]) * o.warm;
      o.ramp[j * 3 + c] = day + (RAMP_NIGHT[j][c] - day) * o.night;
    }
    return o;
  }

  /* ================================================================ 粒子 */
  function spark(x, y, n) {
    for (let i = 0; i < n; i++) st.sparks.push({ x: x + rnd(-30, 30) * st.s, y: y + rnd(-20, 20) * st.s, h: rnd(0, 20) * st.s, life: 0, max: rnd(0.5, 1.2), size: rnd(10, 22) });
  }
  function updateParticles(dt, pal) {
    if (Math.random() < dt * 2.5) {
      const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 0.42 * st.SH;
      st.sparks.push({ x: st.cx + Math.cos(a) * r * 1.3, y: st.cy + Math.sin(a) * r, h: 0, life: 0, max: rnd(0.8, 1.8), size: rnd(9, 18), amb: true });
    }
    st.sparks = st.sparks.filter((p) => (p.life += dt) < p.max).slice(-90);
    const nf = Math.round(34 * Math.max(0, pal.lamp - 0.2));
    while (st.flies.length < nf) st.flies.push({ x: st.cx + rnd(-0.8, 0.8) * st.SW, y: st.cy + rnd(-0.6, 0.5) * st.SH, h: rnd(15, 130) * st.s, a: Math.random() * TAU, ph: Math.random() * 10 });
    st.flies.length = Math.min(st.flies.length, nf);
    for (const f of st.flies) {
      f.a += Math.sin(st.t * 0.6 + f.ph) * dt;
      f.x += Math.cos(f.a) * 14 * st.s * dt;
      f.y += Math.sin(f.a) * 10 * st.s * dt;
      f.h += Math.sin(st.t * 0.8 + f.ph * 2) * 6 * st.s * dt;
      if (f.x < 0) f.x += st.W; if (f.x > st.W) f.x -= st.W;
      if (f.y < 0) f.y += st.H; if (f.y > st.H) f.y -= st.H;
    }
    while (st.motes.length < 50) st.motes.push({ x: st.cx + rnd(-0.6, 0.6) * st.SH, y: st.cy + rnd(-0.45, 0.45) * st.SH, h: rnd(10, 220) * st.s, ph: Math.random() * 10, sz: rnd(3, 7) });
    for (const m of st.motes) {
      m.x += (Math.sin(st.t * 0.21 + m.ph) * 6 + 2) * st.s * dt;
      m.y += (Math.cos(st.t * 0.17 + m.ph * 1.3) * 5 + 3) * st.s * dt;
      m.h += Math.sin(st.t * 0.3 + m.ph) * 3 * st.s * dt;
      if (Math.hypot((m.x - st.cx) / st.SH, (m.y - st.cy) / st.SH) > 0.62) { m.x = st.cx + rnd(-0.5, 0.5) * st.SH; m.y = st.cy + rnd(-0.4, 0.4) * st.SH; }
    }
  }

  /* ================================================================ 绘制 */
  function bindTex(unit, t, loc) {
    if (loc == null) return;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1i(loc, unit);
  }
  function setLight(p, pal) {
    gl.uniform1f(p.u.uTime, st.t);
    gl.uniform2f(p.u.uRes, st.W, st.H);
    gl.uniform2f(p.u.uCenter, st.cx, st.cy);
    gl.uniform1f(p.u.uNorm, st.SH);
    gl.uniform3fv(p.u.uAmb, pal.amb);
    gl.uniform3fv(p.u.uGlow, pal.glow);
    gl.uniform3fv(p.u.uSun, pal.sun);
    gl.uniform1f(p.u.uEdge, pal.edge);
    gl.uniform1f(p.u.uGlowR, 0.36);
    gl.uniform1f(p.u.uSplashTh, pal.th);
    bindTex(5, st.light.t, p.u.uLightMap);
  }
  function blendGrade(g) {
    gl.enable(gl.BLEND);
    gl.blendColor(0, 0, 0, g);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.CONSTANT_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
  const instArr = new Float32Array(MAXL * 8);
  function drawInst(vao, list, verts) {
    const n = Math.min(vao.max, list.length / 8);
    if (!n) return;
    instArr.set(list.length > instArr.length ? list.slice(0, instArr.length) : list);
    gl.bindBuffer(gl.ARRAY_BUFFER, vao.ib);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, instArr.subarray(0, n * 8));
    gl.bindVertexArray(vao.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, verts || vao.count, n);
  }
  // 船在池底的影子：沿用俯视的分层画（船身、两支桨、渔翁）
  function boatShadowSprites() {
    const k = boatK();
    const out = [];
    const fp = boatPoint(BM.fisher[0], BM.fisher[1]);
    out.push({ tex: 'hull', grid: [1, 1], inst: [boat.x, boat.y, boat.heading, BM.size * k, 0, 1, 1, 0], sh: 2.4, bias: 3.5, shK: 0.5 });
    for (const side of [-1, 1]) {
      const o = oarGeom(side);
      const cx = o.piv[0] + Math.cos(o.yaw) * (320 - BM.oarPivot[0]) * k, cy = o.piv[2] + Math.sin(o.yaw) * (320 - BM.oarPivot[0]) * k;
      out.push({ tex: 'oar', grid: [1, 1], inst: [cx, cy, o.yaw, 640 * k, 0, 1, 96 / 640, 0], sh: 2.6, bias: 2.0, shK: 0.4 });
    }
    out.push({ tex: 'fisher', grid: [2, 1], inst: [fp.x, fp.y, boat.heading, 512 * k, 1, 1, 1, 0], sh: 3.6, bias: 3.0, shK: 0.4 });
    return out;
  }
  // 动态网格：两条手臂（跟着桨柄或渔竿）、渔竿
  const dynData = new Float32Array(12000 * 9);
  function buildDynamic() {
    const mb = B3.dyn();
    const k = boatK();
    const M = B3.M;
    let hands;
    if (fishing.rod > 0.3 && !boat.rowing) {
      hands = J3.fishHands.map((h) => boatLocal(...h));
      // 提竿时手往回、往上收一点
      const lift = fishing.lift || 0;
      hands = hands.map((h) => [h[0] - Math.cos(boat.heading) * lift * 14 * k, h[1] + lift * 26 * k, h[2] - Math.sin(boat.heading) * lift * 14 * k]);
    } else {
      hands = [-1, 1].map((s) => oarGeom(s).handle);
    }
    J3.shoulder.forEach((sh, i) => {
      const s = boatLocal(...sh);
      const h = hands[i];
      const mid = [(s[0] + h[0]) / 2, (s[1] + h[1]) / 2 - 6 * k, (s[2] + h[2]) / 2];
      mb.tube(s, mid, 8 * k, 7 * k, M.CLOTH, 8);
      mb.tube(mid, h, 7 * k, 5.5 * k, M.CLOTH, 8);
      mb.sphere(h, 5.5 * k, M.SKIN, 1, 8, 6);
    });
    if (fishing.rod > 0.02) {
      const g = rodGeom();
      const bend = (fishing.state === 'pull' || fishing.state === 'bite' ? 1 : 0.3) * 16 * st.s;
      const pts = [];
      for (let i = 0; i <= 10; i++) {
        const u = i / 10;
        pts.push([g.base[0] + (g.tip[0] - g.base[0]) * u, g.base[1] + (g.tip[1] - g.base[1]) * u - u * u * bend, g.base[2] + (g.tip[2] - g.base[2]) * u]);
      }
      fishing.tip3 = pts[10];
      const bb = [g.base[0] - (g.tip[0] - g.base[0]) * 0.12, g.base[1] - (g.tip[1] - g.base[1]) * 0.12, g.base[2] - (g.tip[2] - g.base[2]) * 0.12];
      mb.tube(bb, pts[0], 3.4 * k, 3.2 * k, M.ROD, 6);
      for (let i = 0; i < 10; i++) mb.tube(pts[i], pts[i + 1], (3.2 - i * 0.24) * k, (3.2 - (i + 1) * 0.24) * k, M.ROD, 6);
    } else fishing.tip3 = null;
    const a = mb.a;
    const n = Math.min(a.length, dynData.length);
    dynData.set(a.length > dynData.length ? a.slice(0, n) : a);
    gl.bindBuffer(gl.ARRAY_BUFFER, dynMesh.buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, dynData.subarray(0, n));
    dynMesh.count = n / 9;
  }
  const ribbonData = new Float32Array(4096 * 4);
  function ribbon(pts, w0, w1) {
    let n = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[Math.min(pts.length - 1, i + 1)], r = pts[Math.max(0, i - 1)];
      let tx = q.x - r.x, ty = q.y - r.y;
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl; ty /= tl;
      const u = i / (pts.length - 1);
      const w = w0 + (w1 - w0) * u;
      ribbonData.set([p.x - ty * w, p.y + tx * w, u, -1, p.x + ty * w, p.y - tx * w, u, 1], n);
      n += 8;
    }
    gl.bindVertexArray(ribbonVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, ribbonBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, ribbonData.subarray(0, n));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, n / 4);
  }
  function glowAt(x, y) {
    const d = Math.hypot((x - st.cx) / st.SH * 0.78, (y - st.cy) / st.SH) / 0.36;
    return Math.exp(-d * d);
  }
  function lightLevel(x, y, pal) {
    return clamp(0.35 + glowAt(x, y) * 0.9 + pal.amb[1], 0.4, 1.4);
  }

  // 这一帧要画的所有网格：[网格, 模型矩阵, 描边宽度(模型单位), 水面切线 y]
  function sceneMeshes() {
    const k = boatK();
    const list = [];
    const boatM = m4.trs(boat.x, boatBob(), boat.y, boat.heading, k, Math.sin(boat.bob * 0.9) * 0.012);
    const cut = -3 * st.s;
    list.push([boatMesh, boatM, 1.5 / k, cut]);
    for (const side of [-1, 1]) {
      const o = oarGeom(side);
      list.push([oarMesh, m4.trs(o.piv[0], o.piv[1], o.piv[2], o.yaw, k, o.pitch), 1.5 / k, cut]);
    }
    list.push([dynMesh, IDENT, 1.5, cut]);
    for (const r of st.rocks) list.push([rockMeshes[r.m], r.M || (r.M = m4.trs(r.x, r.y, r.z, r.rot, r.r, 0)), 1.6 / r.r, 0]);
    for (const p of st.plants) list.push([plantMeshes[p.m], p.M || (p.M = m4.trs(p.x, -p.r * 0.32, p.z, p.rot, p.r, 0)), 1.2 / p.r, 0]);
    for (const p of st.reeds) list.push([reedMeshes[p.m], p.M || (p.M = m4.trs(p.x, 0, p.z, p.rot, p.r, 0)), 1.2 / p.r, 0]);
    for (const P of st.pads) {
      if (!P.flower) continue;
      const f = P.flower;
      const c = Math.cos(P.rot), sn = Math.sin(P.rot);
      list.push([lilyMesh, m4.trs(P.x + f.ox * c - f.oz * sn, 0.8 * st.s, P.y + f.ox * sn + f.oz * c, P.rot + f.rot, f.s, 0), 1.2 / f.s, 0]);
    }
    return list;
  }
  const IDENT = m4.trs(0, 0, 0, 0, 1, 0);
  // mode 1：水下一遍（只写本色与明暗，给水面合成用）；mode 0：水上一遍（描边 + 卡通光照 + 水线）
  function drawMeshes(list, mode, pal, lampK, lamp3) {
    const pm = P.mesh;
    gl.useProgram(pm.p);
    gl.uniformMatrix4fv(pm.u.uVP, false, cam.VP);
    gl.uniform3fv(pm.u.uEye, cam.eye);
    gl.uniform3fv(pm.u.uSunDir, norm3([-0.5, 0.78, -0.38]));
    gl.uniform1f(pm.u.uTime, st.t);
    gl.uniform1f(pm.u.uMode, mode);
    gl.uniform1f(pm.u.uPx, st.s);
    const gB = glowAt(boat.x, boat.y);
    const bright = (0.92 + 0.2 * gB) * (1 - pal.night * 0.5);
    const gn = norm3(pal.glow);
    const warmL = [1.0, 0.94, 0.84];
    const lc = [0, 1, 2].map((i) => (warmL[i] * 0.88 + gn[i] * 0.14) * bright);
    gl.uniform3fv(pm.u.uLightCol, lc);
    gl.uniform3fv(pm.u.uShadeCol, lc.map((v, i) => v * [0.5, 0.6, 0.66][i]));
    gl.uniform3fv(pm.u.uRimCol, pal.glow.map((v) => v * 1.1));
    gl.uniform3fv(pm.u.uLampPos, lamp3);
    gl.uniform3fv(pm.u.uLampCol, [1.0, 0.6, 0.3]);
    gl.uniform1f(pm.u.uLampK, lampK);
    gl.uniform3fv(pm.u.uOutlineCol, [0.04, 0.06, 0.06]);
    gl.uniform3fv(pm.u.uFoamCol, [0.86 * bright, 1.0 * bright, 0.95 * bright]);
    gl.uniform1f(pm.u.uFlip, 1);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    if (mode === 0) {
      gl.cullFace(gl.FRONT);
      gl.uniform1f(pm.u.uOutline, 1);
      for (const [mesh, M, infl, cut] of list) {
        gl.uniformMatrix4fv(pm.u.uModel, false, M);
        gl.uniform1f(pm.u.uInflate, infl * st.s);
        gl.uniform1f(pm.u.uCutY, cut);
        gl.bindVertexArray(mesh.vao);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
      }
      blendGrade(0.1);
    }
    gl.cullFace(gl.BACK);
    gl.uniform1f(pm.u.uOutline, 0);
    gl.uniform1f(pm.u.uInflate, 0);
    for (const [mesh, M, , cut] of list) {
      gl.uniformMatrix4fv(pm.u.uModel, false, M);
      gl.uniform1f(pm.u.uCutY, cut);
      gl.bindVertexArray(mesh.vao);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    }
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
  }

  function render(pal) {
    const W = st.W, H = st.H;
    const lamp3 = boatLocal(...B3.lamp);
    const lampK = pal.lamp * (0.9 + 0.1 * Math.sin(st.t * 9) * Math.sin(st.t * 5.3));
    const simT = st.simA ? st.simA.t : tex.floor;
    const F = fishing;

    // ---- 光照图（世界）
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, st.light.f);
    gl.viewport(0, 0, st.light.w, st.light.h);
    gl.useProgram(P.lightmap.p);
    gl.bindVertexArray(full);
    setLight(P.lightmap, pal);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // ---- 水下层（世界）
    gl.bindFramebuffer(gl.FRAMEBUFFER, st.uw.f);
    gl.viewport(0, 0, st.wpw, st.wph);
    gl.useProgram(P.floor.p);
    gl.bindVertexArray(full);
    bindTex(0, tex.floor, P.floor.u.uTex);
    gl.uniform2f(P.floor.u.uRes, W, H);
    // 池底贴图 2560×1440 铺在约 1.15 个屏幕宽的范围上
    const fpx = st.SW * 1.15;
    gl.uniform2f(P.floor.u.uFloorPx, fpx, fpx * 1440 / 2560);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    blendGrade(1);

    const leafArr = [];
    for (const L of st.leaves) leafArr.push(L.x, L.y - L.fall * 30 * st.s, L.rot, L.size * (1 + L.fall * 0.7), L.idx, L.a * (1 - L.fall * 0.3), 1, floatOK ? 1 : 0);
    const shadows = boatShadowSprites();
    const so = [15 * st.s, 21 * st.s];
    const sh = P.shadow;
    gl.useProgram(sh.p);
    gl.uniform3fv(sh.u.uCol, [0.0, 0.025, 0.025]);
    gl.uniform1f(sh.u.uCrisp, 0);
    bindTex(1, simT, sh.u.uSim);
    gl.uniform2f(sh.u.uRes, W, H);
    gl.uniform2f(sh.u.uOff, so[0] * 1.6, so[1] * 1.6);
    gl.uniform2f(sh.u.uGrid, 4, 4);
    gl.uniform1f(sh.u.uK, 0.5);
    gl.uniform1f(sh.u.uBias, 2.5);
    bindTex(0, tex.leaves, sh.u.uTex);
    drawInst(leafShadowVAO, leafArr, 6);
    const padArr = [];
    for (const Pd of st.pads) padArr.push(Pd.x, Pd.y, Pd.rot, Pd.size, Pd.idx, 1, 1, floatOK ? 0.6 : 0);
    gl.uniform2f(sh.u.uGrid, 4, 2);
    gl.uniform1f(sh.u.uK, 0.45);
    bindTex(0, tex.lilies, sh.u.uTex);
    drawInst(padShadowVAO, padArr, 6);
    for (const sp of shadows) {
      gl.uniform2f(sh.u.uOff, so[0] * sp.sh, so[1] * sp.sh);
      gl.uniform2f(sh.u.uGrid, sp.grid[0], sp.grid[1]);
      gl.uniform1f(sh.u.uK, sp.shK);
      gl.uniform1f(sh.u.uBias, sp.bias);
      bindTex(0, tex[sp.tex], sh.u.uTex);
      drawInst(spriteShadowVAO, sp.inst, 6);
    }
    // 石头、水草压在池底的软影
    {
      let n = 0;
      const sc = st.wpw / W;
      const put = (x, z, size, a) => { if (n < MAXP) { pointData.set([x, z, size * sc, 0, 7, a, 1, 0], n * 8); n++; } };
      for (const r of st.rocks) put(r.x + so[0] * 0.8, r.z + so[1] * 0.8, r.r * 2.6, 0.55);
      for (const p of st.plants) put(p.x + so[0], p.z + so[1], p.r * 2.0, 0.3);
      for (const p of st.reeds) put(p.x + so[0], p.z + so[1], p.r * 1.4, 0.3);
      if (n) {
        gl.useProgram(P.point.p);
        gl.uniform2f(P.point.u.uRes, W, H);
        gl.bindVertexArray(pointVAO);
        gl.bindBuffer(gl.ARRAY_BUFFER, pointBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, pointData.subarray(0, n * 8));
        blendGrade(1);
        gl.drawArrays(gl.POINTS, 0, n);
      }
    }
    // 小动物：先影子，后本体
    const crFloor = floorCritterInst();
    const crSurf = surfaceCritterInst();
    {
      gl.useProgram(sh.p);
      bindTex(1, simT, sh.u.uSim);
      gl.uniform2f(sh.u.uRes, W, H);
      gl.uniform3fv(sh.u.uCol, [0.0, 0.025, 0.025]);
      gl.uniform1f(sh.u.uCrisp, 0);
      gl.uniform2f(sh.u.uGrid, 4, 4);
      bindTex(0, tex.critters, sh.u.uTex);
      blendGrade(1);
      gl.uniform2f(sh.u.uOff, 3 * st.s, 4 * st.s);
      gl.uniform1f(sh.u.uK, 0.35);
      gl.uniform1f(sh.u.uBias, 1.5);
      drawInst(crShVAO, crFloor, 6);
      gl.uniform2f(sh.u.uOff, so[0] * 1.6, so[1] * 1.6);
      gl.uniform1f(sh.u.uK, 0.42);
      gl.uniform1f(sh.u.uBias, 1.2);
      drawInst(crShVAO, crSurf, 6);
      const air = [];
      for (const f of st.critters.frogs) if (f.state === 'jump') air.push(f.x + f.h * 0.35, f.y + f.h * 0.5, f.rot, f.size, f.frame, clamp(1 - f.h / (300 * st.s), 0.2, 1), 1, 0);
      for (const d of st.critters.flies) air.push(d.x + d.h * 0.35, d.y + d.h * 0.5, d.rot, d.size, d.frame, clamp(1 - d.h / (260 * st.s), 0.15, 1) * 0.8, 1, 0);
      gl.uniform1f(sh.u.uBias, 2.5);
      drawInst(crShVAO, air, 6);
      const pp = P.plain;
      gl.useProgram(pp.p);
      bindTex(1, simT, pp.u.uSim);
      gl.uniform2f(pp.u.uRes, W, H);
      gl.uniform2f(pp.u.uGrid, 4, 4);
      gl.uniform2f(pp.u.uOff, 0, 0);
      gl.uniform3fv(pp.u.uTint, [1.2, 1.18, 1.12]);
      bindTex(0, tex.critters, pp.u.uTex);
      blendGrade(0.2);
      drawInst(crUwVAO, crFloor, 6);
      blendGrade(1);
    }
    const fishArr = [];
    for (const f of st.fish) fishArr.push(f.x, f.y, f.a, f.L, f.ph, f.amp, f.kind, f.depth);
    const pf = P.fish;
    gl.useProgram(pf.p);
    bindTex(0, tex.koi, pf.u.uTex);
    gl.uniform2f(pf.u.uRes, W, H);
    gl.uniform3fv(pf.u.uWater, [0.08, 0.3, 0.28]);
    gl.uniform2f(pf.u.uOff, 18 * st.s, 26 * st.s);
    gl.uniform1f(pf.u.uShadow, 1);
    gl.uniform1f(pf.u.uShadowK, 0.42);
    gl.uniform1f(pf.u.uFade, 1);
    gl.uniform1f(pf.u.uBright, 1);
    drawInst(fishVAO, fishArr);
    // 钓上来的鱼在水底的影子
    if (F.jump && !F.jump.released) {
      const J = F.jump;
      const hh = J.p[1] / st.s;
      gl.uniform2f(pf.u.uOff, (10 + hh * 0.3) * st.s, (14 + hh * 0.45) * st.s);
      gl.uniform1f(pf.u.uShadowK, 0.3);
      drawInst(fishVAO, [J.p[0], J.p[2], boat.heading + Math.PI / 2, J.L, 0, 0, J.kind, 0]);
    }
    blendGrade(0.3);
    gl.uniform1f(pf.u.uShadow, 0);
    drawInst(fishVAO, fishArr);

    // ---- 水面层（世界）：落叶、咬钩光圈
    gl.bindFramebuffer(gl.FRAMEBUFFER, st.surf.f);
    gl.viewport(0, 0, st.wpw, st.wph);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const ps = P.surface;
    gl.useProgram(ps.p);
    setLight(ps, pal);
    bindTex(1, simT, ps.u.uSim);
    gl.uniform2f(ps.u.uOff, 0, 0);
    gl.uniform3fv(ps.u.uLamp, [1.0, 0.62, 0.3]);
    gl.uniform2f(ps.u.uLampPos, lamp3[0], lamp3[2]);
    gl.uniform1f(ps.u.uLampK, lampK);
    gl.uniform2f(ps.u.uGrid, 4, 4);
    gl.uniform1f(ps.u.uSunK, 1.0);
    gl.uniform1f(ps.u.uSat, 0.35);
    gl.uniform1f(ps.u.uFloorL, 0.3);
    gl.uniform1f(ps.u.uGain, 1.05);
    bindTex(0, tex.leaves, ps.u.uTex);
    drawInst(leafVAO, leafArr, 6);
    // 睡莲叶：比落叶更绿更亮
    gl.uniform2f(ps.u.uGrid, 4, 2);
    gl.uniform1f(ps.u.uSat, 0.3);
    gl.uniform1f(ps.u.uFloorL, 0.55);
    gl.uniform1f(ps.u.uGain, 1.12);
    bindTex(0, tex.lilies, ps.u.uTex);
    drawInst(padVAO, padArr, 6);
    // 青蛙、水黾
    gl.uniform2f(ps.u.uGrid, 4, 4);
    gl.uniform1f(ps.u.uSat, 0.25);
    gl.uniform1f(ps.u.uFloorL, 0.62);
    gl.uniform1f(ps.u.uGain, 1.1);
    bindTex(0, tex.critters, ps.u.uTex);
    drawInst(crSurfVAO, crSurf, 6);
    // 露出水面的石头、水草四周一圈白浪
    {
      let n = 0;
      const sc = st.wpw / W;
      const put = (x, z, size, a) => { if (n < MAXP) { pointData.set([x, z, size * sc, 0, 6, a, 1, 0], n * 8); n++; } };
      const wob = 1 + 0.03 * Math.sin(st.t * 2.0);
      for (const r of st.rocks) if (r.block) put(r.x, r.z, r.wl * 2.35 * wob, 0.22);
      for (const p of st.plants) put(p.x, p.z, p.r * 0.7 * wob, 0.18);
      for (const p of st.reeds) put(p.x, p.z, p.r * 0.6 * wob, 0.18);
      if (n) {
        gl.useProgram(P.point.p);
        gl.uniform2f(P.point.u.uRes, W, H);
        gl.bindVertexArray(pointVAO);
        gl.bindBuffer(gl.ARRAY_BUFFER, pointBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, pointData.subarray(0, n * 8));
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
        gl.drawArrays(gl.POINTS, 0, n);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
    }
    // 卡通白浪：船身贴水处一圈白边，外面再压一圈暗影，让船“坐”进水里
    gl.useProgram(sh.p);
    bindTex(1, simT, sh.u.uSim);
    gl.uniform2f(sh.u.uRes, W, H);
    gl.uniform2f(sh.u.uGrid, 1, 1);
    bindTex(0, tex.hull, sh.u.uTex);
    gl.uniform1f(sh.u.uBias, 0.5);
    gl.uniform3fv(sh.u.uCol, [0.0, 0.025, 0.025]);
    gl.uniform1f(sh.u.uCrisp, 1);
    gl.uniform1f(sh.u.uK, 0.5);
    gl.uniform2f(sh.u.uOff, 2 * st.s, 3 * st.s);
    drawInst(spriteShadowVAO, [boat.x, boat.y, boat.heading, BM.size * boatK() * 0.99, 0, 1, 1, 0], 6);
    gl.uniform1f(sh.u.uCrisp, 0);
    if (F.state === 'bite' && F.bobber) {
      const k = (F.t * 1.6) % 1;
      const pts = [[F.bobber.x, F.bobber.y, (40 + k * 70) * st.s, 3, (1 - k) * 0.9], [F.bobber.x, F.bobber.y, (40 + ((k + 0.5) % 1) * 70) * st.s, 3, (1 - (k + 0.5) % 1) * 0.6]];
      const sc = st.wpw / W;
      pts.forEach((q, i) => pointData.set([q[0], q[1], q[2] * sc, 0, q[3], q[4], 1, 0], i * 8));
      gl.useProgram(P.point.p);
      gl.uniform2f(P.point.u.uRes, W, H);
      gl.bindVertexArray(pointVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, pointBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, pointData.subarray(0, 16));
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      gl.drawArrays(gl.POINTS, 0, 2);
    }

    // ---- 屏幕：水面以下的 3D（沉在水里的石头、船底、草根），之后透过水面合成
    buildDynamic();
    const meshes = sceneMeshes();
    gl.bindFramebuffer(gl.FRAMEBUFFER, st.under.f);
    gl.viewport(0, 0, st.pw, st.ph);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    drawMeshes(meshes, 1, pal, lampK, lamp3);

    // ---- 屏幕：水面合成
    gl.bindFramebuffer(gl.FRAMEBUFFER, st.scene.f);
    gl.viewport(0, 0, st.pw, st.ph);
    gl.disable(gl.BLEND);
    const pw = P.water;
    gl.useProgram(pw.p);
    gl.bindVertexArray(full);
    setLight(pw, pal);
    bindTex(0, st.uw.t, pw.u.uUW);
    bindTex(1, simT, pw.u.uSim);
    bindTex(2, st.surf.t, pw.u.uSurf);
    bindTex(3, st.under.t, pw.u.uUnder);
    gl.uniformMatrix4fv(pw.u.uInvVP, false, cam.inv);
    gl.uniform3fv(pw.u.uEye, cam.eye);
    gl.uniform2f(pw.u.uSimTexel, 1 / st.simW, 1 / st.simH);
    gl.uniform3fv(pw.u.uCaust, pal.caust);
    gl.uniform1f(pw.u.uRefract, floatOK ? 0.05 : 0.0);
    gl.uniform3fv(pw.u.uSpecCol, pal.spec);
    gl.uniform3fv(pw.u.uSky, pal.sky);
    gl.uniform3fv(pw.u.uDeep, pal.deep);
    gl.uniform3fv(pw.u.uLamp, [1.0, 0.6, 0.28]);
    gl.uniform2f(pw.u.uLampPos, lamp3[0], lamp3[2]);
    gl.uniform1f(pw.u.uLampK, lampK);
    gl.uniform1f(pw.u.uDbg, C.debug === 'sim' ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // ---- 屏幕：水面以上的 3D（船、石头、水草、睡莲花）
    gl.bindFramebuffer(gl.FRAMEBUFFER, st.scene.f);
    gl.viewport(0, 0, st.pw, st.ph);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    drawMeshes(meshes, 0, pal, lampK, lamp3);

    // ---- 屏幕：空中的小动物（蜻蜓、跳起来的青蛙）
    {
      const list = [];
      const push = (x, h, y, rot, size, frame) => {
        const c = project(x, h, y);
        const c2 = project(x + Math.cos(rot) * 10, h, y + Math.sin(rot) * 10);
        list.push(c.x, c.y, Math.atan2(c2.y - c.y, c2.x - c.x), size * pxScale(x, y), frame, 1, 1, 0);
      };
      for (const f of st.critters.frogs) if (f.state === 'jump') push(f.x, f.h, f.y, f.rot, f.size, f.frame);
      for (const d of st.critters.flies) push(d.x, d.h, d.y, d.rot, d.size, d.frame);
      if (list.length) {
        const pp = P.plain;
        gl.useProgram(pp.p);
        bindTex(1, simT, pp.u.uSim);
        gl.uniform2f(pp.u.uRes, st.SW, st.SH);
        gl.uniform2f(pp.u.uGrid, 4, 4);
        gl.uniform2f(pp.u.uOff, 0, 0);
        const b = (0.9 + 0.2 * glowAt(boat.x, boat.y)) * (1 - pal.night * 0.45);
        gl.uniform3fv(pp.u.uTint, [b, b, b]);
        bindTex(0, tex.critters, pp.u.uTex);
        blendGrade(0.15);
        drawInst(crScrVAO, list, 6);
        gl.disable(gl.BLEND);
      }
    }

    // ---- 屏幕：鱼线
    const lt = lightLevel(boat.x, boat.y, pal) * (1 + lampK * 0.3);
    if (F.tip3) {
      let end = F.bobber ? [F.bobber.x, Math.max(0, F.bobber.h || 0), F.bobber.y] : null;
      if (F.jump && !F.jump.released) end = [F.jump.p[0], F.jump.p[1] + F.jump.L * 0.3, F.jump.p[2]];
      if (end && F.state !== 'none') {
        const tight = F.state === 'bite' || F.state === 'pull' ? 0.15 : 1;
        const lp = [];
        for (let i = 0; i <= 24; i++) {
          const u = i / 24;
          const x = F.tip3[0] + (end[0] - F.tip3[0]) * u, z = F.tip3[2] + (end[2] - F.tip3[2]) * u;
          let h = F.tip3[1] + (end[1] - F.tip3[1]) * u - Math.sin(u * Math.PI) * 24 * st.s * tight;
          h = Math.max(h, end[1] * u);
          lp.push(project(x, h, z));
        }
        blendGrade(0.6);
        gl.useProgram(P.ribbon.p);
        gl.uniform2f(P.ribbon.u.uRes, st.SW, st.SH);
        gl.uniform3fv(P.ribbon.u.uCol, [0.92 * lt, 0.96 * lt, 0.9 * lt]);
        gl.uniform1f(P.ribbon.u.uAlpha, 0.7);
        ribbon(lp, 0.85 * st.s + 0.35, 0.85 * st.s + 0.35);
      }
    }

    // ---- 屏幕：钓上来的鱼（挂在竿梢下，侧面朝着镜头）
    if (F.jump && !F.jump.released) {
      const J = F.jump;
      const c = project(J.p[0], J.p[1], J.p[2]);
      const top = F.tip3 ? project(...F.tip3) : project(J.p[0], J.p[1] + 50, J.p[2]);
      const sc = pxScale(J.p[0], J.p[2]);
      const ang = Math.atan2(top.y - c.y, top.x - c.x) + Math.sin(st.t * 11) * 0.35;
      gl.useProgram(pf.p);
      bindTex(0, tex.koi, pf.u.uTex);
      gl.uniform2f(pf.u.uRes, st.SW, st.SH);
      blendGrade(0.2);
      gl.uniform1f(pf.u.uShadow, 0);
      gl.uniform3fv(pf.u.uWater, [0.1, 0.3, 0.3]);
      gl.uniform1f(pf.u.uFade, 1);
      gl.uniform1f(pf.u.uBright, 0.9 + glowAt(boat.x, boat.y) * 0.25);
      drawInst(fishVAO, [c.x, c.y, ang, J.L * sc * 0.9, st.t * 18, 0.9, J.kind, -0.25]);
    }

    // ---- 屏幕：浮漂、闪光、萤火、浮尘、灯晕
    let n = 0;
    const pushP = (x, y, size, kind, a, extra) => {
      if (n >= MAXP) return;
      pointData.set([x, y, size * st.dpr, 0, kind, a, extra || 1, 0], n * 8);
      n++;
    };
    let normalN = 0;
    if (F.bobber && F.state !== 'none' && F.state !== 'pull') {
      const b = F.bobber;
      const vis = 1 - (b.dip || 0) * 0.85;
      const c = project(b.x, (b.h || 0) + 4 * st.s - (b.dip || 0) * 5 * st.s, b.y);
      const sc = pxScale(b.x, b.y);
      pushP(c.x, c.y, 15 * st.s * sc * (0.6 + 0.4 * vis), 2, vis, lightLevel(b.x, b.y, pal));
      normalN = 1;
    }
    for (const p of st.sparks) {
      const q = p.life / p.max;
      const c = project(p.x, p.h || 0, p.y);
      pushP(c.x, c.y, p.size * st.s * pxScale(p.x, p.y) * (0.6 + q * 0.6), 0, Math.sin(q * Math.PI) * (p.amb ? 0.5 : 0.9));
    }
    for (const f of st.flies) {
      const c = project(f.x, f.h, f.y);
      if (c.x < -40 || c.x > st.SW + 40 || c.y < -40 || c.y > st.SH + 40) continue;
      pushP(c.x, c.y, 26 * st.s * pxScale(f.x, f.y), 1, (0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(st.t * 1.7 + f.ph * 3), 3)) * Math.min(1, pal.lamp));
    }
    for (const m of st.motes) {
      const c = project(m.x, m.h, m.y);
      pushP(c.x, c.y, m.sz * st.s, 4, glowAt(m.x, m.y) * (0.25 + 0.25 * Math.sin(st.t * 1.3 + m.ph)) * (1 - pal.night * 0.5));
    }
    if (lampK > 0.02) {
      const c = project(...lamp3);
      pushP(c.x, c.y, 120 * st.s, 5, lampK * 0.45);
    }
    if (n) {
      gl.useProgram(P.point.p);
      gl.uniform2f(P.point.u.uRes, st.SW, st.SH);
      gl.bindVertexArray(pointVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, pointBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, pointData.subarray(0, n * 8));
      if (normalN) {
        blendGrade(0.2);
        gl.drawArrays(gl.POINTS, 0, normalN);
      }
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      if (n > normalN) gl.drawArrays(gl.POINTS, normalN, n - normalN);
    }

    // 咬钩时浮漂上方的“！”
    if (bangEl) {
      const show = F.state === 'bite' && S.fishing === 'interactive' && F.bobber;
      if (show) {
        const c = project(F.bobber.x, 0, F.bobber.y);
        bangEl.style.left = c.x + 'px';
        bangEl.style.top = (c.y - 46 * st.s) + 'px';
      }
      bangEl.classList.toggle('on', !!show);
    }

    // ---- 泛光与输出
    const bloom = S.quality !== 'low';
    gl.disable(gl.BLEND);
    gl.bindVertexArray(full);
    if (bloom) {
      gl.viewport(0, 0, st.bloomA.w, st.bloomA.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, st.bloomA.f);
      gl.useProgram(P.bright.p);
      bindTex(0, st.scene.t, P.bright.u.uTex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(P.blur.p);
      for (let i = 0; i < 3; i++) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, st.bloomB.f);
        bindTex(0, st.bloomA.t, P.blur.u.uTex);
        gl.uniform2f(P.blur.u.uDir, (1.5 + i * 1.5) / st.bloomA.w, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, st.bloomA.f);
        bindTex(0, st.bloomB.t, P.blur.u.uTex);
        gl.uniform2f(P.blur.u.uDir, 0, (1.5 + i * 1.5) / st.bloomA.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, st.pw, st.ph);
    const pfin = P.final;
    gl.useProgram(pfin.p);
    bindTex(0, st.scene.t, pfin.u.uScene);
    bindTex(1, st.bloomA.t, pfin.u.uBloom);
    gl.uniform1f(pfin.u.uBloomK, bloom ? 0.42 : 0);
    gl.uniform1f(pfin.u.uTime, st.t);
    gl.uniform2f(pfin.u.uRes, st.SW, st.SH);
    gl.uniform3fv(pfin.u.uRamp, pal.ramp);
    gl.uniform1f(pfin.u.uGrade, 0.42);
    gl.uniform3fv(pfin.u.uBeam, pal.beam);
    gl.uniform1f(pfin.u.uExpo, 1.25);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* ================================================================ 主循环 */
  let last = performance.now();
  let acc = 0;
  let ambT = 1, fallT = 12, wanderT = rnd(150, 260);
  const fpsEl = C.debug ? document.body.appendChild(Object.assign(document.createElement('div'), { className: 'fps' })) : null;
  let fN = 0, fT = 0, fMs = 0;

  function update(dt, pal) {
    st.t += dt;
    ambT -= dt;
    if (ambT < 0) {
      ambT = rnd(1.2, 3.5);
      drop(st.cx + rnd(-0.6, 0.6) * st.SW, st.cy + rnd(-0.5, 0.45) * st.SH, -rnd(0.7, 1.4), rnd(1.8, 2.8));
    }
    fallT -= dt;
    if (fallT < 0 && st.leaves.length) {
      fallT = rnd(14, 30);
      const L = newLeaf(st.cx + rnd(-0.4, 0.4) * st.SW, st.cy + rnd(-0.35, 0.35) * st.SH);
      L.fall = 1;
      st.leaves.push(L);
      if (st.leaves.length > MAXL - 2) st.leaves.shift();
      else {
        const old = st.leaves.find((x) => !x.fade && !x.fall);
        if (old) old.fade = 1;
      }
    }
    for (const L of st.leaves) {
      if (L.fall > 0) {
        L.fall = Math.max(0, L.fall - dt * 0.45);
        L.rot += dt * 1.2 * L.fall;
        L.a = Math.min(1, (1 - L.fall) * 3);
        if (L.fall === 0) splash(L.x, L.y, -1.1, 2.8, 1);
      }
      if (L.fade) L.a -= dt * 0.15;
      L.vx *= Math.pow(0.35, dt);
      L.vy *= Math.pow(0.35, dt);
      L.vr *= Math.pow(0.4, dt);
      L.x += (L.vx + 4 * st.s) * dt;
      L.y += (L.vy + Math.sin(st.t * 0.1 + L.ph) * 2 * st.s) * dt;
      L.rot += (L.vr + Math.sin(st.t * 0.3 + L.ph) * 0.02) * dt;
      if (L.x > st.W + 80) L.x = -80;
      if (L.x < -80) L.x = st.W + 80;
      if (L.y > st.H + 80) L.y = -80;
      if (L.y < -80) L.y = st.H + 80;
    }
    st.leaves = st.leaves.filter((L) => L.a > 0.01 || L.fall > 0);
    wanderT -= dt;
    if (S.wander && S.sail && wanderT < 0 && st.t - st.lastInput > 90 && fishing.state === 'wait') {
      wanderT = rnd(150, 300);
      const a = Math.random() * TAU;
      setTarget(st.cx + Math.cos(a) * rnd(0.12, 0.3) * st.SW, st.cy + Math.sin(a) * rnd(0.08, 0.25) * st.SH);
    }
    if (st.cardUntil && st.t > st.cardUntil) { st.cardUntil = 0; if (cardEl) cardEl.classList.remove('on'); }
    runEchoes();
    updateBoat(dt);
    updateFish(dt);
    updateCritters(dt, pal);
    updateFishing(dt);
    updateParticles(dt, pal);
    st.mouse.speed *= Math.pow(0.05, dt);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (C.paused || document.hidden) { last = now; return; }
    const minDt = 1000 / Math.max(10, Math.min(144, S.fps));
    if (now - last < minDt - 2) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const t0 = performance.now();
    const pal = palette(hourNow());
    update(dt, pal);
    acc += dt;
    let steps = 0;
    while (acc > 1 / 60 && steps < 4) { stepSim(); acc -= 1 / 60; steps++; }
    if (steps === 4) acc = 0;
    render(pal);
    if (fpsEl) {
      fN++; fT += dt; fMs += performance.now() - t0;
      if (fT > 1) { fpsEl.textContent = Math.round(fN / fT) + ' fps · ' + (fMs / fN).toFixed(1) + ' ms'; fN = fT = fMs = 0; }
    }
    clock();
  }

  /* ================================================================ 时钟（可选） */
  const clockEl = document.getElementById('clock');
  const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  let lastClock = '';
  function clock() {
    clockEl.classList.toggle('on', !!S.clock);
    if (!S.clock) return;
    const d = new Date();
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (hm === lastClock) return;
    lastClock = hm;
    clockEl.innerHTML = `<div class="hm">${hm}</div><div class="date">${d.getFullYear()} · ${d.getMonth() + 1} 月 ${d.getDate()} 日 · ${WEEK[d.getDay()]}</div>`;
  }

  /* ================================================================ 启动 */
  Promise.all(['floor', 'leaves', 'koi', 'boatHull', 'boatFisher', 'boatOar', 'lilies', 'critters'].map((k) => loadImg(A[k]))).then(([fl, lv, koi, hull, fisher, oar, lil, crit]) => {
    tex = { floor: imageTexture(fl, true), leaves: imageTexture(lv, true), koi: imageTexture(koi, true), hull: imageTexture(hull, true), fisher: imageTexture(fisher, true), oar: imageTexture(oar, true), lilies: imageTexture(lil, true), critters: imageTexture(crit, true) };
    gl.bindTexture(gl.TEXTURE_2D, tex.floor);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    resize();
    populateFish();
    window.addEventListener('resize', () => { clearTimeout(resize.t); resize.t = setTimeout(() => { resize(); }, 150); });
    C.on((s, p) => {
      if ('quality' in p) resize();
      if ('fish' in p) populateFish();
      if ('leaves' in p) layoutLeaves();
      if ('fishing' in p && s.fishing === 'off' && fishing.state !== 'none') stow();
      if ('toast' in p) updateTally();
      if ('paused' in p && !p.paused) last = performance.now();
    });
    setTimeout(() => splash(boat.x, boat.y + 60 * st.s, -0.9, 4, 2), 400);
    updateTally();
    document.body.classList.add('ready');
    requestAnimationFrame((n) => { last = n; requestAnimationFrame(frame); });
    const advance = (sec, path) => {
      const pal = palette(hourNow());
      const n = Math.round(sec * 60);
      for (let i = 0; i < n; i++) {
        if (path && path.length) {
          const p = path[Math.min(path.length - 1, Math.floor((i / n) * path.length))];
          if (p) moveTo(p[0], p[1]);
        }
        update(1 / 60, pal);
        stepSim();
      }
      render(pal);
    };
    window.POND = { st, boat, fishing, cam, drop, moveTo, advance, onDown, onUp, setTarget, project, screenToWorld };
  }).catch((e) => {
    console.error(e);
    document.getElementById('msg').textContent = '素材加载失败';
  });
})();
