/* 一竿风月 · preload：把宿主能力安全地暴露给页面 */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fengyueHost', {
  initialSettings: ipcRenderer.sendSync('fy:get-settings'),
  onSettings: (cb) => ipcRenderer.on('fy:settings', (_e, s) => cb(s)),
  onPause: (cb) => ipcRenderer.on('fy:pause', (_e, p) => cb(p)),
  onCursor: (cb) => ipcRenderer.on('fy:cursor', (_e, p) => cb(p)),
  onClick: (cb) => ipcRenderer.on('fy:click', (_e, p) => cb(p)),
  exitInteractive: () => ipcRenderer.send('fy:exit-interactive'),
});
