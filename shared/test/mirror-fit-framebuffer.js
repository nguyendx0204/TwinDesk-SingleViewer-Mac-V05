'use strict';
const assert = require('assert/strict');
const { MirrorFit, outputs, framebuffer, untransformed } = require('../../linux/mirror-fit');
const rect = { x: 0, y: 0, width: 1920, height: 1080 };
const verbose = `DP-3 connected 1920x1080+0+0 (0x48) normal (normal left inverted right x axis y axis)
    Transform:  1.000000 0.000000 0.000000
                0.000000 1.000000 0.000000
                0.000000 0.000000 1.000000
               filter:
DP-4 disconnected (normal left inverted right x axis y axis)
`;
function fixture({ maximum = '16384 x 16384', multiple = false, transform = verbose, refuse = false, desktop } = {}) {
  let width = 1920, height = 1080;
  const commands = [], armed = [];
  const query = () => `Screen 0: minimum 320 x 200, current ${width} x ${height}, maximum ${maximum}
DP-1 disconnected primary (normal left inverted right x axis y axis)
DP-3 connected ${width}x${height}+0+0 (normal left inverted right x axis y axis)
   1920x1080     60.00*+  50.00  59.94
${multiple ? 'DP-4 connected 1920x1080+1920+0 (normal left inverted right x axis y axis)\n   1920x1080 60.00*' : ''}
`;
  const manager = new MirrorFit(async args => {
    commands.push(args);
    if (args[0] === '--query') return query();
    if (args[0] === '--verbose') return transform;
    assert.ok(armed.length, 'crash recovery acknowledged before changing the display');
    if (refuse && args.includes('--scale-from')) throw Error('driver refused transform');
    const fb = args.indexOf('--fb');
    if (fb >= 0) [width, height] = args[fb + 1].split('x').map(Number);
    return '';
  }, { update: async leases => { armed.push(leases); } }, desktop);
  return { manager, commands, armed, query };
}
(async () => {
  assert.equal(untransformed(verbose, 'DP-3'), true);
  assert.equal(untransformed(verbose.replace('1.000000', '1.500000'), 'DP-3'), false);
  assert.equal(untransformed(verbose.replace('               filter:', '    Panning: 2880x1800+0+0\n               filter:'), 'DP-3'), false);
  const f = fixture(), owner = {};
  await f.manager.acquire(owner, rect, { width: 2880, height: 1800 });
  const command = f.commands.find(args => args.includes('--scale-from'));
  assert.equal(command[command.indexOf('--mode') + 1], '1920x1080', 'never invent a panel timing');
  assert.equal(command[command.indexOf('--scale-from') + 1], '2880x1800');
  assert.equal(framebuffer(f.query()).width, 2880);
  assert.equal(outputs(f.query())[0].height, 1800);
  assert.ok(f.armed[0][0].restore.includes('--transform'));
  await f.manager.acquire(owner, rect, { width: 2560, height: 1600 });
  await f.manager.release(owner);
  assert.equal(framebuffer(f.query()).width, 1920);
  assert.equal(framebuffer(f.query()).height, 1080);
  const restore = f.commands.filter(args => args.includes('--transform')).at(-1);
  assert.equal(restore[restore.indexOf('--transform') + 1], 'none');
  assert.equal(restore[restore.indexOf('--fb') + 1], '1920x1080');
  assert.equal(f.manager.leases.size, 0);
  const refreshed = [];
  const lxqt = fixture({ desktop: { refresh: async value => { refreshed.push({ width: value.width, height: value.height }); } } });
  await lxqt.manager.acquire(owner, rect, { width: 2560, height: 1600 });
  await lxqt.manager.acquire(owner, rect, { width: 2560, height: 1600 });
  await lxqt.manager.acquire(owner, rect, { width: 2880, height: 1800 });
  await lxqt.manager.release(owner);
  assert.deepEqual(refreshed, [{ width: 2560, height: 1600 }, { width: 2880, height: 1800 }, { width: 1920, height: 1080 }]);
  assert.deepEqual(lxqt.armed[0][0].desktopRestore, { width: 1920, height: 1080 });
  const rollback = [];
  const broken = fixture({ desktop: { refresh: async value => {
    rollback.push(value.width);
    if (value.width !== 1920) throw Error('LXQt did not update');
  } } });
  await assert.rejects(broken.manager.acquire({}, rect, { width: 2560, height: 1600 }), /LXQt did not update/);
  assert.deepEqual(rollback, [2560, 1920], 'failed desktop refresh restores both framebuffer and shell');
  assert.equal(framebuffer(broken.query()).width, 1920);
  assert.equal(broken.manager.leases.size, 0);
  let failRestore = true;
  const pending = fixture({ desktop: { refresh: async value => {
    if (value.width === 1920 && failRestore) throw Error('shell temporarily unavailable');
  } } });
  await pending.manager.acquire(owner, rect, { width: 2560, height: 1600 });
  await assert.rejects(pending.manager.release(owner), /temporarily unavailable/);
  assert.equal(framebuffer(pending.query()).width, 1920);
  assert.equal(pending.manager.leases.size, 1, 'retain lease until restored shell is refreshed');
  failRestore = false;
  await pending.manager.release(owner);
  assert.equal(pending.manager.leases.size, 0);
  for (const [options, error] of [
    [{ maximum: '2048 x 2048' }, /framebuffer limit/],
    [{ multiple: true }, /one active/],
    [{ transform: verbose.replace('1.000000', '1.500000') }, /Reset existing/],
    [{ refuse: true }, /driver refused/]
  ]) {
    const bad = fixture(options);
    await assert.rejects(bad.manager.acquire({}, rect, { width: 2880, height: 1800 }), error);
    assert.equal(framebuffer(bad.query()).width, 1920);
    assert.equal(bad.manager.leases.size, 0);
  }
  console.log('mirror-fit-framebuffer: 1080p-only DP-3 renders host 2880x1800, resize/restore, guard, limits, transforms and driver refusal passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
