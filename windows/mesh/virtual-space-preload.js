'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('virtualTransport', {
  layout: routes => ipcRenderer.invoke('vs:layout', routes),
  devices: () => ipcRenderer.invoke('virtualSpaceDevices'),
  start: order => ipcRenderer.invoke('vs:start', order),
  stop: reason => ipcRenderer.invoke('vs:stop', reason),
  heartbeat: () => ipcRenderer.send('vs:heartbeat'),
  commit: r => ipcRenderer.invoke('vs:commit', r),
  failed: r => ipcRenderer.send('vs:failed', r),
  onSession: fn => { const listener = (_e, packet) => fn(packet); ipcRenderer.on('vs:session', listener); return () => ipcRenderer.removeListener('vs:session', listener); },
  open: (id, token) => ipcRenderer.invoke('vs:open', { id, token }),
  close: (id, token) => ipcRenderer.invoke('vs:close', { id, token }),
  signal: (id, token, message) => ipcRenderer.send('vs:signal', { id, token, message }),
  onPacket: (fn) => {
    const listener = (_e, packet) => fn(packet);
    ipcRenderer.on('vs:packet', listener);
    return () => ipcRenderer.removeListener('vs:packet', listener);
  },
});
