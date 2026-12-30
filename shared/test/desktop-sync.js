'use strict';
const assert = require('assert/strict');
const fs = require('fs'), vm = require('vm'), path = require('path');
const filename = path.resolve(__dirname, '../../linux/desktop-sync.js');
const calls = [], context = { module: { exports: {} }, __dirname: path.dirname(filename), require(id) {
  if (id === 'child_process') return {
    execFile(file, args, options, done) { calls.push({ file, args, options }); done(null, '', ''); },
    execFileSync(file, args, options) { calls.push({ file, args, options }); }
  };
  return require(id);
} };
vm.runInNewContext(fs.readFileSync(filename, 'utf8'), context, { filename });
(async () => {
  const { refresh, refreshSync } = context.module.exports;
  await refresh({ width: 2560, height: 1600 });
  refreshSync({ width: 1920, height: 1080 });
  assert.equal(calls.length, 2);
  assert.ok(calls[0].file.endsWith('/linux-helper/bin/twindesk-desktop-sync'));
  assert.deepEqual(Array.from(calls[0].args), ['2560', '1600']);
  assert.deepEqual(Array.from(calls[1].args), ['1920', '1080']);
  for (const bad of [null, { width: '2560', height: 1600 }, { width: 0, height: 0 }, { width: 8000, height: 1600 }])
    await assert.rejects(refresh(bad), /Invalid X11 desktop synchronization size/);
  assert.equal(calls.length, 2, 'invalid inputs never launch a command');
  console.log('desktop-sync: dynamic pixels, bounded async/sync execution and input validation passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
