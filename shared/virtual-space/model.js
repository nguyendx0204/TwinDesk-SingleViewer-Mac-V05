// TwinDesk Virtual Space — horizontal logical screen model (V0.1).
// Copyright (C) 2026. GPL-3.0, see repository LICENSE.
// Pure geometry only: no Electron, network, capture, or input side effects.
'use strict';

const MAX_DEVICES = 128;
const MAX_ID = 64;
const MIN_SIZE = 16;
const MAX_SIZE = 16384;
const MAX_COORD = 2_000_000;
const TYPES = new Set(['windows', 'mac', 'linux', 'android', 'ios', 'other']);

function validId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= MAX_ID;
}

function validSize(n) {
  return Number.isInteger(n) && n >= MIN_SIZE && n <= MAX_SIZE;
}

function normalizeDevice(d) {
  if (!d || typeof d !== 'object' || !validId(d.id)) return null;
  if (!validSize(d.width) || !validSize(d.height)) return null;
  const type = TYPES.has(d.type) ? d.type : 'other';
  return {
    id: d.id,
    type,
    name: typeof d.name === 'string' ? d.name.slice(0, 80) : d.id,
    width: d.width,
    height: d.height,
    online: d.online !== false,
  };
}

// Build a contiguous left-to-right row. The first device starts at (0,0); each next device
// starts immediately after the previous device. Screens are vertically centre-aligned to the
// tallest device so crossing maps the relative vertical position rather than raw pixels.
function horizontal(devices, opts = {}) {
  if (!Array.isArray(devices)) return { ok: false, error: 'devices', layout: null };
  const max = Number.isInteger(opts.maxDevices) ? Math.max(1, Math.min(MAX_DEVICES, opts.maxDevices)) : MAX_DEVICES;
  if (devices.length < 1 || devices.length > max) return { ok: false, error: 'count', layout: null };
  const seen = new Set();
  const clean = [];
  for (const raw of devices) {
    const d = normalizeDevice(raw);
    if (!d || seen.has(d.id)) return { ok: false, error: 'device', layout: null };
    seen.add(d.id);
    clean.push(d);
  }
  const maxHeight = Math.max(...clean.map((d) => d.height));
  let x = 0;
  const tiles = [];
  for (const d of clean) {
    const y = Math.round((maxHeight - d.height) / 2);
    tiles.push({ ...d, x, y, right: x + d.width, bottom: y + d.height });
    x += d.width;
    if (x > MAX_COORD) return { ok: false, error: 'bounds', layout: null };
  }
  return {
    ok: true,
    layout: {
      version: 1,
      mode: 'horizontal',
      width: x,
      height: maxHeight,
      order: clean.map((d) => d.id),
      tiles,
    },
  };
}

function tileOf(layout, id) {
  return layout && Array.isArray(layout.tiles) ? layout.tiles.find((t) => t.id === id) || null : null;
}

function hitTest(layout, x, y, opts = {}) {
  if (!layout || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const includeOffline = opts.includeOffline === true;
  return layout.tiles.find((t) => (includeOffline || t.online) && x >= t.x && x < t.right && y >= t.y && y < t.bottom) || null;
}

function neighbor(layout, id, direction, opts = {}) {
  if (!layout || !['left', 'right'].includes(direction)) return null;
  const i = layout.order.indexOf(id);
  if (i < 0) return null;
  const step = direction === 'right' ? 1 : -1;
  const skipOffline = opts.skipOffline === true;
  for (let n = i + step; n >= 0 && n < layout.order.length; n += step) {
    const t = tileOf(layout, layout.order[n]);
    if (t && (t.online || !skipOffline)) return t;
  }
  return null;
}

// Map a pointer crossing from one tile to its horizontal neighbour. y is normalised across
// the source height and applied to the destination height; x lands just inside the destination.
function mapCrossing(layout, fromId, direction, x, y, opts = {}) {
  const from = tileOf(layout, fromId);
  const to = neighbor(layout, fromId, direction, opts);
  if (!from || !to || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const t = Math.max(0, Math.min(1, (y - from.y) / Math.max(1, from.height - 1)));
  const mappedY = to.y + t * Math.max(0, to.height - 1);
  return {
    fromId,
    toId: to.id,
    x: direction === 'right' ? 0 : to.width - 1,
    y: Math.round(mappedY),
    normalizedY: t,
    direction,
  };
}

// Map a remote absolute point into the renderer's tile-local coordinates (and vice versa).
function toLocal(tile, x, y) {
  if (!tile || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x: Math.max(0, Math.min(tile.width - 1, x - tile.x)), y: Math.max(0, Math.min(tile.height - 1, y - tile.y)) };
}

function summary(layout) {
  if (!layout) return null;
  return {
    count: layout.tiles.length,
    online: layout.tiles.filter((t) => t.online).length,
    width: layout.width,
    height: layout.height,
    order: layout.order.slice(),
  };
}

const api = {
  MAX_DEVICES, MAX_ID, MIN_SIZE, MAX_SIZE,
  normalizeDevice, horizontal, tileOf, hitTest, neighbor, mapCrossing, toLocal, summary,
};
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.VirtualSpaceModel = api;
