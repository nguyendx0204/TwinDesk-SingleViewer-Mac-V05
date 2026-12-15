// GPL-3.0. A handoff commits only after a decoded frame, never after signalling.
'use strict';
(function (root) {
  class Coordinator {
    constructor({ open, close, commit, status = () => {}, timeout = 12000, reverseMs = 0 }) {
      Object.assign(this, { open, close, commit, status, timeout, reverseMs });
      this.active = null; this.pending = null; this.warm = null; this.seq = 0;
    }
    request(id, prewarm = false) {
      if (!id) return;
      // Main may confirm its new input target before the IPC reply reaches us.
      // Queue a rapid reverse crossing until this transaction has settled.
      if (this.pending?.committing) { if (!prewarm) this.queued = id; return; }
      if (this.active?.id === id) { if (!prewarm) { this.cancel('pending'); this.cancel('warm'); } return; }
      if (this.pending?.id === id) return;
      if (prewarm && this.pending) return;
      if (this.warm?.id === id) {
        const slot = this.warm; this.warm = null;
        if (prewarm) { this.warm = slot; return; }
        clearTimeout(slot.expiry); this.cancel('pending'); this.pending = slot;
        if (slot.ready) this.frame(slot.id, slot.token);
        return;
      }
      this.cancel('pending'); this.cancel('warm');
      const slot = { id, token: ++this.seq, ready: false };
      this[prewarm ? 'warm' : 'pending'] = slot;
      slot.timer = setTimeout(() => this.fail(id, slot.token, 'First frame timed out'), this.timeout);
      this.status('connecting', id);
      Promise.resolve().then(() => {
        if (this.pending !== slot && this.warm !== slot) return;
        return this.open(id, slot.token, prewarm);
      }).catch(e => this.fail(id, slot.token, e.message));
    }
    withdraw() {
      this.queued = null;
      const slot = this.pending;
      if (!slot) return;
      if (slot.committing) { this.cancel('pending'); return; }
      this.cancel('warm');
      this.pending = null; this.warm = slot;
    }
    invalidate(id, token) {
      const slot = [this.pending, this.warm, this.active].find(x => x?.id === id && x.token === token);
      if (!slot || !slot.ready) return;
      // A replacement stream cannot inherit a decoded-frame promise from the old one.
      if (slot === this.active || slot.committing) { this.fail(id, token, 'Video stream restarted'); return; }
      slot.ready = false;
      clearTimeout(slot.timer);
      slot.timer = setTimeout(() => this.fail(id, token, 'First frame timed out'), this.timeout);
    }
    frame(id, token) {
      const slot = [this.pending, this.warm].find(x => x?.id === id && x.token === token);
      if (!slot) return;
      clearTimeout(slot.timer); slot.ready = true;
      if (slot === this.warm) return;
      if (slot.committing) return;
      slot.committing = true;
      const old = this.active;
      let result;
      try { result = this.commit(id, token); } catch (e) { this.fail(id, token, e.message); return; }
      const finish = ok => {
        if (this.pending !== slot) return;
        if (ok === false) return this.fail(id, token, 'Handoff rejected');
        this.active = slot; this.pending = null; this.status('live', id);
        // A different neighbor immediately evicts the reverse decoder.
        if (old?.ready && this.reverseMs > 0 && this.active === slot && !this.warm && !this.pending) {
          old.committing = false;
          this.warm = old;
          old.expiry = setTimeout(() => { if (this.warm === old) this.cancel('warm'); }, this.reverseMs);
        } else if (old?.ready) this.close(old.id, old.token);
        this.drain();
      };
      if (result && typeof result.then === 'function') result.then(finish, e => this.fail(id, token, e.message));
      else finish(result);
    }
    fail(id, token, error) {
      for (const key of ['pending', 'warm', 'active']) if (this[key]?.id === id && this[key].token === token) {
        this.cancel(key); this.status('error', id, error, key); this.drain(); return;
      }
    }
    cancel(key) {
      const slot = this[key]; this[key] = null;
      if (slot) { slot.ready = false; clearTimeout(slot.expiry); clearTimeout(slot.timer); this.close(slot.id, slot.token); }
    }
    drain() { const id = this.queued; this.queued = null; if (id) this.request(id); }
    dispose() { this.queued = null; for (const key of ['pending', 'warm', 'active']) this.cancel(key); }
  }
  if (typeof module !== 'undefined') module.exports = { Coordinator };
  if (root) root.VirtualStreamCoordinator = Coordinator;
})(typeof window !== 'undefined' ? window : null);
