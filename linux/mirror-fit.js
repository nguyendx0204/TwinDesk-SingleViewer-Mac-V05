// Temporary X11 mirror resolution leases. Never invent a physical monitor timing.
'use strict';
const { execFile, execFileSync } = require('child_process');
const { promisify } = require('util');
const execute = promisify(execFile);
const run = async args => (await execute('xrandr', args, { timeout: 5000, maxBuffer: 1024 * 1024 })).stdout;

function size(value) {
  return value && Number.isInteger(value.width) && Number.isInteger(value.height) &&
    value.width >= 320 && value.height >= 320 && value.width <= 7680 && value.height <= 7680
    ? { width: value.width, height: value.height } : null;
}
function outputs(text) {
  const result = []; let output;
  for (const line of text.split('\n')) {
    if (/^\S/.test(line)) {
      const m = /^(\S+) connected (?:primary )?(\d+)x(\d+)\+(-?\d+)\+(-?\d+)/.exec(line);
      output = m ? { name: m[1], width: +m[2], height: +m[3], x: +m[4], y: +m[5], modes: [] } : null;
      if (output) result.push(output);
    } else if (output) {
      const m = /^\s+(\S+)\s+(.+)$/.exec(line);
      if (!m) continue;
      const dimensions = /^(\d+)x(\d+)/.exec(m[1]);
      if (!dimensions) continue;
      const mode = { name: m[1], width: +dimensions[1], height: +dimensions[2] };
      output.modes.push(mode);
      const current = m[2].split(/\s+/).find(rate => rate.includes('*'));
      if (current) { output.mode = mode.name; output.rate = current.replace(/[^\d.]/g, ''); }
    }
  }
  return result;
}
class MirrorFit {
  constructor(command = run, guard = command === run ? new (require('./mirror-fit-guard').RestoreGuard)() : null) {
    this.run = command; this.guard = guard; this.leases = new Map(); this.queue = Promise.resolve();
    this.closed = new WeakSet();
  }
  guardState() {
    return this.guard?.update([...this.leases.values()].filter(lease => lease.changed).map(({ name, mode, rate, width, height, previous }) =>
      ({ name, mode, rate, sizes: [{ width, height }, ...(previous ? [previous] : [])] })));
  }
  serial(fn) { const next = this.queue.then(fn); this.queue = next.catch(() => {}); return next; }
  acquire(owner, rect, requested) {
    return this.serial(async () => {
      const wanted = size(requested);
      if (!wanted) throw Error('Invalid host resolution');
      const all = outputs(await this.run(['--query']));
      if (this.closed.has(owner)) throw Error('Screen sharing has shut down');
      const existing = [...this.leases.values()].find(lease => lease.owner === owner);
      const output = existing ? all.find(d => d.name === existing.name) : all.find(d => d.x === rect.x && d.y === rect.y && d.width === rect.width && d.height === rect.height);
      if (!output?.mode) throw Error('Cannot identify the X11 monitor to mirror');
      const lease = this.leases.get(output.name);
      if (lease && lease.owner !== owner) throw Error('Another viewer already controls this monitor resolution');
      if (lease && lease.width === wanted.width && lease.height === wanted.height) {
        if (output.width !== wanted.width || output.height !== wanted.height) throw Error('The monitor resolution was changed locally; reopen the viewer');
        return;
      }
      const mode = output.modes.find(m => m.width === wanted.width && m.height === wanted.height);
      if (!mode) throw Error(`Lubuntu monitor does not support ${wanted.width} × ${wanted.height}. Select a supported host resolution.`);
      const saved = { ...(lease || { owner, name: output.name, mode: output.mode, rate: output.rate }), ...wanted,
        previous: { width: output.width, height: output.height },
        changed: !!lease?.changed || output.width !== wanted.width || output.height !== wanted.height };
      this.leases.set(output.name, saved);
      let attempted = false;
      try {
        // Arm and acknowledge recovery BEFORE touching the physical monitor.
        await this.guardState();
        if (this.closed.has(owner)) throw Error('Screen sharing has shut down');
        if (saved.changed) { attempted = true; await this.run(['--output', output.name, '--mode', mode.name]); }
        const actual = outputs(await this.run(['--query'])).find(d => d.name === output.name);
        if (actual?.width !== wanted.width || actual?.height !== wanted.height) throw Error('The X11 driver refused the host resolution');
      } catch (error) {
        let restored = !attempted;
        if (attempted) {
          try { await this.run(this.restoreArgs(saved)); restored = true; } catch (_) { /* Keep the lease for a later restore attempt. */ }
        }
        if (restored) { this.leases.delete(output.name); await this.guardState(); }
        throw error;
      }
    });
  }
  restoreArgs(lease) { return ['--output', lease.name, '--mode', lease.mode, ...(lease.rate ? ['--rate', lease.rate] : [])]; }
  release(owner) {
    return this.serial(async () => {
      for (const [name, lease] of this.leases) if (lease.owner === owner) {
        if (lease.changed) {
          const current = outputs(await this.run(['--query'])).find(d => d.name === name);
          // A local manual change wins over our saved state.
          if (current?.width === lease.width && current?.height === lease.height) await this.run(this.restoreArgs(lease));
        }
        this.leases.delete(name);
      }
      await this.guardState();
    });
  }
  releaseSync(owner) {
    this.closed.add(owner);
    // Electron's before-quit does not await promises. Finish restoration before it exits.
    for (const [name, lease] of this.leases) if (lease.owner === owner) {
      if (lease.changed) {
        const text = execFileSync('xrandr', ['--query'], { encoding: 'utf8', timeout: 3000 });
        const current = outputs(text).find(d => d.name === name);
        if (current?.width === lease.width && current?.height === lease.height)
          execFileSync('xrandr', this.restoreArgs(lease), { timeout: 3000 });
      }
      this.leases.delete(name);
    }
  }
}
module.exports = { MirrorFit, outputs, size, mirrorFit: new MirrorFit() };
