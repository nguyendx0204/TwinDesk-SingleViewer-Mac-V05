'use strict';
const assert = require('assert');
const V = require('../virtual-space/model.js');

const devices = [
  { id: 'host', type: 'windows', width: 1920, height: 1080 },
  { id: 'phone-1', type: 'android', width: 1080, height: 2400 },
  { id: 'pc-2', type: 'linux', width: 2560, height: 1440 },
  { id: 'phone-2', type: 'android', width: 720, height: 1600 },
];

const built = V.horizontal(devices);
assert.equal(built.ok, true);
const layout = built.layout;
assert.equal(layout.tiles.length, 4);
assert.equal(layout.tiles[0].x, 0);
assert.equal(layout.tiles[1].x, 1920);
assert.equal(layout.tiles[2].x, 3000);
assert.equal(layout.tiles[3].x, 5560);
assert.equal(layout.height, 2400);
assert.equal(V.hitTest(layout, 2000, 1000).id, 'phone-1');
assert.equal(V.hitTest(layout, -1, 100), null);
assert.equal(V.neighbor(layout, 'phone-1', 'right').id, 'pc-2');

const crossing = V.mapCrossing(layout, 'host', 'right', 1919, 1200);
assert.equal(crossing.toId, 'phone-1');
assert.equal(crossing.x, 0);
assert.equal(crossing.normalizedY, 540 / 1079);
assert(crossing.y >= 0 && crossing.y < 2400);

const offlineLayout = V.horizontal([
  devices[0], { ...devices[1], online: false }, devices[2],
]).layout;
assert.equal(V.neighbor(offlineLayout, 'host', 'right', { skipOffline: true }).id, 'pc-2');
assert.equal(V.neighbor(offlineLayout, 'host', 'right').id, 'phone-1');

assert.equal(V.horizontal([]).ok, false);
assert.equal(V.horizontal([devices[0], devices[0]]).error, 'device');
assert.equal(V.horizontal([{ id: 'bad', width: 1, height: 20 }]).ok, false);
assert.equal(V.horizontal(Array.from({ length: 129 }, (_, i) => ({ id: `d${i}`, width: 100, height: 100 }))).error, 'count');

const many = V.horizontal(Array.from({ length: 50 }, (_, i) => ({ id: `d${i}`, type: 'android', width: 1080, height: 2400 })));
assert.equal(many.ok, true);
assert.equal(V.summary(many.layout).count, 50);
assert.equal(V.summary(many.layout).width, 54000);

console.log('virtual-space.test.js: all tests passed');
