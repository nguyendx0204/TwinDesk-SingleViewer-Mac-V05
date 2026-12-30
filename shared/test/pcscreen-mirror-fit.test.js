'use strict';
const assert = require('assert/strict');
const Module = require('module');
const { EventEmitter } = require('events');
process.env.XDG_SESSION_TYPE = 'x11';
const display = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 };
const load = Module._load;
Module._load = function (id, ...args) {
  if (id === 'electron') return {
    desktopCapturer: { getSources: async () => [{ id: 'screen:1', display_id: '1', name: 'Physical monitor' }] },
    powerMonitor: { on() {} },
    screen: { on() {}, getAllDisplays: () => [display], getPrimaryDisplay: () => display }
  };
  return load.call(this, id, ...args);
};
const PcScreen = require('../../linux/pcscreen');
Module._load = load;
const { mirrorFit } = require('../../linux/mirror-fit');
let held = false, releaseCount = 0;
mirrorFit.acquire = async (owner, rect, wanted) => { held = true; Object.assign(display.bounds, wanted); };
mirrorFit.release = async () => { held = false; releaseCount++; Object.assign(display.bounds, { width: 1920, height: 1080 }); };
mirrorFit.releaseSync = () => { held = false; releaseCount++; };

(async () => {
  const messages = [];
  const link = new EventEmitter();
  link.status = { state: 'connected' }; link.current = { transport: 'ip' };
  link.send = message => { messages.push(message); return true; };
  const sender = new EventEmitter();
  sender.started = [];
  sender.start = options => { sender.started.push(options); return sender.started.length; };
  sender.stop = () => {};
  const settings = { pcScreen: { remote: true, input: true, fps: 30, mbps: 20, sound: false } };
  const pc = new PcScreen({ link, sender, settings, inputAllowed: () => true,
    helper: { send() {} }, vdd: { state: {} }, onChange() {} });
  pc.mode = 'mirror';
  pc.mac = { accept: true, mirrorFit: { width: 1280, height: 720 } };
  await pc.apply();
  assert.equal(held, true);
  assert.equal(sender.started.at(-1).width, 1280);
  assert.equal(sender.started.at(-1).height, 720);
  assert.equal(sender.started.at(-1).exactSize, true);
  assert.equal(sender.started.at(-1).detailSource, null);
  assert.ok(messages.some(message => message.mirrorFit?.width === 1280));
  pc.mac.accept = false;
  await pc.apply();
  assert.equal(held, false);
  assert.equal(display.bounds.width, 1920);
  assert.equal(releaseCount, 1);

  pc.mac = { accept: true, mirrorFit: { width: 1280, height: 720 } };
  await pc.apply();
  link.status.state = 'closed';
  await pc.apply();
  assert.equal(held, false, 'disconnect restores monitor mode');

  link.status.state = 'connected';
  pc.mac = { accept: true, mirrorFit: { width: 2560, height: 1600 } };
  await pc.apply();
  sender.emit('state', pc.sending.session, { status: 'failed', error: 'Capturing: wrong desktop dimensions' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(held, false, 'capture failure immediately restores desktop and shell');
  assert.equal(pc.mac.accept, false, 'do not reacquire during restore display events');
  assert.equal(pc.retryTimer || null, null);
  assert.match(messages.at(-1).mirrorFitError, /wrong desktop dimensions/);

  link.status.state = 'connected';
  pc.mac = { accept: true, mirrorFitInvalid: true };
  const starts = sender.started.length;
  await pc.apply();
  assert.equal(sender.started.length, starts);
  assert.equal(messages.at(-1).mirrorFitError, 'Invalid host resolution');

  pc.mac = { accept: true, mirrorFit: { width: 1280, height: 720 } };
  settings.pcScreen.remote = false;
  await pc.apply();
  assert.match(messages.at(-1).mirrorFitError, /Allow remote/);
  assert.equal(held, false);
  pc.shutdown();
  console.log('pcscreen-mirror-fit: physical source, exact stream size, close/disconnect restore, invalid policy and consent passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
