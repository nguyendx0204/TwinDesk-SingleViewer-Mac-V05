// Keep LXQt's QScreen cache, wallpaper and panel in step with a scaled X11 desktop.
'use strict';
const { execFile, execFileSync } = require('child_process');
const { promisify } = require('util');
const helper = require('path').join(__dirname, '../linux-helper/bin/twindesk-desktop-sync');
const execute = promisify(execFile);
function args(size) {
  if (!size || !Number.isInteger(size.width) || !Number.isInteger(size.height) ||
      size.width < 320 || size.height < 320 || size.width > 7680 || size.height > 7680)
    throw Error('Invalid X11 desktop synchronization size');
  return [String(size.width), String(size.height)];
}
async function refresh(size) {
  try { await execute(helper, args(size), { timeout: 4000 }); }
  catch (error) { throw Error(`Cannot synchronize LXQt desktop: ${error.stderr?.trim() || error.message}`); }
}
function refreshSync(size) { execFileSync(helper, args(size), { timeout: 4000, stdio: 'pipe' }); }
module.exports = { refresh, refreshSync };
