// TwinDesk Single Viewer V0.5 · GPL-3.0
'use strict';
const path = require('path');
module.exports = function setupVirtual(ctx, { BrowserWindow, ipcMain } = require('electron')) {
  const { kvm } = ctx;
  const handle = (name, fn) => ipcMain.handle(name, (_event, ...args) => fn(...args));
  let virtualSpaceWindow = null;
  let transport = null;
  let virtualSession = null;
  const sendSession = packet => { if (virtualSpaceWindow && !virtualSpaceWindow.isDestroyed()) virtualSpaceWindow.webContents.send('vs:session', packet); };
  const captureSession = () => virtualSession || (virtualSession = new (require('./virtual-space-session').VirtualSession)({
    kvm, transport: virtualTransport(), send: sendSession,
    visible: () => !!virtualSpaceWindow && !virtualSpaceWindow.isDestroyed() && virtualSpaceWindow.isVisible() && virtualSpaceWindow.isSimpleFullScreen() && !virtualSpaceWindow.isMinimized(),
    present: entryPoint => {
      const w = virtualSpaceWindow;
      if (!w || w.isDestroyed()) return;
      const screen = require('electron').screen;
      // The native helper parks the captured pointer before the first frame arrives.
      // Resolve the monitor from the original edge, in macOS points.
      const point = entryPoint ? { x: Math.round(entryPoint.x), y: Math.round(entryPoint.y) } : screen.getCursorScreenPoint();
      const display = screen.getDisplayNearestPoint(point);
      if (!w.isSimpleFullScreen()) w.setBounds(display.bounds);
      w.setSimpleFullScreen(true); w.setAlwaysOnTop(true, 'screen-saver'); w.show(); w.focus();
    },
    dismiss: () => { if (virtualSpaceWindow && !virtualSpaceWindow.isDestroyed()) { virtualSpaceWindow.setAlwaysOnTop(false); virtualSpaceWindow.setSimpleFullScreen(false); virtualSpaceWindow.hide(); } },
  }));
  const virtualContext = Object.create(ctx);
  virtualContext.hostSize = () => require('../../shared/virtual-space/host-size').hostSize(require('electron').screen);
  const virtualTransport = () => transport || (transport = new (require('./virtual-space-transport').VirtualTransport)(virtualContext, packet => {
    if (virtualSpaceWindow && !virtualSpaceWindow.isDestroyed()) virtualSpaceWindow.webContents.send('vs:packet', packet);
  }));
  const ownsVirtual = e => virtualSpaceWindow && !virtualSpaceWindow.isDestroyed() && e.sender === virtualSpaceWindow.webContents && e.senderFrame === virtualSpaceWindow.webContents.mainFrame;
  const viewerStore = require('../store');
  ipcMain.handle('vs:layout', (e, routes) => {
    if (!ownsVirtual(e)) throw Error('Invalid viewer');
    const file = 'single-viewer-layout.json';
    if (routes === undefined) return viewerStore.read(file, {});
    const clean = {}, seen = new Set();
    for (const side of ['top','bottom','left','right']) {
      if (!Array.isArray(routes?.[side]) || routes[side].length > 127) throw Error('Invalid side');
      clean[side] = routes[side].map(id => {
        if (typeof id !== 'string' || !id || id.length > 64 || id === 'host-native' || seen.has(id) || seen.size >= 127) throw Error('Invalid device');
        seen.add(id); return id;
      });
    }
    if (viewerStore.write(file, clean) === false) throw Error('Layout could not be saved');
    return true;
  });
  ipcMain.handle('vs:open', (e, r) => { if (ownsVirtual(e) && r) return virtualTransport().open(r.id, r.token); throw Error('Invalid viewer'); });
  ipcMain.handle('vs:close', (e, r) => { if (ownsVirtual(e) && r) transport?.close(r.id, r.token); });
  ipcMain.on('vs:signal', (e, r) => { if (ownsVirtual(e) && r) transport?.signal(r.id, r.token, r.message); });
  ipcMain.handle('vs:start', async (e, order) => {
    if (!ownsVirtual(e)) throw Error('Invalid viewer');
    const session = captureSession();
    await session.start(order);
    if (session.enabled && ownsVirtual(e)) virtualSpaceWindow.hide();
    return session.enabled;
  });
  ipcMain.handle('vs:stop', (e, reason) => { if (ownsVirtual(e)) virtualSession?.stop(reason === 'stream' ? 'Video stream ended' : 'Escape'); });
  ipcMain.on('vs:heartbeat', e => { if (ownsVirtual(e)) virtualSession?.heartbeat(); });
  ipcMain.handle('vs:commit', (e, r) => { if (!ownsVirtual(e) || !r) return false; return virtualSession?.commit(r.id, r.token, r.request, r.width, r.height) || false; });
  ipcMain.on('vs:failed', (e, r) => { if (ownsVirtual(e) && r) virtualSession?.failed(r.id, r.request, r.error); });
  handle('openVirtualSpace', () => {
    if (virtualSpaceWindow && !virtualSpaceWindow.isDestroyed()) {
      if (virtualSession?.active || virtualSession?.pending) return true;
      virtualSession?.stop('Editing layout');
      sendSession({ type: 'refresh' });
      virtualSpaceWindow.show();
      virtualSpaceWindow.focus();
      return true;
    }
    virtualSpaceWindow = new BrowserWindow({
      width: 1180, height: 780, minWidth: 760, minHeight: 520,
      title: 'TwinDesk Virtual Space', backgroundColor: '#17191d', show: false,
      webPreferences: {
        preload: path.join(__dirname, 'virtual-space-preload.js'),
        contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false,
      },
    });
    virtualSpaceWindow.loadFile(path.join(__dirname, 'virtual-space.html'));
    virtualSpaceWindow.on('leave-full-screen', () => { if (!virtualSession?.active && virtualSpaceWindow && !virtualSpaceWindow.isDestroyed()) virtualSpaceWindow.hide(); });
    virtualSpaceWindow.once('ready-to-show', () => { if (virtualSpaceWindow && !virtualSpaceWindow.isDestroyed()) virtualSpaceWindow.show(); });
    virtualSpaceWindow.webContents.on('render-process-gone', () => { virtualSession?.stop('Renderer stopped'); transport?.dispose(); });
    virtualSpaceWindow.webContents.on('did-start-loading', () => { virtualSession?.stop('Renderer reloaded'); transport?.dispose(); });
    virtualSpaceWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    virtualSpaceWindow.webContents.on('will-navigate', e => e.preventDefault());
    virtualSpaceWindow.on('closed', () => { virtualSession?.dispose(); virtualSession = null; transport?.dispose(); virtualSpaceWindow = null; });
    return true;
  });
  handle('virtualSpaceDevices', () => {
    const peers = ctx.hub && typeof ctx.hub.peers === 'function' ? ctx.hub.peers({ indirect: true }) : [];
    return peers.map((p) => ({
      id: String(p.id || '').slice(0, 64),
      name: String(p.name || p.id || 'Device').slice(0, 80),
      os: String(p.os || 'other').slice(0, 32),
      state: String(p.state || 'offline').slice(0, 24),
      connected: p.connected === true || p.state === 'connected',
    })).filter((p) => p.id);
  });

};
