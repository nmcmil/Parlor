'use strict';
/* Preload for our own chrome pages only. The Discord view has no preload. */
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('parlor', {
  win: what => ipcRenderer.send('win', what),
  drag: file => ipcRenderer.send('share-drag', file),
  clear: file => ipcRenderer.send('share-clear', file),
  state: () => ipcRenderer.invoke('state'),
  onState: fn => ipcRenderer.on('state', (_e, v) => fn(v)),
});
