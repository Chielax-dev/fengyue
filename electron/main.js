/* 一竿风月 · 桌面应用主进程
   - 每块屏幕一个壁纸窗口，铺在桌面图标之下
   - 鼠标在桌面上划过荡出涟漪；Windows 上点击桌面空白处可以划船、提竿
   - 托盘菜单：时辰、垂钓方式、渔获卡、画质、帧率、开机自启……
   - Ctrl+Alt+F（macOS 为 Cmd+Option+F）打开「亲自垂钓」全屏窗口，Esc 返回 */
'use strict';
const { app, BrowserWindow, Tray, Menu, screen, globalShortcut, ipcMain, nativeImage, shell, powerMonitor, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const desktop = require('./desktop');

const WEB = path.join(__dirname, '..', 'web', 'index.html');
const PRELOAD = path.join(__dirname, 'preload.js');
const HOMEPAGE = 'https://github.com/Chielax-dev/fengyue';
const SHORTCUT = 'CommandOrControl+Alt+F';
const BG = '#0d2a26';

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

/* ---------- 设置（与 web/js/config.js 的键一致） ---------- */
const DEFAULTS = {
  time: 'auto', fishing: 'interactive', sail: true, wander: true, toast: true,
  ripple: 1, fish: 16, leaves: 1, clock: false,
  fps: 30, quality: 'medium',
  autostart: false,
};
let settings = { ...DEFAULTS };
let settingsFile = '';
function loadSettings() {
  settingsFile = path.join(app.getPath('userData'), 'settings.json');
  try {
    settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')) };
  } catch (e) {
    settings = { ...DEFAULTS };
  }
}
function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
  } catch (e) { /* 写不进去就算了 */ }
}
function pageSettings() {
  const { autostart, ...rest } = settings;
  return rest;
}
function setSetting(patch) {
  Object.assign(settings, patch);
  saveSettings();
  for (const w of allWindows()) w.webContents.send('fy:settings', pageSettings());
  buildTray();
}

/* ---------- 窗口 ---------- */
const wallpapers = new Map(); // displayId -> { win, display, paused }
let interactive = null;
let tray = null;
let userPaused = false;

function allWindows() {
  const out = [...wallpapers.values()].map((w) => w.win);
  if (interactive && !interactive.isDestroyed()) out.push(interactive);
  return out.filter((w) => w && !w.isDestroyed());
}

function createWallpaper(display) {
  const b = display.bounds;
  const opts = {
    x: b.x, y: b.y, width: b.width, height: b.height,
    show: false, frame: false, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, focusable: false, hasShadow: false,
    enableLargerThanScreen: true,
    backgroundColor: BG,
    title: '一竿风月',
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  };
  if (process.platform === 'darwin' || process.platform === 'linux') opts.type = 'desktop';
  const win = new BrowserWindow(opts);
  win.setIgnoreMouseEvents(true);
  win.setMenu(null);
  win.loadFile(WEB, { query: { host: 'electron', role: 'wallpaper' } });
  win.once('ready-to-show', () => {
    win.showInactive();
    if (process.platform === 'win32') {
      try {
        desktop.attach(win, display);
      } catch (err) {
        reportAttachError(err);
      }
    } else {
      win.setBounds(b);
      if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
    }
    if (userPaused) win.webContents.send('fy:pause', true);
  });
  wallpapers.set(display.id, { win, display, paused: false });
}

let attachErrorShown = false;
function reportAttachError(err) {
  if (attachErrorShown) return;
  attachErrorShown = true;
  dialog.showMessageBox({
    type: 'warning',
    title: '一竿风月',
    message: '没能把画面铺到桌面上',
    detail: '当前系统的桌面层结构可能和预期不同（' + (err && err.message) + '）。\n\n可以改用 Lively Wallpaper 或 Wallpaper Engine 加载本项目 Releases 里的壁纸包，效果相同。',
  });
}

function rebuildWallpapers() {
  for (const { win } of wallpapers.values()) {
    if (!win.isDestroyed()) {
      if (process.platform === 'win32') desktop.detach(win);
      win.destroy();
    }
  }
  wallpapers.clear();
  for (const d of screen.getAllDisplays()) createWallpaper(d);
}

function openInteractive() {
  if (interactive && !interactive.isDestroyed()) {
    interactive.focus();
    return;
  }
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const b = display.bounds;
  interactive = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height,
    frame: false, show: false, resizable: false,
    alwaysOnTop: true, skipTaskbar: false, fullscreenable: true,
    backgroundColor: BG,
    title: '一竿风月 · 垂钓',
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false },
  });
  interactive.setMenu(null);
  interactive.loadFile(WEB, { query: { host: 'electron', role: 'interactive' } });
  interactive.once('ready-to-show', () => {
    interactive.show();
    interactive.focus();
    if (process.platform === 'darwin') interactive.setSimpleFullScreen(true);
  });
  const entry = wallpapers.get(display.id);
  if (entry) entry.win.webContents.send('fy:pause', true);
  interactive.on('closed', () => {
    interactive = null;
    if (entry && !entry.win.isDestroyed() && !userPaused) entry.win.webContents.send('fy:pause', entry.paused);
  });
}
function closeInteractive() {
  if (interactive && !interactive.isDestroyed()) interactive.close();
}

/* ---------- 鼠标转发（壁纸窗口在图标下面，收不到鼠标事件） ---------- */
let lastCursor = { x: NaN, y: NaN };
const press = { down: false, x: 0, y: 0, t: 0, onDesktop: false };
function entryAt(p) {
  for (const entry of wallpapers.values()) {
    const b = entry.display.bounds;
    if (p.x >= b.x && p.y >= b.y && p.x < b.x + b.width && p.y < b.y + b.height) return entry;
  }
  return null;
}
function pollCursor() {
  const p = screen.getCursorScreenPoint();
  if (p.x !== lastCursor.x || p.y !== lastCursor.y) {
    lastCursor = p;
    for (const { win, display } of wallpapers.values()) {
      if (win.isDestroyed()) continue;
      const b = display.bounds;
      win.webContents.send('fy:cursor', { x: p.x - b.x, y: p.y - b.y });
    }
  }
  // Windows：在桌面空白处单击 = 在水面上点了一下（划船 / 提竿）
  if (process.platform !== 'win32' || interactive) return;
  const down = desktop.primaryDown();
  if (down && !press.down) {
    press.down = true;
    press.x = p.x;
    press.y = p.y;
    press.t = Date.now();
    press.onDesktop = desktop.desktopFocused();
  } else if (!down && press.down) {
    press.down = false;
    const quick = Date.now() - press.t < 600 && Math.hypot(p.x - press.x, p.y - press.y) < 8;
    if (quick && (press.onDesktop || desktop.desktopFocused())) {
      const entry = entryAt(p);
      if (entry && !entry.win.isDestroyed()) {
        const wa = entry.display.workArea;
        const inWork = p.x >= wa.x && p.y >= wa.y && p.x < wa.x + wa.width && p.y < wa.y + wa.height;
        if (inWork) entry.win.webContents.send('fy:click', { x: p.x - entry.display.bounds.x, y: p.y - entry.display.bounds.y });
      }
    }
  }
}

/* ---------- 被全屏 / 最大化窗口挡住时暂停，省电 ---------- */
function pollOcclusion() {
  if (process.platform !== 'win32') return;
  const own = new Set(allWindows().map((w) => desktop.handleOf(w)));
  for (const entry of wallpapers.values()) {
    if (entry.win.isDestroyed()) continue;
    const covered = desktop.isCovered(entry.display, own);
    if (covered !== entry.paused) {
      entry.paused = covered;
      if (!userPaused) entry.win.webContents.send('fy:pause', covered);
    }
  }
}

/* ---------- 开机自启 ---------- */
function setAutostart(on) {
  if (process.platform === 'linux') {
    const dir = path.join(os.homedir(), '.config', 'autostart');
    const file = path.join(dir, 'fengyue.desktop');
    try {
      if (on) {
        fs.mkdirSync(dir, { recursive: true });
        const exec = process.env.APPIMAGE || process.execPath;
        fs.writeFileSync(file, `[Desktop Entry]\nType=Application\nName=一竿风月\nExec="${exec}"\nX-GNOME-Autostart-enabled=true\n`);
      } else if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch (e) { /* 忽略 */ }
  } else if (process.platform === 'win32') {
    // 便携版运行时 process.execPath 指向临时解压目录（退出即删），要登记 exe 本身的位置
    const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
    app.setLoginItemSettings({ openAtLogin: on, path: exe, args: [] });
  } else {
    app.setLoginItemSettings({ openAtLogin: on, openAsHidden: true });
  }
  setSetting({ autostart: on });
}

/* ---------- 托盘 ---------- */
function radio(label, key, options) {
  return {
    label,
    submenu: options.map(([value, text]) => ({
      label: text,
      type: 'radio',
      checked: String(settings[key]) === String(value),
      click: () => setSetting({ [key]: value }),
    })),
  };
}
function check(label, key) {
  return { label, type: 'checkbox', checked: !!settings[key], click: (i) => setSetting({ [key]: i.checked }) };
}
function buildTray() {
  if (!tray) {
    const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png'));
    if (process.platform === 'darwin') icon.setTemplateImage(true);
    tray = new Tray(icon);
    tray.setToolTip('一竿风月');
    tray.on('double-click', openInteractive);
  }
  const menu = Menu.buildFromTemplate([
    { label: '一竿风月', enabled: false },
    { label: '亲自垂钓（全屏）', accelerator: SHORTCUT, click: openInteractive },
    { type: 'separator' },
    radio('时辰', 'time', [['auto', '跟随时钟'], [7, '清晨'], [11, '白昼'], [17.8, '黄昏'], [22.5, '夜晚'], ['cycle', '昼夜流转（演示）']]),
    radio('垂钓', 'fishing', [['interactive', '咬钩时我来提竿'], ['auto', '渔翁自己钓'], ['off', '不钓鱼']]),
    check('点击水面划船', 'sail'),
    check('久不操作时自己换个钓位', 'wander'),
    check('显示渔获卡', 'toast'),
    check('显示时钟', 'clock'),
    radio('鼠标水波', 'ripple', [[0, '关'], [0.6, '轻'], [1, '中'], [1.6, '重']]),
    radio('锦鲤数量', 'fish', [[8, '少'], [16, '中'], [26, '多']]),
    radio('落叶', 'leaves', [[0.4, '少'], [1, '中'], [1.8, '多']]),
    { type: 'separator' },
    radio('画质', 'quality', [['high', '高'], ['medium', '中'], ['low', '省电']]),
    radio('帧率', 'fps', [[20, '20（最省电）'], [30, '30'], [60, '60（最流畅）']]),
    {
      label: userPaused ? '继续' : '暂停',
      click: () => {
        userPaused = !userPaused;
        for (const { win, paused } of wallpapers.values()) win.webContents.send('fy:pause', userPaused || paused);
        buildTray();
      },
    },
    { label: '开机自启', type: 'checkbox', checked: !!settings.autostart, click: (i) => setAutostart(i.checked) },
    ...(process.platform === 'win32' ? [{ label: '重新铺到桌面', click: rebuildWallpapers }] : []),
    { label: '项目主页', click: () => shell.openExternal(HOMEPAGE) },
    { type: 'separator' },
    { label: '退出', click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
}

/* ---------- IPC ---------- */
ipcMain.on('fy:get-settings', (e) => { e.returnValue = pageSettings(); });
ipcMain.on('fy:exit-interactive', () => closeInteractive());

/* ---------- 生命周期 ---------- */
app.on('second-instance', openInteractive);
app.whenReady().then(() => {
  loadSettings();
  // 每次启动重新登记一次：exe 挪了位置、或旧版登记了错误路径，都能自己修好
  if (settings.autostart) setAutostart(true);
  if (process.platform === 'darwin' && app.dock) app.dock.hide();
  rebuildWallpapers();
  buildTray();
  globalShortcut.register(SHORTCUT, () => (interactive ? closeInteractive() : openInteractive()));
  setInterval(pollCursor, 33);
  setInterval(pollOcclusion, 1500);

  let t = null;
  const later = () => {
    clearTimeout(t);
    t = setTimeout(rebuildWallpapers, 800);
  };
  screen.on('display-added', later);
  screen.on('display-removed', later);
  screen.on('display-metrics-changed', later);
  powerMonitor.on('lock-screen', () => allWindows().forEach((w) => w.webContents.send('fy:pause', true)));
  powerMonitor.on('unlock-screen', () => allWindows().forEach((w) => w.webContents.send('fy:pause', userPaused)));
});

app.on('window-all-closed', (e) => e.preventDefault());
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  for (const { win } of wallpapers.values()) {
    if (!win.isDestroyed() && process.platform === 'win32') desktop.detach(win);
  }
  if (process.platform === 'win32') desktop.refresh();
});
