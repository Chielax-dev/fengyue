/* 一竿风月 · 桌面层适配
   （macOS / Linux 上桌面收不到点击，划船、提竿请用「亲自垂钓」窗口）
   Windows：通过 WorkerW / Progman 把窗口挂到桌面图标之下（见 desktop-win32.js）
   macOS / Linux：主进程直接用 BrowserWindow 的 type: 'desktop'，这里只给空实现 */
'use strict';

if (process.platform === 'win32') {
  module.exports = require('./desktop-win32');
} else {
  module.exports = {
    attach() {},
    detach() {},
    refresh() {},
    isCovered() { return false; },
    handleOf() { return 0; },
    primaryDown() { return false; },
    desktopFocused() { return false; },
  };
}
