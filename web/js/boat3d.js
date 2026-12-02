/* 乌篷小舟的 3D 网格（程序化生成），单位与俯视图的“船身图像素”相同：
   船长 760，原点在船身中心，x 指向船头，z 指向右舷，y 向上，水面 y = 0。
   顶点格式：位置 3 + 法线 3 + uv 2 + 材质号 1 = 9 个 float。 */
(function () {
  'use strict';
  const M = {
    HULL_OUT: 0, HULL_IN: 1, RAIL: 2, CANOPY: 3, CANOPY_IN: 4, WOOD: 5, HAT: 6, CAPE: 7,
    CLOTH: 8, SKIN: 9, LANTERN: 10, OAR: 11, DARK: 12, BASKET: 13, FLOOR: 14, ROD: 15,
    PETAL: 16, PISTIL: 17, ROCK: 18, PLANT: 19, REED: 20, REED_TOP: 21,
  };
  const BL = 760, BH = 118;

  // 单调三次插值（与 art/paint_boat.py 的船宽曲线一致）
  function pchip(xs, ys) {
    const n = xs.length, h = [], d = [], m = new Array(n);
    for (let i = 0; i < n - 1; i++) { h[i] = xs[i + 1] - xs[i]; d[i] = (ys[i + 1] - ys[i]) / h[i]; }
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (3 * (h[i - 1] + h[i])) / ((2 * h[i] + h[i - 1]) / d[i - 1] + (h[i] + 2 * h[i - 1]) / d[i]);
    return (x) => {
      if (x <= xs[0]) return ys[0];
      if (x >= xs[n - 1]) return ys[n - 1];
      let i = 0;
      while (x > xs[i + 1]) i++;
      const t = (x - xs[i]) / h[i], t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
    };
  }
  const HW = pchip([0, 0.05, 0.22, 0.42, 0.6, 0.76, 0.88, 0.96, 1.0], [0.68, 0.82, 0.96, 1.0, 0.96, 0.8, 0.55, 0.24, 0.0]);
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const width = (t) => HW(t) * BH;
  const sheer = (t) => 44 + 30 * sm(0.62, 1.0, t) ** 1.6 + 10 * (1 - sm(0.0, 0.14, t));   // 船舷高度：船头翘起
  const keel = (t) => -17 * Math.pow(Math.sin(Math.PI * Math.min(0.985, Math.max(0.015, t))), 0.55);
  const tx = (t) => (t - 0.5) * BL;

  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

  class MB {
    constructor() { this.a = []; }
    // 三角形：按给定法线自动纠正绕序，保证正面朝外
    tri(A, B, C) {
      const fn = cross(sub(B.p, A.p), sub(C.p, A.p));
      const n = add(add(A.n, B.n), C.n);
      if (dot(fn, n) < 0) { const t = B; B = C; C = t; }
      for (const V of [A, B, C]) this.a.push(V.p[0], V.p[1], V.p[2], V.n[0], V.n[1], V.n[2], V.uv[0], V.uv[1], V.m);
    }
    quad(A, B, C, D) { this.tri(A, B, C); this.tri(A, C, D); }
    // 参数曲面：f(u, v) → 点；normalHint(p, u, v) → 期望的法线方向
    grid(f, nu, nv, mat, hint, uvf) {
      const P = [];
      for (let i = 0; i <= nu; i++) {
        P[i] = [];
        for (let j = 0; j <= nv; j++) P[i][j] = f(i / nu, j / nv);
      }
      const N = [];
      for (let i = 0; i <= nu; i++) {
        N[i] = [];
        for (let j = 0; j <= nv; j++) {
          const du = sub(P[Math.min(nu, i + 1)][j], P[Math.max(0, i - 1)][j]);
          const dv = sub(P[i][Math.min(nv, j + 1)], P[i][Math.max(0, j - 1)]);
          let n = norm(cross(du, dv));
          const h = hint(P[i][j], i / nu, j / nv);
          if (dot(n, h) < 0) n = mul(n, -1);
          N[i][j] = n;
        }
      }
      const V = (i, j) => ({ p: P[i][j], n: N[i][j], uv: uvf ? uvf(i / nu, j / nv) : [i / nu, j / nv], m: mat });
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) this.quad(V(i, j), V(i + 1, j), V(i + 1, j + 1), V(i, j + 1));
      return P;
    }
    box(c, s, mat, rotY) {
      const r = rotY || 0, cr = Math.cos(r), sr = Math.sin(r);
      const rp = (x, y, z) => [c[0] + x * cr - z * sr, c[1] + y, c[2] + x * sr + z * cr];
      const rn = (x, y, z) => [x * cr - z * sr, y, x * sr + z * cr];
      const hx = s[0] / 2, hy = s[1] / 2, hz = s[2] / 2;
      const faces = [
        [[1, 0, 0], [[hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [hx, -hy, hz]]],
        [[-1, 0, 0], [[-hx, -hy, -hz], [-hx, hy, -hz], [-hx, hy, hz], [-hx, -hy, hz]]],
        [[0, 1, 0], [[-hx, hy, -hz], [hx, hy, -hz], [hx, hy, hz], [-hx, hy, hz]]],
        [[0, -1, 0], [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]]],
        [[0, 0, 1], [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]],
        [[0, 0, -1], [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz]]],
      ];
      for (const [n, q] of faces) {
        const nn = rn(...n);
        const vs = q.map((p, k) => ({ p: rp(...p), n: nn, uv: [k === 1 || k === 2 ? 1 : 0, k >= 2 ? 1 : 0], m: mat }));
        this.quad(vs[0], vs[1], vs[2], vs[3]);
      }
    }
    // 两点之间的圆台（r0 → r1）
    tube(p0, p1, r0, r1, mat, sides, caps) {
      const ax = norm(sub(p1, p0));
      let ref = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const e1 = norm(cross(ax, ref)), e2 = cross(ax, e1);
      const ring = (p, r, k) => {
        const out = [];
        for (let i = 0; i <= sides; i++) {
          const a = (i / sides) * Math.PI * 2;
          const n = add(mul(e1, Math.cos(a)), mul(e2, Math.sin(a)));
          out.push({ p: add(p, mul(n, r)), n, uv: [k, i / sides], m: mat });
        }
        return out;
      };
      const A = ring(p0, r0, 0), B = ring(p1, r1, 1);
      for (let i = 0; i < sides; i++) this.quad(A[i], B[i], B[i + 1], A[i + 1]);
      if (caps) {
        for (const [R, c, n] of [[A, p0, mul(ax, -1)], [B, p1, ax]]) {
          const cv = { p: c, n, uv: [0.5, 0.5], m: mat };
          for (let i = 0; i < sides; i++) this.tri(cv, { ...R[i], n }, { ...R[i + 1], n });
        }
      }
    }
    sphere(c, r, mat, sy, nu, nv) {
      nu = nu || 14; nv = nv || 9;
      this.grid((u, v) => {
        const a = u * Math.PI * 2, b = (v - 0.5) * Math.PI;
        return [c[0] + Math.cos(b) * Math.cos(a) * r, c[1] + Math.sin(b) * r * (sy || 1), c[2] + Math.cos(b) * Math.sin(a) * r];
      }, nu, nv, mat, (p) => sub(p, c));
    }
    f32() { return new Float32Array(this.a); }
  }

  /* ---------------------------------------------------------------- 船身 */
  function hullSection(t, s, inset) {
    const w = width(t), g = sheer(t), k = keel(t);
    const as = Math.abs(s);
    let z = w * s, y = k + (g - k) * Math.pow(as, 1.75);
    if (inset) {
      // 向内收一层板厚
      const k2 = k + inset * 1.4;
      z = Math.max(0, w - inset) * s;
      y = k2 + (g - k2) * Math.pow(as, 1.75);
    }
    return [tx(t), y, z];
  }

  function buildBoat() {
    const mb = new MB();
    const T0 = 0.0, T1 = 1.0;
    // 外壳
    mb.grid((u, v) => hullSection(T0 + (T1 - T0) * u, v * 2 - 1, 0), 64, 20, M.HULL_OUT,
      (p) => [0, p[1] - 22, p[2]], (u, v) => [u, v]);
    // 内壁（只到舱底板以上）
    const TI0 = 0.02, TI1 = 0.965;
    mb.grid((u, v) => hullSection(TI0 + (TI1 - TI0) * u, v * 2 - 1, 5), 60, 20, M.HULL_IN,
      (p) => [0, 22 - p[1], -p[2]], (u, v) => [u, v]);
    // 船舷顶面（外沿到内沿）
    for (const side of [-1, 1]) {
      const n = 60;
      for (let i = 0; i < n; i++) {
        const ta = TI0 + ((TI1 - TI0) * i) / n, tb = TI0 + ((TI1 - TI0) * (i + 1)) / n;
        const oa = hullSection(ta, side, 0), ob = hullSection(tb, side, 0);
        const ia = hullSection(ta, side, 5), ib = hullSection(tb, side, 5);
        const up = [0, 1, 0];
        mb.quad({ p: oa, n: up, uv: [ta, 0], m: M.RAIL }, { p: ob, n: up, uv: [tb, 0], m: M.RAIL }, { p: ib, n: up, uv: [tb, 1], m: M.RAIL }, { p: ia, n: up, uv: [ta, 1], m: M.RAIL });
      }
    }
    // 船尾封板
    {
      const n = 16, t = 0.0, c = [tx(t), (sheer(t) + keel(t)) / 2, 0];
      for (let i = 0; i < n; i++) {
        const a = hullSection(t, (i / n) * 2 - 1, 0), b = hullSection(t, ((i + 1) / n) * 2 - 1, 0);
        mb.tri({ p: c, n: [-1, 0, 0], uv: [0, 0.5], m: M.HULL_OUT }, { p: a, n: [-1, 0, 0], uv: [0, i / n], m: M.HULL_OUT }, { p: b, n: [-1, 0, 0], uv: [0, (i + 1) / n], m: M.HULL_OUT });
        const ai = hullSection(TI0, (i / n) * 2 - 1, 5), bi = hullSection(TI0, ((i + 1) / n) * 2 - 1, 5);
        const ci = [tx(TI0), (sheer(TI0) + keel(TI0)) / 2, 0];
        mb.tri({ p: ci, n: [1, 0, 0], uv: [0, 0.5], m: M.HULL_IN }, { p: ai, n: [1, 0, 0], uv: [0, i / n], m: M.HULL_IN }, { p: bi, n: [1, 0, 0], uv: [0, (i + 1) / n], m: M.HULL_IN });
      }
    }
    // 舱底板：平铺在船舱里
    const FY = -2;
    mb.grid((u, v) => {
      const t = 0.04 + 0.9 * u;
      const k2 = keel(t) + 7, g = sheer(t);
      const s = Math.pow(Math.max(0, (FY - k2) / (g - k2)), 1 / 1.75);
      const w = Math.max(0, width(t) - 5) * s;
      return [tx(t), FY, (v * 2 - 1) * w];
    }, 40, 6, M.FLOOR, () => [0, 1, 0], (u, v) => [u, v]);
    // 横梁（坐板）与两头的小甲板
    const thwart = (t, wd, mat) => {
      const g = sheer(t);
      const w = width(t) - 6;
      mb.box([tx(t), g - 9, 0], [wd, 6, w * 2], mat || M.WOOD);
    };
    thwart(0.585, 30);
    thwart(0.8, 26);
    thwart(0.075, 34);
    for (const [ta, tb] of [[0.865, 0.955], [0.025, 0.06]]) {
      mb.grid((u, v) => {
        const t = ta + (tb - ta) * u;
        const w = Math.max(0, width(t) - 6);
        return [tx(t), sheer(t) - 4, (v * 2 - 1) * w];
      }, 8, 4, M.WOOD, () => [0, 1, 0], (u, v) => [v * 3, u]);
    }
    // 乌篷：竹编拱篷，内外两层
    const CT0 = 0.14, CT1 = 0.45;
    const arch = (t, th, r0) => {
      const R = width(t) + 5 + r0;
      const g = sheer(t) - 2;
      return [tx(t), g + Math.sin(th) * R * 0.78, Math.cos(th) * R];
    };
    mb.grid((u, v) => arch(CT0 + (CT1 - CT0) * u, v * Math.PI, 0), 26, 18, M.CANOPY,
      (p) => [0, p[1] - 40, p[2]], (u, v) => [u, v]);
    mb.grid((u, v) => arch(CT0 + (CT1 - CT0) * u, v * Math.PI, -4), 26, 18, M.CANOPY_IN,
      (p) => [0, 40 - p[1], -p[2]], (u, v) => [u, v]);
    for (const t of [CT0, CT1]) {
      const dir = t === CT0 ? -1 : 1;
      mb.grid((u, v) => arch(t, u * Math.PI, -4 * v), 18, 1, M.CANOPY, () => [dir, 0, 0], (u, v) => [u, v]);
    }
    // 篷下一道竹骨压条
    for (let k = 0; k < 6; k++) {
      const t = CT0 + 0.02 + ((CT1 - CT0 - 0.04) * k) / 5;
      const pts = [];
      for (let i = 0; i <= 12; i++) pts.push(arch(t, (i / 12) * Math.PI, 1.6));
      for (let i = 0; i < 12; i++) mb.tube(pts[i], pts[i + 1], 2.2, 2.2, M.RAIL, 5);
    }
    // 鱼篓
    {
      const t = 0.69, x = tx(t), z = -58, y0 = -2;
      mb.tube([x, y0, z], [x, y0 + 30, z], 25, 21, M.BASKET, 14, true);
    }
    // 船灯：船头一根竹竿挑着纸灯笼
    {
      const base = [tx(0.88), sheer(0.88) - 2, -6];
      const top = [tx(0.965), sheer(0.88) + 74, -26];
      mb.tube(base, top, 3.5, 2.2, M.RAIL, 6);
      const lamp = [top[0] + 6, top[1] - 26, top[2]];
      mb.tube(top, add(lamp, [0, 18, 0]), 0.8, 0.8, M.DARK, 4);
      mb.sphere(lamp, 15, M.LANTERN, 1.25, 14, 9);
      mb.tube(add(lamp, [0, 17, 0]), add(lamp, [0, 21, 0]), 7, 7, M.DARK, 10, true);
      mb.tube(add(lamp, [0, -21, 0]), add(lamp, [0, -17, 0]), 6, 6, M.DARK, 10, true);
      buildBoat.lamp = lamp;
    }
    // 桨架
    for (const s of [-1, 1]) {
      const t = OAR_T, p = [tx(t), sheer(t) + 2, s * (width(t) - 3)];
      mb.tube(add(p, [0, -2, 0]), add(p, [0, 6, 0]), 4.5, 4.5, M.DARK, 8, true);
    }
    // 渔翁（坐在横梁上）
    const F = fisherFrame();
    // 腿：从坐处伸向前方的舱底
    for (const s of [-1, 1]) {
      const hip = [F.x + 6, F.seat + 6, s * 11], knee = [F.x + 40, F.seat + 18, s * 15], foot = [F.x + 56, FY + 5, s * 16];
      mb.tube(hip, knee, 9, 8, M.CLOTH, 9);
      mb.tube(knee, foot, 8, 6.5, M.CLOTH, 9);
      mb.box(add(foot, [6, -1, 0]), [20, 7, 11], M.DARK);
    }
    // 蓑衣：一圈蓬松的草，下摆参差
    {
      const n = 28, rings = 4;
      const P = [];
      for (let r = 0; r <= rings; r++) {
        P[r] = [];
        const q = r / rings;
        const y = F.seat + 74 - q * 72;
        for (let i = 0; i <= n; i++) {
          const a = (i / n) * Math.PI * 2;
          const jag = r === rings ? 1 + 0.12 * Math.sin(i * 2.7) + 0.08 * Math.sin(i * 5.3) : 1;
          const rad = (18 + q * 38) * jag;
          const yy = y - (r === rings ? 6 * Math.abs(Math.sin(i * 1.9)) : 0);
          P[r][i] = [F.x - 4 + Math.cos(a) * rad * 0.92, yy, Math.sin(a) * rad * 1.05];
        }
      }
      for (let r = 0; r < rings; r++) {
        for (let i = 0; i < n; i++) {
          const V = (rr, ii) => {
            const p = P[rr][ii];
            return { p, n: norm([p[0] - (F.x - 4), 0.45, p[2]]), uv: [ii / n, rr / rings], m: M.CAPE };
          };
          mb.quad(V(r, i), V(r + 1, i), V(r + 1, i + 1), V(r, i + 1));
        }
      }
      // 领口
      const c = [F.x - 4, F.seat + 74, 0];
      for (let i = 0; i < n; i++) mb.tri({ p: c, n: [0, 1, 0], uv: [0.5, 0], m: M.CAPE }, { p: P[0][i], n: [0, 1, 0], uv: [i / n, 0], m: M.CAPE }, { p: P[0][i + 1], n: [0, 1, 0], uv: [(i + 1) / n, 0], m: M.CAPE });
    }
    // 头与斗笠
    mb.sphere([F.x + 3, F.seat + 86, 0], 12, M.SKIN, 1.1, 12, 8);
    {
      const apex = [F.x + 2, F.seat + 128, 0], y0 = F.seat + 92, R = 76, n = 36;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
        const p0 = [apex[0] + Math.cos(a0) * R, y0, Math.sin(a0) * R], p1 = [apex[0] + Math.cos(a1) * R, y0, Math.sin(a1) * R];
        const nrm = (a) => norm([Math.cos(a) * 36, R, Math.sin(a) * 36]);
        mb.tri({ p: apex, n: nrm((a0 + a1) / 2), uv: [(i + 0.5) / n, 0], m: M.HAT }, { p: p0, n: nrm(a0), uv: [i / n, 1], m: M.HAT }, { p: p1, n: nrm(a1), uv: [(i + 1) / n, 1], m: M.HAT });
        const q0 = [apex[0] + Math.cos(a0) * R, y0 - 2.5, Math.sin(a0) * R], q1 = [apex[0] + Math.cos(a1) * R, y0 - 2.5, Math.sin(a1) * R];
        const out = (a) => [Math.cos(a), 0, Math.sin(a)];
        mb.quad({ p: p0, n: out(a0), uv: [i / n, 1], m: M.RAIL }, { p: q0, n: out(a0), uv: [i / n, 1], m: M.RAIL }, { p: q1, n: out(a1), uv: [(i + 1) / n, 1], m: M.RAIL }, { p: p1, n: out(a1), uv: [(i + 1) / n, 1], m: M.RAIL });
        const c = [apex[0], y0 - 2.5, 0];
        mb.tri({ p: c, n: [0, -1, 0], uv: [0.5, 0.5], m: M.CANOPY_IN }, { p: q0, n: [0, -1, 0], uv: [0, 0], m: M.CANOPY_IN }, { p: q1, n: [0, -1, 0], uv: [1, 0], m: M.CANOPY_IN });
      }
    }
    return mb.f32();
  }

  /* ---------------------------------------------------------------- 桨（转轴在原点，沿 +x） */
  function buildOar() {
    const mb = new MB();
    mb.tube([-62, 0, 0], [232, 0, 0], 4.2, 3.6, M.OAR, 8, true);
    // 桨叶
    const g = (u, v) => {
      const x = 222 + u * 112;
      const w = (14 + 8 * Math.sin(Math.min(1, u * 2.2) * Math.PI * 0.5)) * (1 - 0.25 * Math.max(0, u - 0.85) / 0.15);
      return [x, 0, (v * 2 - 1) * w];
    };
    for (const sy of [1.6, -1.6]) mb.grid((u, v) => { const p = g(u, v); return [p[0], sy, p[2]]; }, 6, 2, M.OAR, () => [0, sy, 0], (u, v) => [u, v]);
    mb.grid((u, v) => { const p = g(1, u); return [p[0], (v * 2 - 1) * 1.6, p[2]]; }, 4, 1, M.OAR, () => [1, 0, 0], (u, v) => [u, v]);
    return mb.f32();
  }

  const OAR_T = 0.63;
  function fisherFrame() {
    const t = 0.585;
    return { x: tx(t), seat: sheer(t) - 6 };
  }
  // 渔翁身上几个关节的位置（船身坐标）
  function fisherJoints() {
    const F = fisherFrame();
    return {
      shoulder: [[F.x + 2, F.seat + 64, -20], [F.x + 2, F.seat + 64, 20]],
      fishHands: [[F.x + 40, F.seat + 42, 8], [F.x + 50, F.seat + 46, 20]],
      rodButt: [F.x + 30, F.seat + 36, 4],
      head: [F.x + 3, F.seat + 86, 0],
    };
  }
  function oarlock(side) {
    return [tx(OAR_T), sheer(OAR_T) + 6, side * (width(OAR_T) - 3)];
  }


  /* ---------------------------------------------------------------- 景物（单位尺寸，实例化时再缩放） */
  function seeded(seed) {
    let a = seed * 9301 + 49297;
    return () => { a = (a * 9301 + 49297) % 233280; return a / 233280; };
  }
  // 双面三角形（细叶片、花瓣两面都看得见）
  function tri2(mb, a, b, c, mat, uvs) {
    const n = norm(cross(sub(b, a), sub(c, a)));
    const V = (p, uv, nn) => ({ p, n: nn, uv, m: mat });
    mb.tri(V(a, uvs[0], n), V(b, uvs[1], n), V(c, uvs[2], n));
    const m2 = mul(n, -1);
    mb.tri(V(a, uvs[0], m2), V(c, uvs[2], m2), V(b, uvs[1], m2));
  }
  // 睡莲花：外圈 8 瓣、内圈 6 瓣，花心一簇黄蕊；半径约 1
  function buildLily() {
    const mb = new MB();
    const ring = (n, L, W, tilt, h0, off) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + off;
        const d = [Math.cos(a), 0, Math.sin(a)], p = [-Math.sin(a), 0, Math.cos(a)];
        const up = Math.tan(tilt);
        const at = (t, w) => [d[0] * L * t + p[0] * w, h0 + L * t * up + Math.abs(w) * 0.25, d[2] * L * t + p[2] * w];
        const P0 = at(0.05, 0), P1 = at(0.45, W), P2 = at(1, 0), P3 = at(0.45, -W), Pm = at(0.5, 0);
        Pm[1] += 0.06;
        tri2(mb, P0, P1, Pm, M.PETAL, [[0, 0], [0.4, 0.45], [0.5, 0.5]]);
        tri2(mb, P1, P2, Pm, M.PETAL, [[0.4, 0.45], [1, 1], [0.5, 0.5]]);
        tri2(mb, P2, P3, Pm, M.PETAL, [[1, 1], [0.4, 0.45], [0.5, 0.5]]);
        tri2(mb, P3, P0, Pm, M.PETAL, [[0.4, 0.45], [0, 0], [0.5, 0.5]]);
      }
    };
    ring(8, 1.0, 0.26, 0.32, 0.02, 0);
    ring(6, 0.72, 0.22, 0.75, 0.06, 0.4);
    mb.tube([0, 0.05, 0], [0, 0.26, 0], 0.2, 0.17, M.PISTIL, 10, true);
    return mb.f32();
  }
  // 低多边形的圆石：二十面体细分一次，表面起伏，压扁，平面着色
  function buildRock(seed) {
    const R = seeded(seed);
    const t = (1 + Math.sqrt(5)) / 2;
    let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(norm);
    let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    const cache = {};
    const mid = (a, b) => {
      const k = a < b ? a + '_' + b : b + '_' + a;
      if (cache[k] == null) { V.push(norm(mul(add(V[a], V[b]), 0.5))); cache[k] = V.length - 1; }
      return cache[k];
    };
    const F2 = [];
    for (const [a, b, c] of F) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); F2.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    F = F2;
    const ph = [R() * 6, R() * 6, R() * 6], fq = [1.5 + R() * 1.5, 2 + R() * 2, 3 + R() * 2];
    const sy = 0.5 + R() * 0.22, sx = 0.9 + R() * 0.35;
    const P = V.map((v) => {
      const n = 1 + 0.13 * Math.sin(v[0] * fq[0] + ph[0]) * Math.cos(v[2] * fq[1] + ph[1]) + 0.07 * Math.sin(v[1] * fq[2] + ph[2]) + (R() - 0.5) * 0.08;
      return [v[0] * n * sx, Math.max(v[1] * n * sy, -0.25), v[2] * n];
    });
    const mb = new MB();
    for (const [a, b, c] of F) {
      const A = P[a], B = P[b], C = P[c];
      let n = norm(cross(sub(B, A), sub(C, A)));
      const ctr = mul(add(add(A, B), C), 1 / 3);
      if (dot(n, ctr) < 0) n = mul(n, -1);
      const shade = R();
      const uv = (p) => [shade, (p[1] + 0.25) / (sy + 0.25)];
      mb.tri({ p: A, n, uv: uv(A), m: M.ROCK }, { p: B, n, uv: uv(B), m: M.ROCK }, { p: C, n, uv: uv(C), m: M.ROCK });
    }
    return mb.f32();
  }
  // 水草：一丛尖叶向四周张开（像视频里的龙舌兰状水草），根部在水下
  function buildPlant(seed) {
    const R = seeded(seed);
    const mb = new MB();
    const n = 7 + Math.floor(R() * 5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + R() * 0.5;
      const tilt = 0.45 + R() * 0.6, L = 0.75 + R() * 0.5, W = 0.09 + R() * 0.05;
      const d = [Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt)];
      const side = [-Math.sin(a), 0, Math.cos(a)];
      const base = [0, 0, 0];
      const midp = add(mul(d, L * 0.45), [0, 0.04, 0]);
      const tip = add(mul(d, L), [0, -0.12 * L * Math.sin(tilt), 0]);
      const l = add(midp, mul(side, W)), r = add(midp, mul(side, -W));
      const ridge = add(midp, [0, W * 0.6, 0]);
      tri2(mb, base, l, ridge, M.PLANT, [[0, 0], [0.3, 0.45], [0.5, 0.45]]);
      tri2(mb, base, ridge, r, M.PLANT, [[0, 0], [0.5, 0.45], [0.7, 0.45]]);
      tri2(mb, l, tip, ridge, M.PLANT, [[0.3, 0.45], [0.5, 1], [0.5, 0.45]]);
      tri2(mb, ridge, tip, r, M.PLANT, [[0.5, 0.45], [0.5, 1], [0.7, 0.45]]);
    }
    return mb.f32();
  }
  // 芦苇茬：几根粗细不一的褐色空心茎，顶端浅色截面，夹几片细长叶
  function buildReeds(seed) {
    const R = seeded(seed);
    const mb = new MB();
    const n = 3 + Math.floor(R() * 4);
    for (let i = 0; i < n; i++) {
      const x = (R() - 0.5) * 0.5, z = (R() - 0.5) * 0.5;
      const h = 0.35 + R() * 0.75, r = 0.06 + R() * 0.04;
      const lean = [(R() - 0.5) * 0.15, 0, (R() - 0.5) * 0.15];
      const top = [x + lean[0] * h, h, z + lean[2] * h];
      mb.tube([x, -0.4, z], top, r, r * 0.92, M.REED, 8);
      mb.tube(top, add(top, [0, 0.01, 0]), r * 0.92, r * 0.92, M.REED_TOP, 8, true);
    }
    for (let i = 0; i < 3 + Math.floor(R() * 3); i++) {
      const a = R() * Math.PI * 2;
      const base = [(R() - 0.5) * 0.4, -0.2, (R() - 0.5) * 0.4];
      const L = 0.8 + R() * 0.7;
      const d = norm([Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35]);
      const side = [-Math.sin(a) * 0.04, 0, Math.cos(a) * 0.04];
      const tip = add(base, add(mul(d, L), [Math.cos(a) * 0.25, 0, Math.sin(a) * 0.25]));
      const m1 = add(base, mul(d, L * 0.5));
      tri2(mb, add(base, side), add(base, mul(side, -1)), add(m1, side), M.PLANT, [[0, 0], [1, 0], [0, 0.5]]);
      tri2(mb, add(base, mul(side, -1)), add(m1, mul(side, -1)), add(m1, side), M.PLANT, [[1, 0], [1, 0.5], [0, 0.5]]);
      tri2(mb, add(m1, side), add(m1, mul(side, -1)), tip, M.PLANT, [[0, 0.5], [1, 0.5], [0.5, 1]]);
    }
    return mb.f32();
  }

  // 动态部件（手臂、渔竿）每帧现生成
  function dyn() { return new MB(); }

  window.BOAT3D = {
    M, BL, BH, buildBoat, buildOar, fisherJoints, oarlock, dyn, sheer, width, tx,
    buildLily, buildRock, buildPlant, buildReeds,
    get lamp() { return buildBoat.lamp; },
  };
})();
