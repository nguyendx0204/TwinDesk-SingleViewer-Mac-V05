// GPL-3.0. Window-owned stream leases. No selection, KVM or virtual monitor changes.
'use strict';
const P = require('../../shared/protocol');
class VirtualTransport {
  constructor(ctx, send) {
    this.ctx = ctx; this.send = send; this.slots = new Map();
    if (ctx.pcView) ctx.pcView.virtualOwns = () => this.slots.has(ctx.pcView.viewerPeer());
    for (const type of [P.T.STREAM_INFO, P.T.RTC2_OFFER, P.T.RTC2_ICE, P.T.RTC2_STOP, P.T.SCREEN_STATE, P.T.STREAM_INPUT]) {
      ctx.hub.bus.on(type, (m, id) => {
        const s = this.slots.get(id);
        if (!s || s.kind !== 'rtc' || m.ch || m.win || m.kind === 'window') return;
        if (type === P.T.RTC2_STOP && s.fit && !s.fitReady) { s.fitPackets.length = 0; return; }
        if (m.mirrorFitError) { this.error(s, String(m.mirrorFitError)); return; }
        if (s.fit && m.mirrorFit?.width === s.fit.width && m.mirrorFit?.height === s.fit.height) {
          s.fitReady = true; clearTimeout(s.fitTimer);
          for (const packet of s.fitPackets.splice(0)) this.packet(s, packet);
        }
        if (this.conflict(id)) { this.error(s, 'Receive Screen already owns this device'); return; }
        if (type === P.T.RTC2_OFFER) s.session = m.session;
        if (type === P.T.SCREEN_STATE) s.inputAllowed = m.input === true;
        if (type === P.T.STREAM_INPUT) s.streamInput = m.on !== false;
        if (type === P.T.SCREEN_STATE && m.remote && !m.on && !s.started) {
          s.started = true; this.ctx.hub.bus.send(id, { t: P.T.SCREEN_CTL, share: true, mode: 'mirror' });
        }
        const packet = { kind: 'rtc', message: { ...m, t: P.ROLE_SWAP[m.t] || m.t } };
        if (s.fit && !s.fitReady && [P.T.RTC2_OFFER, P.T.RTC2_ICE].includes(type)) {
          if (s.fitPackets.length >= 128) return this.error(s, 'Too much signalling before resolution confirmation');
          s.fitPackets.push(packet);
        }
        else this.packet(s, packet);
      });
    }
    ctx.hub.bus.onPeer('closed', id => { const s = this.slots.get(id); if (s) this.error(s, 'Device disconnected'); });
  }
  connected(id) { return !!this.ctx.hub.sessions.get(id)?.connected; }
  conflict(id) {
    // The primary viewer can follow a newly sharing peer: reserve stream 0 only when
    // every original viewer is idle. Never allow two answers to the same offer.
    return !!this.ctx.pcView?.isOpen;
  }
  packet(s, data) { if (this.slots.get(s.id) === s) this.send({ id: s.id, token: s.token, ...data }); }
  error(s, error) { this.packet(s, { kind: 'error', error }); this.close(s.id, s.token); }
  async open(id, token) {
    if (typeof id !== 'string' || !Number.isSafeInteger(token) || token < 1) throw Error('Invalid stream request');
    const session = this.ctx.hub.sessions.get(id);
    if (!session?.connected) throw Error('Device is not directly connected');
    if (this.conflict(id)) throw Error('Close Receive Screen for this device first');
    if (this.slots.has(id)) this.close(id, this.slots.get(id).token);
    if (this.slots.size >= 2) throw Error('Stream budget reached');
    const s = { id, token, kind: session.peerOs === P.OS.ANDROID ? 'scrcpy' : 'rtc' };
    if (P.isPhoneOs(session.peerOs) && s.kind !== 'scrcpy') throw Error('This viewer supports Android and computers');
    this.slots.set(id, s);
    // Share screen may already be on: the original sender deduplicates unchanged
    // screen.state, so opening a viewer need not produce a fresh permission message.
    // Reuse only the current connection's state; ScreenViewers clears it on close.
    if (s.kind === 'rtc') for (const m of [this.ctx.pcView?.viewerStates?.get(id)].filter(Boolean)) {
      if (m.t === P.T.SCREEN_STATE && !m.ch) s.inputAllowed = m.input === true;
    }
    try {
      if (s.kind === 'rtc') {
        const size = this.ctx.hostSize?.() || { width: 1920, height: 1080 };
        if (session.peerOs === P.OS.LINUX && this.ctx.hostSize) {
          s.fit = size; s.fitPackets = [];
          s.fitTimer = setTimeout(() => this.error(s, 'Lubuntu did not confirm host resolution. Update TwinDesk on Lubuntu and use X11.'), 8000);
        }
        this.ctx.hub.bus.send(id, { t: P.T.SCREEN_POLICY, accept: true, ...size, ...(session.peerOs === P.OS.LINUX && this.ctx.hostSize ? { mirrorFit: size } : {}) });
        // The existing sender enforces its owner's remote sharing permission. Mirror only.
        this.ctx.hub.bus.send(id, { t: P.T.SCREEN_CTL, share: true, mode: 'mirror' });
      } else {
        const bridge = this.ctx.phone?.unit(id)?.bridge;
        if (!bridge?.serial || bridge.state !== 'ready' || !bridge.adb.available) throw Error('Set up Android USB or wireless debugging first');
        const { Session } = require('../scrcpy');
        const stream = s.stream = new Session(bridge.adb, bridge.serial, bridge.sessionOpts('screen', { audio: false, control: true, maxSize: 1920, maxFps: 30 }));
        stream.on('video', p => this.packet(s, { kind: 'video', packet: { ...p, pts: Number(p.pts), data: new Uint8Array(p.data) } }));
        stream.on('closed', reason => this.error(s, String(reason || 'Android stream closed')));
        s.starting = true;
        try { await stream.start(); } finally { s.starting = false; if (this.slots.get(id) !== s) stream.stop(); }
        if (this.slots.get(id) !== s) stream.stop();
      }
      return true;
    } catch (e) { this.close(id, token); throw e; }
  }
  signal(id, token, m) {
    const s = this.slots.get(id);
    if (!s || s.token !== token || s.kind !== 'rtc' || !m || m.session !== s.session) return;
    if (m.t === P.T.RTC_ANSWER && typeof m.sdp === 'string' && m.sdp.length < 1024 * 1024)
      this.ctx.hub.bus.send(id, { t: P.ROLE_SWAP[m.t], session: s.session, sdp: m.sdp });
    if (m.t === P.T.RTC_ICE && m.candidate && typeof m.candidate.candidate === 'string' && m.candidate.candidate.length < 8192)
      this.ctx.hub.bus.send(id, { t: P.ROLE_SWAP[m.t], session: s.session, candidate: m.candidate });
  }
  controllable(id, token) {
    const s = this.slots.get(id);
    return !!s && s.token === token && (!s.fit || s.fitReady === true) && (s.kind === 'scrcpy' ? !!s.stream?.control && !s.stream.closed && !s.stream.control.destroyed : s.inputAllowed === true && s.streamInput !== false);
  }
  input(id, token, m) {
    const s = this.slots.get(id);
    if (!this.controllable(id, token)) return false;
    if (s.kind === 'rtc') return this.ctx.hub.bus.send(id, m);
    const stream = s.stream, w = stream.width, h = stream.height;
    const x = Math.round((m.x ?? s.x ?? 0.5) * (w - 1)), y = Math.round((m.y ?? s.y ?? 0.5) * (h - 1));
    if (m.x != null) { s.x = m.x; s.y = m.y; }
    if (m.t === 'in.kd' || m.t === 'in.ku') {
      s.keys ||= new (require('../android-keys').KeyState)();
      const key = s.keys.event(m.code, m.t === 'in.kd');
      if (key) stream.key(m.t === 'in.kd' ? 0 : 1, key.keycode, key.meta);
    } else if (m.t === 'in.wh') stream.scroll(x, y, w, h, m.dx / 40, -m.dy / 40, s.buttons || 0);
    else if (w > 0 && h > 0) {
      const bit = [1, 4, 2, 8, 16][m.b] || 0;
      if (m.t === 'in.md') s.buttons = (s.buttons || 0) | bit;
      if (m.t === 'in.mu') s.buttons = (s.buttons || 0) & ~bit;
      stream.mouse(m.t === 'in.md' ? 0 : m.t === 'in.mu' ? 1 : s.buttons ? 2 : 7, x, y, w, h, m.t === 'in.mm' ? 0 : bit, s.buttons || 0);
    }
    return true;
  }
  close(id, token) {
    const s = this.slots.get(id);
    if (!s || s.token !== token) return;
    this.slots.delete(id);
    clearTimeout(s.fitTimer);
    if (s.stream && !s.starting) s.stream.stop();
    if (s.kind === 'rtc' && !this.conflict(id)) this.ctx.hub.bus.send(id, { t: P.T.SCREEN_POLICY, accept: false });
    // Leave the owner's share mode unchanged; only release our viewer policy.
  }
  dispose() { for (const s of this.slots.values()) this.close(s.id, s.token); }
}
module.exports = { VirtualTransport };
