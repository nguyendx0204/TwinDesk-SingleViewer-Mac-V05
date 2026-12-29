// GPL-3.0. WebRTC for computers, Annex-B H.264 WebCodecs for scrcpy.
'use strict';
window.VirtualPlayer = class {
  constructor(id, token, frame, failed) {
    Object.assign(this, { id, token, frame, failed });
    this.surface = document.createElement('canvas');
    this.video = document.createElement('video');
    this.video.muted = true; this.video.autoplay = true;
    this.ice = []; this.chain = Promise.resolve(); this.closed = false;
  }
  signal(message) { window.virtualTransport.signal(this.id, this.token, message); }
  async rtc(m) {
    if (m.t === 'stream.stop') throw Error('Screen sharing stopped');
    if (m.t === 'rtc.offer') {
      this.ready = false;
      if (this.callback) this.video.cancelVideoFrameCallback(this.callback);
      this.pc?.close(); this.ice = []; this.session = m.session;
      const pc = this.pc = new RTCPeerConnection({ iceServers: [] });
      pc.onicecandidate = e => { if (e.candidate && this.pc === pc && !this.closed) this.signal({ t: 'rtc.ice', session: m.session, candidate: e.candidate.toJSON() }); };
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' && this.pc === pc) this.failed('WebRTC failed'); };
      pc.ontrack = e => {
        if (e.track.kind !== 'video' || this.pc !== pc || this.closed) return;
        this.video.srcObject = new MediaStream([e.track]);
        e.track.onended = () => { if (!this.closed && this.pc === pc) this.failed('Video track ended'); };
        this.video.play().catch(e => { if (!this.closed && this.pc === pc) this.failed(e.message); });
        // A hidden window can miss presentation callbacks for a static screen.
        // loadeddata also signals that a decoded image is available to draw.
        const decoded = () => {
          if (this.closed || this.pc !== pc) return;
          if (this.video.videoWidth && this.video.readyState >= 2) { this.ready = true; this.frame(); }
        };
        this.video.onloadeddata = decoded;
        const tick = () => {
          if (this.closed || this.pc !== pc) return;
          decoded();
          this.callback = this.video.requestVideoFrameCallback(tick);
        };
        this.callback = this.video.requestVideoFrameCallback(tick);
      };
      await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp });
      if (this.closed || this.pc !== pc) return;
      const answer = await pc.createAnswer();
      if (this.closed || this.pc !== pc) return;
      await pc.setLocalDescription(answer);
      if (!this.closed && this.pc === pc) this.signal({ t: 'rtc.answer', session: m.session, sdp: pc.localDescription.sdp });
    } else if (m.t === 'rtc.ice' && m.session === this.session && this.pc) {
      await this.pc.addIceCandidate(m.candidate);
    }
  }
  packet(p) {
    if (this.closed) return;
    if (p.kind === 'error') return this.failed(p.error);
    if (p.kind === 'rtc') {
      this.chain = this.chain.then(() => { if (!this.closed) return this.rtc(p.message); }).catch(e => this.failed(e.message));
    }
    if (p.kind === 'video') {
      try { this.decode(p.packet); } catch (e) { this.failed(e.message); }
    }
  }
  decode(p) {
    const data = new Uint8Array(p.data);
    if (p.config) {
      this.ready = false;
      this.config = data; this.waitKey = true;
      let codec = 'avc1.42e01f';
      for (let i = 0; i + 6 < data.length; i++) if (data[i] === 0 && data[i+1] === 0 && data[i+2] === 1 && (data[i+3] & 31) === 7) {
        codec = 'avc1.' + Array.from(data.slice(i+4, i+7), n => n.toString(16).padStart(2, '0')).join(''); break;
      }
      if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
      const decoder = this.decoder = new VideoDecoder({ output: frame => {
        try {
          if (this.closed || this.decoder !== decoder) return;
          this.surface.width = frame.displayWidth; this.surface.height = frame.displayHeight;
          this.surface.getContext('2d').drawImage(frame, 0, 0);
          this.ready = true; this.frame();
        } finally { frame.close(); }
      }, error: e => { if (!this.closed && this.decoder === decoder) this.failed(e.message); } });
      this.decoder.configure({ codec, optimizeForLatency: true });
      return;
    }
    if (!this.decoder || this.decoder.state !== 'configured') return;
    if (this.decoder.decodeQueueSize > 4) this.waitKey = true;
    if (this.waitKey && !p.key) return;
    let bytes = data;
    if (p.key && this.config) { bytes = new Uint8Array(this.config.length + data.length); bytes.set(this.config); bytes.set(data, this.config.length); }
    this.waitKey = false;
    this.decoder.decode(new EncodedVideoChunk({ type: p.key ? 'key' : 'delta', timestamp: p.pts, data: bytes }));
  }
  source() { return this.video.srcObject ? this.video : this.surface; }
  close() {
    this.closed = true; this.pc?.close();
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    if (this.callback) this.video.cancelVideoFrameCallback(this.callback);
    this.video.onloadeddata = null; this.video.pause(); this.video.srcObject = null;
  }
};
