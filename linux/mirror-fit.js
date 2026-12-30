// Temporary X11 desktop leases. Unsupported panel modes use framebuffer scaling,
// not invented monitor timings or an empty extended desktop.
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
      output = m ? { name: m[1], width: +m[2], height: +m[3], x: +m[4], y: +m[5], modes: [],
        rotated: /\b(?:left|right|inverted|[xy] axis)\b/.test(line.slice(m[0].length).split('(')[0]) } : null;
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
function framebuffer(text) {
  const m = /current (\d+) x (\d+), maximum (\d+) x (\d+)/.exec(text);
  return m && { width: +m[1], height: +m[2], maxWidth: +m[3], maxHeight: +m[4] };
}
function untransformed(text, name) {
  const lines = text.split('\n');
  const start = lines.findIndex(line => line.startsWith(name + ' connected '));
  if (start < 0) return false;
  const block = [];
  for (let i = start + 1; i < lines.length && /^\s/.test(lines[i]); i++) block.push(lines[i]);
  const at = block.findIndex(line => /^\s+Transform:/.test(line));
  if (at < 0) return false;
  const matrix = block.slice(at, at + 3).join(' ').replace('Transform:', '').trim().split(/\s+/).map(Number);
  const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  if (matrix.length !== 9 || !matrix.every((n, i) => Number.isFinite(n) && Math.abs(n - identity[i]) < 0.00001)) return false;
  return !block.some(line => /^\s+(?:Panning|panning):\s+(?!0x0\b)/.test(line));
}
function restoreArgs(lease) {
  return ['--output', lease.name, '--mode', lease.mode, ...(lease.rate ? ['--rate', lease.rate] : []),
    ...(lease.scaled ? ['--transform', 'none', '--panning', '0x0', '--pos', `${lease.x}x${lease.y}`,
      '--fb', `${lease.framebuffer.width}x${lease.framebuffer.height}`] : [])];
}
class MirrorFit {
  constructor(command = run, guard = command === run ? new (require('./mirror-fit-guard').RestoreGuard)() : null,
    desktop = command === run ? require('./desktop-sync') : { refresh: async () => {}, refreshSync: () => {} }) {
    this.run = command; this.guard = guard; this.leases = new Map(); this.queue = Promise.resolve();
    this.desktop = desktop;
    this.closed = new WeakSet();
  }
  guardState() {
    return this.guard?.update([...this.leases.values()].filter(lease => lease.changed).map(lease =>
      ({ name: lease.name, mode: lease.mode, rate: lease.rate, restore: restoreArgs(lease),
        ...(lease.scaled ? { desktopRestore: { width: lease.framebuffer.width, height: lease.framebuffer.height } } : {}),
        sizes: [{ width: lease.width, height: lease.height }, ...(lease.previous ? [lease.previous] : [])] })));
  }
  serial(fn) { const next = this.queue.then(fn); this.queue = next.catch(() => {}); return next; }
  acquire(owner, rect, requested) {
    return this.serial(async () => {
      const wanted = size(requested);
      if (!wanted) throw Error('Invalid host resolution');
      const query = await this.run(['--query']);
      const all = outputs(query);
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
      const scaled = !mode || lease?.scaled;
      const currentFb = framebuffer(query);
      const fb = lease?.framebuffer || currentFb;
      if (scaled) {
        if (!fb || wanted.width > fb.maxWidth || wanted.height > fb.maxHeight) throw Error('Host resolution exceeds the X11 framebuffer limit');
        if (all.length !== 1 || output.x !== 0 || output.y !== 0 || output.rotated)
          throw Error('Host-sized X11 desktop currently requires one active, unrotated monitor at 0,0');
        if (!lease?.scaled && (!untransformed(await this.run(['--verbose']), output.name) ||
          currentFb?.width !== output.width || currentFb?.height !== output.height))
          throw Error('Reset existing X11 scaling/panning before starting host-sized mirror');
      }
      const saved = { ...(lease || { owner, name: output.name, mode: output.mode, rate: output.rate }), ...wanted,
        scaled: !!scaled, framebuffer: fb, x: output.x, y: output.y,
        previous: { width: output.width, height: output.height },
        changed: !!lease?.changed || output.width !== wanted.width || output.height !== wanted.height };
      this.leases.set(output.name, saved);
      let attempted = false;
      try {
        // Arm and acknowledge recovery BEFORE touching the physical monitor.
        await this.guardState();
        if (this.closed.has(owner)) throw Error('Screen sharing has shut down');
        if (saved.changed) {
          attempted = true;
          if (scaled) {
            // The X server renders the SAME desktop at host pixels. Only the local
            // scanout is resampled onto the panel's existing timing.
            await this.run(['--output', output.name, '--mode', saved.mode,
              ...(saved.rate ? ['--rate', saved.rate] : []), '--pos', '0x0',
              '--scale-from', `${wanted.width}x${wanted.height}`, '--panning', '0x0',
              '--fb', `${wanted.width}x${wanted.height}`]);
          } else await this.run(['--output', output.name, '--mode', mode.name]);
        }
        const actual = outputs(await this.run(['--query'])).find(d => d.name === output.name);
        if (actual?.width !== wanted.width || actual?.height !== wanted.height) throw Error('The X11 driver refused the host resolution');
        if (scaled && saved.changed) await this.desktop.refresh(wanted);
      } catch (error) {
        let restored = !attempted;
        if (attempted) {
          try { await this.restore(saved); restored = true; } catch (_) { /* Keep the lease for a later restore attempt. */ }
        }
        if (restored) { this.leases.delete(output.name); await this.guardState(); }
        throw error;
      }
    });
  }
  restoreArgs(lease) { return restoreArgs(lease); }
  async restore(lease) {
    await this.run(this.restoreArgs(lease));
    if (lease.scaled) {
      lease.desktopPending = true;
      await this.desktop.refresh(lease.framebuffer);
      lease.desktopPending = false;
    }
  }
  release(owner) {
    return this.serial(async () => {
      for (const [name, lease] of this.leases) if (lease.owner === owner) {
        if (lease.changed) {
          const current = outputs(await this.run(['--query'])).find(d => d.name === name);
          // A local manual change wins over our saved state.
          if (current?.width === lease.width && current?.height === lease.height) await this.restore(lease);
          else if (lease.desktopPending && current?.width === lease.framebuffer.width && current?.height === lease.framebuffer.height)
            await this.desktop.refresh(lease.framebuffer);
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
        if (current?.width === lease.width && current?.height === lease.height) {
          execFileSync('xrandr', this.restoreArgs(lease), { timeout: 3000 });
          if (lease.scaled) this.desktop.refreshSync(lease.framebuffer);
        } else if (lease.desktopPending && current?.width === lease.framebuffer.width && current?.height === lease.framebuffer.height)
          this.desktop.refreshSync(lease.framebuffer);
      }
      this.leases.delete(name);
    }
  }
}
module.exports = { MirrorFit, outputs, size, framebuffer, untransformed, restoreArgs, mirrorFit: new MirrorFit() };
