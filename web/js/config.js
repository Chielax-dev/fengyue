/* 一竿风月 · 池塘壁纸 —— 设置项与宿主对接（Lively / Wallpaper Engine / Electron / 浏览器） */
(function () {
  'use strict';
  const DEFAULTS = {
    time: 'auto',      // auto 跟随时钟 | 0-24 固定时刻 | cycle 昼夜流转演示
    quality: 'medium', // high | medium | low
    fps: 60,
    ripple: 1,         // 鼠标水波强度 0.3-2
    fish: 16,          // 锦鲤数量
    leaves: 1,         // 落叶密度 0.3-2
    fishing: 'interactive', // interactive 咬钩时点击提竿 | auto 渔翁自己钓 | off 不钓
    sail: true,        // 点击水面划船
    wander: true,      // 久不操作时渔翁自己换个地方
    toast: true,       // 钓到鱼时的小字
    clock: false,      // 时钟
  };
  const params = new URLSearchParams(location.search);
  const host = params.get('host') || 'browser';
  const role = params.get('role') || 'standalone';
  const S = Object.assign({}, DEFAULTS);
  if (role === 'wallpaper') S.fps = 30;
  const FISHING = ['interactive', 'auto', 'off'];
  const coerce = (k, v) => {
    const d = DEFAULTS[k];
    if (k === 'fishing') {
      if (v === true || v === 'true') return 'interactive';
      if (v === false || v === 'false') return 'off';
      if (typeof v === 'number' || /^\d$/.test(v)) return FISHING[+v] || 'interactive';
      return FISHING.includes(v) ? v : 'interactive';
    }
    if (typeof d === 'boolean') return v === true || v === '1' || v === 'true';
    if (typeof d === 'number') return parseFloat(v);
    if (k === 'time' && v !== 'auto' && v !== 'cycle') return Math.min(24, Math.max(0, parseFloat(v)));
    return v;
  };
  for (const k in DEFAULTS) if (params.has(k)) S[k] = coerce(k, params.get(k));
  const ls = [];
  const C = {
    host, role, settings: S, paused: false, debug: params.get('debug') === 'sim' ? 'sim' : params.get('debug') === '1',
    set(p) {
      for (const k in p) if (k in DEFAULTS) S[k] = coerce(k, p[k]);
      ls.forEach((f) => f(S, p));
    },
    on(f) { ls.push(f); },
    setPaused(p) { C.paused = !!p; ls.forEach((f) => f(S, { paused: C.paused })); },
  };
  window.POND_CONFIG = C;

  const LIVELY = { time: ['auto', 7, 11, 17.8, 22.5, 'cycle'], quality: ['high', 'medium', 'low'], fishing: FISHING };
  window.livelyPropertyListener = (n, v) => C.set({ [n]: LIVELY[n] ? LIVELY[n][v | 0] : v });
  window.livelyWallpaperPlaybackChanged = (d) => { try { C.setPaused(!!JSON.parse(d).IsPaused); } catch (e) { /* ignore */ } };
  window.wallpaperPropertyListener = {
    applyUserProperties(p) {
      const o = {};
      for (const k of ['time', 'quality', 'ripple', 'fish', 'leaves', 'fishing', 'sail', 'wander', 'toast', 'clock']) if (p[k]) o[k] = p[k].value;
      if (Object.keys(o).length) C.set(o);
    },
    applyGeneralProperties(p) { if (p.fps) C.set({ fps: p.fps }); },
    setPaused(p) { C.setPaused(p); },
  };
  if (window.fengyueHost) {
    const h = window.fengyueHost;
    if (h.initialSettings) C.set(h.initialSettings);
    h.onSettings && h.onSettings((s) => C.set(s));
    h.onPause && h.onPause((p) => C.setPaused(p));
  }
})();
