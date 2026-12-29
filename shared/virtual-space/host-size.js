// Physical host pixels, not Electron DIPs. Shared by Windows and macOS hosts.
'use strict';
function hostSize(screen) {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const scale = Number(display.scaleFactor) || 1;
  const width = Math.round(display.size.width * scale);
  const height = Math.round(display.size.height * scale);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 320 || height < 320 || width > 7680 || height > 7680) return null;
  return { width, height };
}
module.exports = { hostSize };
