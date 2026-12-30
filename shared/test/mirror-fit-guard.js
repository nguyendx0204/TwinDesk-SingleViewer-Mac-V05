'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fork } = require('child_process');

(async () => {
  if (process.platform === 'win32') { console.log('mirror-fit-guard: X11-only test skipped on Windows'); return; }
  const root = fs.mkdtempSync(path.join(fs.existsSync('/tmp/opencode') ? '/tmp/opencode' : os.tmpdir(), 'mirror-fit-guard-'));
  const state = path.join(root, 'state.json');
  const worker = path.join(root, 'mirror-fit-guard.js');
  fs.copyFileSync(require.resolve('../../linux/mirror-fit-guard'), worker);
  fs.writeFileSync(path.join(root, 'mirror-fit.js'), `exports.outputs = require(${JSON.stringify(require.resolve('../../linux/mirror-fit'))}).outputs;`);
  fs.writeFileSync(path.join(root, 'desktop-sync.js'), `exports.refreshSync = size => {
    const fs = require('fs'), file = process.env.TD_GUARD_TEST_STATE;
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    state.desktop = size; fs.writeFileSync(file, JSON.stringify(state));
  };`);
  fs.writeFileSync(path.join(root, 'xrandr'), `#!${process.execPath}
const fs = require('fs');
const file = process.env.TD_GUARD_TEST_STATE;
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
if (process.argv.includes('--query')) {
  console.log('HDMI-1 connected primary ' + state.mode + '+0+0 (normal)');
} else {
  state.mode = process.argv[process.argv.indexOf('--mode') + 1];
  state.restored = true;
  state.args = process.argv.slice(2);
  fs.writeFileSync(file, JSON.stringify(state));
}
`, { mode: 0o700 });
  try {
    for (const [mode, restored] of [['1280x720', true], ['1600x900', false], ['2880x1800', true], ['1920x1080', false]]) {
      fs.writeFileSync(state, JSON.stringify({ mode, restored: false }));
      const child = fork(worker, ['--worker'], {
        env: { ...process.env, PATH: root + path.delimiter + process.env.PATH, TD_GUARD_TEST_STATE: state, ELECTRON_RUN_AS_NODE: '1' },
        stdio: ['ignore', 'ignore', 'inherit', 'ipc']
      });
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { child.kill(); reject(Error('Restore guard timed out')); }, 15000);
        child.on('error', reject);
        child.on('message', id => { assert.equal(id, 1); child.disconnect(); });
        child.on('exit', code => { clearTimeout(timer); code === 0 ? resolve() : reject(Error(`Guard exited ${code}`)); });
        child.send({ id: 1, leases: [{ name: 'HDMI-1', mode: '1920x1080', rate: '60',
          ...(mode === '2880x1800' ? { restore: ['--output', 'HDMI-1', '--mode', '1920x1080', '--transform', 'none', '--panning', '0x0', '--fb', '1920x1080'] } : {}),
          desktopRestore: { width: 1920, height: 1080 },
          sizes: [{ width: 1280, height: 720 }, { width: 2880, height: 1800 }] }] });
      });
      const actual = JSON.parse(fs.readFileSync(state, 'utf8'));
      assert.equal(actual.restored, restored);
      assert.equal(actual.mode, restored ? '1920x1080' : mode);
      if (mode === '2880x1800') assert.ok(actual.args.includes('--fb'), 'crash restores framebuffer AND transform, not only the panel mode');
      assert.deepEqual(actual.desktop, mode === '1600x900' ? undefined : { width: 1920, height: 1080 }, 'guard refreshes LXQt after restore, including an interrupted shell refresh, but preserves manual changes');
    }
    console.log('mirror-fit-guard: parent disconnect restores X11 mode; local manual changes are preserved');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
