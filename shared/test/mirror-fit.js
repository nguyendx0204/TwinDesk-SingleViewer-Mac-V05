'use strict';
const assert = require('assert/strict');
const { MirrorFit, outputs, size } = require('../../linux/mirror-fit');
const { hostSize } = require('../virtual-space/host-size');
const fs = require('fs'), vm = require('vm');
const query = (mode = '1920x1080', rate = '60.00') => `Screen 0: minimum 8 x 8, current ${mode.replace('x', ' x ')}, maximum 32767 x 32767
HDMI-1 connected primary ${mode}+0+0 (normal left inverted right x axis y axis)
   1920x1080 60.00${mode === '1920x1080' ? '*' : ''}+
   1280x720 60.00${mode === '1280x720' ? '*' : ''}
DP-1 disconnected (normal left inverted right x axis y axis)
`;
(async () => {
  assert.equal(size({ width: '1920', height: 1080 }), null);
  assert.equal(size({ width: 0, height: 1080 }), null);
  assert.equal(outputs(query())[0].mode, '1920x1080');
  assert.deepEqual(hostSize({ getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ size: { width: 1280, height: 720 }, scaleFactor: 2 }) }), { width: 2560, height: 1440 });
  let current = '1920x1080'; const commands = [];
  const manager = new MirrorFit(async args => {
    commands.push(args);
    if (args[0] === '--query') return query(current);
    current = args[args.indexOf('--mode') + 1]; return '';
  });
  const rect = { x: 0, y: 0, width: 1920, height: 1080 }, a = {}, b = {};
  await assert.rejects(manager.acquire(a, rect, { width: 300, height: 1440 }), /Invalid host resolution/);
  assert.equal(commands.filter(c => c[0] === '--output').length, 0);
  await manager.acquire(a, rect, { width: 1280, height: 720 });
  assert.equal(current, '1280x720');
  await assert.rejects(manager.acquire(b, { ...rect, width: 1280, height: 720 }, { width: 1280, height: 720 }), /Another viewer/);
  await manager.acquire(a, rect, { width: 1280, height: 720 });
  await manager.acquire(a, rect, { width: 1920, height: 1080 });
  await manager.acquire(a, rect, { width: 1280, height: 720 });
  await manager.release(a); assert.equal(current, '1920x1080'); assert.equal(manager.leases.size, 0);
  await manager.acquire(a, rect, { width: 1280, height: 720 });
  current = '1600x900'; await manager.release(a); assert.equal(current, '1600x900', 'manual local changes win');
  const broken = new MirrorFit(async args => args[0] === '--query' ? query() : Promise.reject(Error('driver refused')));
  await assert.rejects(broken.acquire(a, rect, { width: 1280, height: 720 }), /driver refused/);
  assert.equal(broken.leases.size, 1, 'failed restoration must remain recoverable');
  let touched = false;
  const unguarded = new MirrorFit(async args => {
    if (args[0] === '--query') return query();
    touched = true;
  }, { update: async leases => { if (leases.length) throw Error('guard unavailable'); } });
  await assert.rejects(unguarded.acquire({}, rect, { width: 1280, height: 720 }), /guard unavailable/);
  assert.equal(touched, false, 'never resize before the crash guard acknowledges');

  for (const platform of ['windows', 'mac']) {
    const { EventEmitter } = require('events');
    const bus = new EventEmitter(), packets = [], policies = [];
    bus.onPeer = () => {}; bus.send = (id, m) => { policies.push(m); return true; };
    const { VirtualTransport } = require(`../../${platform}/mesh/virtual-space-transport`);
    const transport = new VirtualTransport({ hub: { bus, sessions: new Map([['linux', { connected: true, peerOs: 'linux' }]]) }, hostSize: () => ({ width: 1280, height: 720 }) }, m => packets.push(m));
    try {
      await transport.open('linux', 1);
      assert.equal(transport.controllable('linux', 1), false, 'no control before resolution confirmation');
      assert.deepEqual(policies[0].mirrorFit, { width: 1280, height: 720 });
      const offer = platform === 'mac' ? 'rtc2.offer' : 'rtc.offer';
      bus.emit(offer, { t: offer, session: 7, sdp: 'test' }, 'linux');
      assert.equal(packets.length, 0, 'old-sized picture waits for the resolution acknowledgement');
      const stop = platform === 'mac' ? 'rtc2.stop' : 'stream.stop';
      bus.emit(stop, { t: stop }, 'linux');
      assert.equal(packets.length, 0, 'resolution restart is not a terminal stream stop');
      bus.emit('screen.state', { t: 'screen.state', on: true, input: true, mirrorFit: { width: 1280, height: 720 } }, 'linux');
      assert.equal(packets.some(packet => packet.message?.t === 'rtc.offer'), false, 'discard the old offer on restart');
      bus.emit(offer, { t: offer, session: 8, sdp: 'host-sized' }, 'linux');
      assert.equal(packets.at(-1).message.t, 'rtc.offer');
      assert.equal(transport.controllable('linux', 1), true);
      bus.emit('screen.state', { t: 'screen.state', on: false, mirrorFitError: 'unsupported mode' }, 'linux');
      assert.equal(transport.slots.size, 0);
      assert.equal(packets.at(-1).error, 'unsupported mode');
    } finally { transport.dispose(); }
  }

  // Exercise the exact Android WebView native-capture bridge without Android or media devices.
  const source = fs.readFileSync(require.resolve('../../android/app/src/main/assets/web/viewer.js'), 'utf8');
  const start = source.indexOf('  let capturedEdge = 0;');
  const end = source.indexOf("  window.addEventListener('pointerdown'", start);
  assert.ok(start > 0 && end > start);
  const events = [], sent = [];
  const context = { window: {}, inputAllowsCue: true, shareAllowsCue: true, pc: { connectionState: 'connected' },
    video: { videoWidth: 1000, videoHeight: 500 }, mouseLast: { x: 0.5, y: 0.5 }, held: new Set(), keyHeld: new Set(),
    cancelInput: () => { context.held.clear(); context.keyHeld.clear(); }, TD: { event: e => events.push(e) },
    send: m => sent.push(m), sendAt: (x, y) => sent.push({ x, y }) };
  vm.runInNewContext(source.slice(start, end), context);
  for (const [dx, dy] of [[1000, 0], [-1000, 0], [0, 1000], [0, -1000]]) {
    context.mouseLast = { x: 0.5, y: 0.5 };
    context.window.tdCapturedMouse({ action: 2, dx, dy });
  }
  assert.equal(events.length, 4);
  context.held.add(0); context.window.tdCapturedMouse({ action: 2, dx: 1000, dy: 0 }); assert.equal(events.length, 4);
  context.window.tdCapturedMouseStop(); assert.equal(context.held.size, 0);
  context.window.tdCapturedMouse({ action: 11, button: 2, dx: 0, dy: 0 }); assert.equal(sent.at(-1).t, 'in.md'); assert.equal(sent.at(-1).b, 1);
  context.window.tdCapturedMouse({ action: 12, button: 2, dx: 0, dy: 0 }); assert.equal(context.held.size, 0);
  console.log('mirror-fit: X11 modes, restore, ownership, driver errors, host DPI and Android captured mouse passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
