// An independent X11 restore process survives an Electron main-process crash.
'use strict';
const { fork, execFileSync } = require('child_process');

class RestoreGuard {
  constructor() { this.next = 0; this.pending = new Map(); }
  async update(leases) {
    if (!this.child) {
      const child = this.child = fork(__filename, ['--worker'], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc']
      });
      child.on('message', id => {
        const pending = this.pending.get(id);
        if (pending) { this.pending.delete(id); clearTimeout(pending.timer); pending.resolve(); }
      });
      const fail = () => {
        if (this.child === child) this.child = null;
        for (const pending of this.pending.values()) {
          clearTimeout(pending.timer); pending.reject(Error('X11 restore guard stopped'));
        }
        this.pending.clear();
      };
      child.on('error', fail);
      child.on('exit', fail);
      child.unref();
      child.channel.unref();
    }
    const id = ++this.next;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id); reject(Error('X11 restore guard did not acknowledge the monitor state'));
      }, 3000);
      this.pending.set(id, { resolve, reject, timer });
      this.child.send({ id, leases }, error => {
        if (!error) return;
        const pending = this.pending.get(id);
        if (pending) { this.pending.delete(id); clearTimeout(timer); reject(error); }
      });
    });
  }
}

if (require.main === module && process.argv.includes('--worker')) {
  let leases = [];
  process.on('message', message => {
    leases = message.leases;
    process.send(message.id);
  });
  process.on('disconnect', () => {
    // Let any in-flight xrandr operation in the parent finish (its timeout is 5s).
    setTimeout(() => {
      const { outputs } = require('./mirror-fit');
      for (const lease of leases) {
        try {
          const text = execFileSync('xrandr', ['--query'], { encoding: 'utf8', timeout: 5000 });
          const current = outputs(text).find(output => output.name === lease.name);
          if (lease.desktopRestore && current?.width === lease.desktopRestore.width && current?.height === lease.desktopRestore.height) {
            require('./desktop-sync').refreshSync(lease.desktopRestore);
            continue;
          }
          if (!current || !lease.sizes.some(size => size.width === current.width && size.height === current.height)) continue;
          execFileSync('xrandr', lease.restore || ['--output', lease.name, '--mode', lease.mode,
            ...(lease.rate ? ['--rate', lease.rate] : [])], { timeout: 5000 });
          if (lease.desktopRestore) require('./desktop-sync').refreshSync(lease.desktopRestore);
        } catch (_) { /* Display server may already be gone during logout. */ }
      }
      process.exit(0);
    }, 6000);
  });
}
module.exports = { RestoreGuard };
