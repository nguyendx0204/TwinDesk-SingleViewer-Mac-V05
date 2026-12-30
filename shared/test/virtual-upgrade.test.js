// Single Viewer on the 3.6.5 base: all host session implementations keep four-edge input exclusive.
'use strict';
const assert = require('assert/strict');
const { EventEmitter } = require('events');

(async () => {
  for (const platform of ['windows', 'linux', 'mac']) {
    const { VirtualSession } = require(`../../${platform}/mesh/virtual-space-session`);
    const commands = [], input = [];
    const helper = Object.assign(new EventEmitter(), {
      running: true,
      send: (name, value) => commands.push({ name, value }),
      request: async (name, value) => commands.push({ name, value }),
    });
    let visible = false, restores = 0;
    const restore = () => restores++;
    const kvm = { helper, mode: 'home', home() {}, config: restore, applyConfig: restore };
    const ids = ['right', 'left', 'top', 'bottom'];
    const transport = {
      slots: new Map(ids.map((id, i) => [id, { token: i + 1 }])),
      connected: () => true, controllable: () => true,
      input: (id, token, message) => input.push({ id, token, ...message }),
      dispose() {},
    };
    const session = new VirtualSession({ kvm, transport, send() {},
      present: () => { visible = true; }, dismiss: () => { visible = false; }, visible: () => visible });
    try {
      await session.start(Object.fromEntries(ids.map(id => [id, [id]])));
      assert.ok(commands.some(c => c.name === 'flickSides' && c.value.sides.length === 0), `${platform}: Flick releases the host edges`);
      const config = commands.find(c => c.name === 'kvmConfig').value;
      assert.deepEqual(config.sides, ids);
      assert.equal(config.singleViewerEscape, true);
      for (const [i, side] of ids.entries()) {
        session.event('edge', { side, offset: 0.37, screenX: 100, screenY: 200 });
        assert.equal(session.active, null, 'no input target before the decoded frame');
        assert.equal(session.pending.id, side);
        const request = session.pending.request;
        session.event('shake', {});
        assert.equal(session.pending?.request, request, `${platform}: shake preserves handoff`);
        assert.equal(session.commit(side, i + 1, session.pending.request, 640, 360), true);
        assert.equal(visible, true);
        assert.equal(input.at(-1).id, side);
        assert.equal(['top', 'bottom'].includes(side) ? session.x : session.y, 0.37);
        const active = session.active;
        for (let n = 0; n < 3; n++) session.event('shake', {});
        assert.equal(session.active, active, `${platform}: shake preserves remote control`);
        assert.equal(kvm.virtualCapture, session);
        assert.equal(visible, true);
        session.event('ev', { ev: { t: 'k.kd', code: 'KeyA' } });
        assert.equal(input.at(-1).code, 'KeyA');
        session.event('ev', { ev: { t: 'k.ku', code: 'KeyA' } });
        session.home(false);
        assert.equal(visible, false);
      }
      session.event('edge', { side: 'top', offset: 0.5 });
      session.event('ev', { ev: { t: 'k.kd', code: 'Escape' } });
      assert.equal(session.enabled, false);
      assert.equal(kvm.virtualCapture, null);
      assert.equal(restores, 1, 'normal KVM/Flick configuration restored');
    } finally { session.dispose(); }
  }
  console.log('virtual-upgrade: Windows, Linux and Mac four-edge sessions, decoded-frame input, Flick isolation and Esc passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
