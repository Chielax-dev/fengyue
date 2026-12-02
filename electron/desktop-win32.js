/* 一竿风月 · Windows 桌面层
   经典做法：给 Progman 发 0x052C 消息，让资源管理器在桌面图标层（SHELLDLL_DefView）
   和壁纸之间生成一个 WorkerW 窗口，再把我们的窗口设为它的子窗口。
   Windows 11 24H2 起 WorkerW 变成了 Progman 的子窗口，此时改为挂在 Progman 下、
   并排在 SHELLDLL_DefView 之后（即图标之下），窗口需要带 WS_EX_LAYERED。 */
'use strict';
const { screen } = require('electron');
const koffi = require('koffi');

const user32 = koffi.load('user32.dll');

const FindWindowW = user32.func('intptr __stdcall FindWindowW(const char16_t *cls, const char16_t *name)');
const FindWindowExW = user32.func('intptr __stdcall FindWindowExW(intptr parent, intptr after, const char16_t *cls, const char16_t *name)');
const SendMessageTimeoutW = user32.func('intptr __stdcall SendMessageTimeoutW(intptr hwnd, uint32_t msg, uintptr_t wParam, intptr_t lParam, uint32_t flags, uint32_t timeout, void *result)');
const EnumWindowsProc = koffi.proto('bool __stdcall EnumWindowsProc(intptr hwnd, intptr lParam)');
const EnumWindows = user32.func('bool __stdcall EnumWindows(EnumWindowsProc *cb, intptr lParam)');
const SetParent = user32.func('intptr __stdcall SetParent(intptr child, intptr parent)');
const SetWindowPos = user32.func('bool __stdcall SetWindowPos(intptr hwnd, intptr after, int x, int y, int cx, int cy, uint32_t flags)');
const SetLayeredWindowAttributes = user32.func('bool __stdcall SetLayeredWindowAttributes(intptr hwnd, uint32_t key, uint8_t alpha, uint32_t flags)');
const GetSystemMetrics = user32.func('int __stdcall GetSystemMetrics(int index)');
const GetForegroundWindow = user32.func('intptr __stdcall GetForegroundWindow()');
const GetClassNameW = user32.func('int __stdcall GetClassNameW(intptr hwnd, void *buf, int max)');
const RECT = koffi.struct('FY_RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' });
const GetWindowRect = user32.func('bool __stdcall GetWindowRect(intptr hwnd, _Out_ FY_RECT *rect)');
const SystemParametersInfoW = user32.func('bool __stdcall SystemParametersInfoW(uint32_t action, uint32_t param, void *pv, uint32_t winIni)');
const GetAsyncKeyState = user32.func('short __stdcall GetAsyncKeyState(int vKey)');
const GetSystemMetricsSwap = 23; // SM_SWAPBUTTON

let GetLong, SetLong;
try {
  GetLong = user32.func('intptr __stdcall GetWindowLongPtrW(intptr hwnd, int index)');
  SetLong = user32.func('intptr __stdcall SetWindowLongPtrW(intptr hwnd, int index, intptr value)');
} catch (e) {
  GetLong = user32.func('long __stdcall GetWindowLongW(intptr hwnd, int index)');
  SetLong = user32.func('long __stdcall SetWindowLongW(intptr hwnd, int index, long value)');
}

const GWL_EXSTYLE = -20;
const WS_EX_LAYERED = 0x00080000;
const WS_EX_TOOLWINDOW = 0x00000080;
const WS_EX_NOACTIVATE = 0x08000000;
const LWA_ALPHA = 0x2;
const SWP_NOSIZE = 0x1, SWP_NOMOVE = 0x2, SWP_NOZORDER = 0x4, SWP_NOACTIVATE = 0x10, SWP_SHOWWINDOW = 0x40;
const SMTO_NORMAL = 0x0;

function handleOf(win) {
  const buf = win.getNativeWindowHandle();
  return buf.length >= 8 ? Number(buf.readBigUInt64LE(0)) : buf.readUInt32LE(0);
}

function className(hwnd) {
  const buf = Buffer.alloc(512);
  const n = GetClassNameW(hwnd, buf, 256);
  return n > 0 ? buf.toString('utf16le', 0, n * 2) : '';
}

function findDesktop() {
  const progman = FindWindowW('Progman', null);
  if (!progman) throw new Error('找不到 Progman 窗口');
  // 让资源管理器生成 WorkerW
  SendMessageTimeoutW(progman, 0x052c, 0xd, 0x1, SMTO_NORMAL, 1000, null);
  SendMessageTimeoutW(progman, 0x052c, 0, 0, SMTO_NORMAL, 1000, null);

  let workerw = 0;
  EnumWindows((top) => {
    const view = FindWindowExW(top, 0, 'SHELLDLL_DefView', null);
    if (view) workerw = FindWindowExW(0, top, 'WorkerW', null);
    return true;
  }, 0);
  if (workerw) return { mode: 'workerw', progman, workerw };

  // Windows 11 24H2+
  const child = FindWindowExW(progman, 0, 'WorkerW', null);
  const view = FindWindowExW(progman, 0, 'SHELLDLL_DefView', null);
  if (child || view) return { mode: 'progman', progman, workerw: child, view };
  throw new Error('找不到 WorkerW 窗口');
}

/* 显示器在“父窗口客户区坐标”下的物理像素矩形 */
function physicalRect(display, area) {
  const r = screen.dipToScreenRect(null, area || display.bounds);
  const vx = GetSystemMetrics(76); // SM_XVIRTUALSCREEN
  const vy = GetSystemMetrics(77); // SM_YVIRTUALSCREEN
  return { x: r.x - vx, y: r.y - vy, width: r.width, height: r.height, sx: r.x, sy: r.y };
}

function attach(win, display) {
  const hwnd = handleOf(win);
  const d = findDesktop();
  const r = physicalRect(display);
  const ex = Number(GetLong(hwnd, GWL_EXSTYLE));
  if (d.mode === 'progman') {
    SetLong(hwnd, GWL_EXSTYLE, ex | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE);
    SetLayeredWindowAttributes(hwnd, 0, 255, LWA_ALPHA);
    SetParent(hwnd, d.progman);
    // 排在图标层之后 = 位于图标之下
    SetWindowPos(hwnd, d.view || 1, r.x, r.y, r.width, r.height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
    if (d.workerw) SetWindowPos(d.workerw, hwnd, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
  } else {
    SetLong(hwnd, GWL_EXSTYLE, ex | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE);
    SetParent(hwnd, d.workerw);
    SetWindowPos(hwnd, 0, r.x, r.y, r.width, r.height, SWP_NOZORDER | SWP_NOACTIVATE | SWP_SHOWWINDOW);
  }
}

function detach(win) {
  try {
    SetParent(handleOf(win), 0);
  } catch (e) { /* ignore */ }
}

/* 退出后让系统重绘原来的壁纸，避免桌面停留在最后一帧 */
function refresh() {
  try {
    const buf = Buffer.alloc(1040);
    if (SystemParametersInfoW(0x0073, 520, buf, 0)) {
      const p = buf.toString('utf16le').replace(/\0[\s\S]*$/, '');
      SystemParametersInfoW(0x0014, 0, Buffer.from(p + '\0', 'utf16le'), 0);
    }
  } catch (e) { /* ignore */ }
}

const DESKTOP_CLASSES = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', '']);
function isCovered(display, ownHandles) {
  try {
    const fg = GetForegroundWindow();
    if (!fg || ownHandles.has(fg)) return false;
    if (DESKTOP_CLASSES.has(className(fg))) return false;
    const w = {};
    if (!GetWindowRect(fg, w)) return false;
    const r = physicalRect(display, display.workArea);
    return w.left <= r.sx + 2 && w.top <= r.sy + 2 && w.right >= r.sx + r.width - 2 && w.bottom >= r.sy + r.height - 2;
  } catch (e) {
    return false;
  }
}

/* 鼠标主键现在是否按着（考虑左右键互换） */
function primaryDown() {
  try {
    const vk = GetSystemMetrics(GetSystemMetricsSwap) ? 0x02 : 0x01;
    return (GetAsyncKeyState(vk) & 0x8000) !== 0;
  } catch (e) {
    return false;
  }
}

/* 前台窗口是不是桌面（点在桌面空白处时，前台会变成 Progman / WorkerW） */
function desktopFocused() {
  try {
    const fg = GetForegroundWindow();
    const c = className(fg);
    return c === 'Progman' || c === 'WorkerW';
  } catch (e) {
    return false;
  }
}

module.exports = { attach, detach, refresh, isCovered, handleOf, primaryDown, desktopFocused };
