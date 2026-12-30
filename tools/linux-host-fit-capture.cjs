// Explicit opt-in integration test: temporarily resize the current X11 desktop,
// inspect Chromium's real capture dimensions (no image saved), then restore it.
// electron --no-sandbox tools/linux-host-fit-capture.cjs --apply-display-change --width=2560 --height=1600
const { app, BrowserWindow, desktopCapturer, screen } = require('electron');
const assert = require('assert/strict');
const { mirrorFit, size } = require('../linux/mirror-fit');
const argument = name => process.argv.find(arg => arg.startsWith(`--${name}=`))?.split('=')[1];
const wanted = size({ width: Number(argument('width')), height: Number(argument('height')) });
const { execFileSync } = require('child_process');
const verifyLxqt = process.argv.includes('--verify-lxqt');
function shellWindows() {
  return execFileSync('xwininfo', ['-root', '-tree'], { encoding: 'utf8' }).split('\n')
    .filter(line => /\("(?:pcmanfm-qt|lxqt-panel)"/.test(line));
}
function checkDesktop(wanted, before) {
  if (!verifyLxqt) return;
  const current = shellWindows();
  assert.ok(current.some(line => /"pcmanfm-desktop\d+"/.test(line) && line.includes(` ${wanted.width}x${wanted.height}+`)), 'LXQt desktop must adopt the host geometry without restarting');
  for (const line of before) {
    const id = line.trim().split(' ')[0];
    assert.ok(current.some(now => now.trim().startsWith(id + ' ')), `LXQt/file-manager window ${id} must survive`);
  }
}
const owner = {};
let win;
app.on('window-all-closed', () => {}); // Restoration must finish before Electron exits.
if (!process.argv.includes('--apply-display-change') || !wanted) {
  console.error('Requires --apply-display-change --width=<host pixels> --height=<host pixels>: changes the physical desktop temporarily. Do not run during another remote session.');
  app.exit(2);
} else {
  const deadline = setTimeout(() => {
    try { mirrorFit.releaseSync(owner); } catch (error) { console.error(error.message); }
    app.exit(1);
  }, 25000);
  app.whenReady().then(async () => {
    const display = screen.getPrimaryDisplay();
    const rect = d => ({ x: Math.round(d.bounds.x * d.scaleFactor), y: Math.round(d.bounds.y * d.scaleFactor),
      width: Math.round(d.bounds.width * d.scaleFactor), height: Math.round(d.bounds.height * d.scaleFactor) });
    const before = rect(display);
    const beforeShell = verifyLxqt ? shellWindows() : [];
    try {
      await mirrorFit.acquire(owner, before, wanted);
      checkDesktop(wanted, beforeShell);
      const started = Date.now();
      while (true) {
        const current = screen.getAllDisplays().find(d => d.id === display.id);
        if (current && rect(current).width === wanted.width && rect(current).height === wanted.height) break;
        if (Date.now() - started > 5000) throw Error('Electron did not expose the host-sized desktop');
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
      const source = sources.find(s => s.display_id === String(display.id)) || (sources.length === 1 && sources[0]);
      assert.ok(source, 'real desktop capture source');
      win = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
      await win.loadFile(require('path').join(__dirname, 'linux-host-fit-capture.html'));
      const actual = await win.webContents.executeJavaScript(`(async () => {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: {
          chromeMediaSource: 'desktop', chromeMediaSourceId: ${JSON.stringify(source.id)}, maxWidth: ${wanted.width}, maxHeight: ${wanted.height}, maxFrameRate: 10
        } } });
        try { const s = stream.getVideoTracks()[0].getSettings(); return { width: s.width, height: s.height }; }
        finally { stream.getTracks().forEach(track => track.stop()); }
      })()`);
      assert.deepEqual(actual, wanted, 'real capture must not be a 1080p image stretched to host size');
      console.log(JSON.stringify({ before, desktop: wanted, captured: actual }));
    } finally {
      win?.destroy();
      await mirrorFit.release(owner);
    }
    const { outputs, framebuffer, untransformed } = require('../linux/mirror-fit');
    const query = execFileSync('xrandr', ['--query'], { encoding: 'utf8' });
    const current = outputs(query).find(output => output.x === before.x && output.y === before.y);
    assert.equal(current.width, before.width);
    assert.equal(current.height, before.height);
    assert.equal(framebuffer(query).width, before.width);
    assert.equal(framebuffer(query).height, before.height);
    assert.ok(untransformed(execFileSync('xrandr', ['--verbose'], { encoding: 'utf8' }), current.name));
    checkDesktop(before, beforeShell);
    clearTimeout(deadline);
    console.log('linux-host-fit-capture: restored original desktop');
    app.exit(0);
  }).catch(error => { console.error(error); clearTimeout(deadline); app.exit(1); });
}
