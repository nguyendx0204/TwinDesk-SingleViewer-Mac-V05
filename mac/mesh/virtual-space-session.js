// GPL-3.0. Exclusive local capture lease; decoded-frame handoffs own both image and input.
'use strict';
class VirtualSession {
  constructor({ kvm, transport, send, present, dismiss, visible = () => true, now = Date.now }) {
    this.visible = visible;
    Object.assign(this, { kvm, transport, send, present, dismiss });
    this.helper = kvm.helper; this.enabled = false; this.active = null; this.pending = null;
    this.now = now;
    this.keys = new Set(); this.buttons = new Set(); this.order = [];
    this.suppressedKeys = new Set(); this.suppressedButtons = new Set();
    this.lost = () => this.stop('Input helper stopped');
    this.helper.on('exit', this.lost);
  }
  async start(order) {
    const routes = Array.isArray(order) ? { right: order } : order;
    const sides = ['right','left','top','bottom'].filter(side => routes?.[side]?.length);
    const ids = sides.flatMap(side => routes[side]);
    if (!ids.length || ids.length > 127 || sides.some(side => !Array.isArray(routes[side])) ||
        ids.some(id => typeof id !== 'string' || !id || id === 'host-native' || id.length > 64) ||
        new Set(ids).size !== ids.length) throw Error('Invalid device order');
    if (this.enabled) this.stop('Restarting');
    if (!this.helper.running || this.kvm.virtualCapture) throw Error('Input helper unavailable or busy');
    if (this.kvm.mode !== 'home' || this.kvm.locked) throw Error('Return to this Mac and unlock the cursor first');
    this.routes = new Map(sides.map(side => [side, routes[side].slice()]));
    this.setSide(sides[0]);
    this.enabled = true; this.kvm.virtualCapture = this;
    this.lastHeartbeat = this.now();
    const configured = await this.configure();
    if (!configured || !this.enabled) return false;
    this.pulse = setInterval(() => this.tick(), 400);
    this.send({ type: 'armed' });
    this.prewarm(this.neighbor(-1, 1));
    return true;
  }
  heartbeat() { if (this.enabled) this.lastHeartbeat = this.now(); }
  tick() {
    if (!this.enabled) return;
    if (this.active && !this.visible()) { this.stop('Fullscreen lost'); return; }
    if (this.now() - this.lastHeartbeat > 2500) { this.stop('Viewer stopped responding'); return; }
    if (this.active && !this.transport.controllable(this.active.id, this.active.token)) { this.stop('Remote control ended'); return; }
    if (this.pending && this.now() - this.pending.started >= 3500) this.withdraw();
    this.helper.send('keepalive');
  }
  setSide(side) {
    this.side = side;
    this.order = this.routes.get(side);
    this.vertical = side === 'top' || side === 'bottom';
    this.sign = side === 'top' || side === 'left' ? -1 : 1;
  }
  enter(id, direction, offset) {
    const start = direction > 0 ? 0.002 : 0.998;
    this.request(id, this.vertical ? offset : start, this.vertical ? start : offset);
  }
  configure() {
    this.helper.send('flickSides', { sides: [] });
    const ready = this.helper.request('kvmConfig', { side: this.side, sides: [...this.routes.keys()], driveOther: this.enabled, keyboard: true,
      zones: null, portals: [], portalList: '', resistancePx: 4, dwellMs: 50, cooldownMs: 250,
      crossingModifier: '', stayFullscreen: false, dragFiles: false, dragSides: [], gestures: false,
      takeBack: false, deadmanMs: 1500, singleViewerEscape: true, hotkey: 'AltRight',
      emergencyKeys: 'Control+Alt+Command+Escape' }).then(() => true, () => {
        if (this.enabled) this.stop('Check Accessibility and Input Monitoring permissions');
        return false;
      });
    this.helper.send('emergencyActive', { on: this.enabled });
    return ready;
  }
  neighbor(index, step) {
    for (let i = index + step; i >= 0 && i < this.order.length; i += step) {
      if (this.transport.connected?.(this.order[i]) !== false) return this.order[i];
    }
  }
  prewarm(id) {
    if (!id) return;
    const now = this.now();
    if (this.warmId === id && now - this.warmAt < 1000) return;
    this.warmId = id; this.warmAt = now;
    this.send({ type: 'prewarm', id });
  }
  request(id, x, y) {
    if (!this.enabled || this.pending || this.keys.size || this.buttons.size) return;
    this.flushMotion();
    this.warmId = null;
    this.pending = { id, x, y, started: this.now(), request: (this.serial = (this.serial || 0) + 1) };
    this.retreat = 0;
    this.send({ type: 'switch', ...this.pending });
  }
  // Keep late video in the warm slot. Only a fresh crossing can take control.
  withdraw() {
    const p = this.pending;
    if (!p) return;
    this.pending = null; this.lastSwitch = Date.now();
    if (!this.active) {
      this.release();
      this.helper.send('capture', { on: false, side: this.side, offset: this.vertical ? p.x : p.y });
      this.dismiss();
    }
    this.send({ type: 'withdraw', request: p.request, x: this.x, y: this.y });
  }
  // Called by the renderer only after drawing the decoded target frame.
  commit(id, token, request, width, height) {
    const p = this.pending;
    if (!this.enabled || !p || p.id !== id || p.request !== request) return false;
    const s = this.transport.slots.get(id);
    if (!s || s.token !== token) return false;
    if (!this.transport.controllable(id, token)) throw Error('Enable screen control on the remote device');
    width = Math.round(Number(width)); height = Math.round(Number(height));
    if (!(width > 0 && width <= 32768 && height > 0 && height <= 32768)) throw Error('Invalid decoded dimensions');
    try { this.present(this.entryPoint); }
    catch (e) { this.stop('Cannot show fullscreen'); throw e; }
    if (!this.visible()) { this.stop('Fullscreen unavailable'); return false; }
    this.active = { id, token, width, height }; this.pending = null;
    this.x = p.x; this.y = p.y; this.lastSwitch = Date.now();
    this.position(); this.send({ type: 'active', id, x: this.x, y: this.y });
    return true;
  }
  failed(id, request, error) {
    if (!this.pending || this.pending.id !== id || this.pending.request !== request) return;
    this.pending = null; this.lastSwitch = Date.now();
    if (!this.active) this.home(false);
    this.send({ type: 'error', error: String(error) });
  }
  position() {
    if (this.active) this.transport.input(this.active.id, this.active.token, { t: 'in.mm', x: this.x, y: this.y });
  }
  flushMotion() {
    if (!this.motion) return;
    clearTimeout(this.motion); this.motion = null;
    if (!this.active || !this.visible()) return;
    this.position(); this.send({ type: 'cursor', x: this.x, y: this.y });
  }
  event(name, msg) {
    if (!this.enabled) return;
    // Fast circles can trigger the normal KVM shake gesture. Keep the viewer captured.
    if (['emergency', 'captureEnded', 'adminWindow', 'hotkey'].includes(name)) { this.stop(name); return; }
    if (name === 'edge') {
      if (!this.active && !this.pending) {
        this.entryPoint = Number.isFinite(msg.screenX) && Number.isFinite(msg.screenY) ? { x: msg.screenX, y: msg.screenY } : undefined;
        const side = msg.side ?? 'right';
        if (!this.routes.has(side)) { this.helper.send('capture', {on:false}); return; }
        this.setSide(side);
        this.x = this.y = 0.5;
        const offset = Math.max(0, Math.min(1, Number(msg.offset) || 0));
        if (this.vertical) this.x = offset; else this.y = offset;
        const first = this.neighbor(-1, 1);
        if (!first) { if (this.routes.size > 1) this.home(false); else this.stop('No connected devices'); return; }
        this.enter(first, this.sign, offset);
      }
      return;
    }
    if (name !== 'ev' || !msg.ev) return;
    const e = msg.ev;
    if (e.t === 'k.kd' && e.code === 'Escape') { this.stop('Escape'); return; }
    if (this.active && !this.visible()) { this.stop('Fullscreen lost'); return; }
    // Presses during a frozen handoff belong to neither device. Swallow their
    // repeats and releases too, until the physical key/button has been released.
    const key = e.t === 'k.kd' || e.t === 'k.ku';
    const button = e.t === 'k.md' || e.t === 'k.mu';
    const down = e.t === 'k.kd' || e.t === 'k.md';
    const suppressed = key ? this.suppressedKeys : button ? this.suppressedButtons : null;
    const code = key ? e.code : e.b;
    if (suppressed?.has(code)) { if (!down) suppressed.delete(code); return; }
    if (this.pending && e.t === 'k.mm' && Number.isFinite(this.vertical ? e.dy : e.dx)) {
      const direction = (this.vertical ? this.pending.y : this.pending.x) < 0.5 ? 1 : -1;
      this.retreat = Math.max(0, this.retreat - direction * (this.vertical ? e.dy : e.dx));
      if (this.retreat >= 24) this.withdraw();
      return;
    }
    if (!this.active || this.pending) { if (suppressed && down) suppressed.add(code); return; }
    if (e.t === 'k.mm') {
      const dx = Number(e.dx), dy = Number(e.dy);
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
      const nx = this.x + dx / this.active.width;
      const ny = this.y + dy / this.active.height;
      this.y = Math.max(0, Math.min(1, ny));
      this.x = Math.max(0, Math.min(1, nx));
      if (!this.motion) this.motion = setTimeout(() => this.flushMotion(), 8);
      const index = this.order.indexOf(this.active.id);
      if (!this.keys.size && !this.buttons.size && Date.now() - this.lastSwitch > 250) {
        const axis = this.vertical ? ny : nx;
        const progress = this.sign > 0 ? axis : 1 - axis;
        const delta = this.sign * (this.vertical ? dy : dx);
        const offset = this.vertical ? this.x : this.y;
        if (progress < 0 && delta < 0) {
          const prev = this.neighbor(index, -1);
          if (!prev) this.home();
          else this.enter(prev, -this.sign, offset);
        } else if (progress > 0.8) {
          const next = this.neighbor(index, 1);
          if (next && progress > 1 && delta > 0) this.enter(next, this.sign, offset);
          else this.prewarm(next);
        } else if (progress < 0.2) this.prewarm(this.neighbor(index, -1));
      }
      return;
    }
    let m;
    if (e.t === 'k.md' || e.t === 'k.mu') {
      if (!Number.isInteger(e.b) || e.b < 0 || e.b > 4) return;
      if (e.t === 'k.md') this.buttons.add(e.b); else this.buttons.delete(e.b);
      m = { t: e.t === 'k.md' ? 'in.md' : 'in.mu', b: e.b, x: this.x, y: this.y };
    } else if (e.t === 'k.kd' || e.t === 'k.ku') {
      if (typeof e.code !== 'string' || e.code.length > 64) return;
      if (e.t === 'k.kd') this.keys.add(e.code); else this.keys.delete(e.code);
      m = { t: e.t === 'k.kd' ? 'in.kd' : 'in.ku', code: e.code };
    } else if (e.t === 'k.wh') {
      const scale = e.mode === 'pixel' ? 1 : 40;
      m = { t: 'in.wh', dx: (Number(e.dx) || 0) * scale, dy: (Number(e.dy) || 0) * scale };
    }
    if (m) { this.flushMotion(); this.transport.input(this.active.id, this.active.token, m); }
  }
  release() {
    if (this.active) {
      for (const code of this.keys) this.transport.input(this.active.id, this.active.token, { t: 'in.ku', code });
      for (const b of this.buttons) this.transport.input(this.active.id, this.active.token, { t: 'in.mu', b, x: this.x, y: this.y });
    }
    this.keys.clear(); this.buttons.clear();
    this.suppressedKeys.clear(); this.suppressedButtons.clear();
  }
  home(prepare = true) {
    this.warmId = null;
    clearTimeout(this.motion); this.motion = null;
    this.release(); this.active = null; this.pending = null;
    this.helper.send('capture', { on: false, side: this.side, offset: (this.vertical ? this.x : this.y) ?? 0.5 });
    this.dismiss(); this.send({ type: 'home' });
    if (this.enabled && prepare) this.prewarm(this.neighbor(-1, 1));
  }
  stop(reason = 'Stopped') {
    if (!this.enabled) return;
    this.enabled = false; clearInterval(this.pulse);
    if (this.active || this.pending) this.home();
    else this.release();
    this.helper.send('emergencyActive', { on: false });
    this.kvm.virtualCapture = null; this.kvm.config();
    this.transport.dispose(); this.send({ type: 'stopped', reason });
  }
  dispose() { this.stop('Viewer closed'); this.helper.removeListener('exit', this.lost); }
}
module.exports = { VirtualSession };
