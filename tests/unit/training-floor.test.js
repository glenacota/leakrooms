import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, NOISE, TILE_TYPES } from '../../src/config/constants.js';
import { TRAINING } from '../../src/config/training.js';
import { genTrainingFloor } from '../../src/sim/training-floor.js';

const W = MAP.WIDTH_TILES;
const floorAt = (grid, x, y) => grid[y * W + x] === TILE_TYPES.FLOOR;

// Reach of a sound with a given power, from the frozen noise table.
const reachOf = (power) => NOISE.HEAR_BASE_TILES + NOISE.HEAR_GAIN_TILES_PER_POWER * power;

function reachableFrom(grid, sx, sy) {
  const seen = new Set([sy * W + sx]);
  const queue = [[sx, sy]];
  while (queue.length) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx,
        ny = y + dy;
      const key = ny * W + nx;
      if (nx < 0 || ny < 0 || nx >= W || ny >= MAP.HEIGHT_TILES) continue;
      if (seen.has(key) || !floorAt(grid, nx, ny)) continue;
      seen.add(key);
      queue.push([nx, ny]);
    }
  }
  return seen;
}

test('training floor has two rooms joined by the gap rows only', () => {
  const level = genTrainingFloor();
  assert.equal(level.rooms.length, 2);
  const [west, east] = level.rooms;
  const partitionCol = west.rx + TRAINING.ROOM.partitionX;
  for (let row = 0; row < west.rh; row++) {
    const y = west.ry + row;
    const open = TRAINING.ROOM.gapRows.includes(row);
    for (let dx = 0; dx < TRAINING.ROOM.partitionWidth; dx++) {
      assert.equal(
        floorAt(level.grid, partitionCol + dx, y),
        open,
        `partition row ${row} col ${dx}`
      );
    }
  }
  assert.equal(east.rx, partitionCol + TRAINING.ROOM.partitionWidth);
});

test('every lesson position is reachable from the spawn', () => {
  const level = genTrainingFloor();
  const reach = reachableFrom(level.grid, Math.floor(level.spawn.x), Math.floor(level.spawn.y));
  for (const L of level.leaks) {
    assert.ok(reach.has(L.sy * W + L.sx), `standing spot of leak at ${L.x} is unreachable`);
  }
  const door = level.exit[0];
  assert.ok(reach.has((door.y + 1) * W + door.x), 'tile in front of the door is unreachable');
  for (const b of level.batteries) {
    assert.ok(reach.has(Math.floor(b.y) * W + Math.floor(b.x)), 'battery is unreachable');
  }
});

test('the sleeper is out of wrench reach of leak A and inside leak B', () => {
  const level = genTrainingFloor();
  const [legA, legB] = level.leaks;
  const wrench = reachOf(NOISE.REPAIR);
  const dA = Math.hypot(
    level.sleeperSpot.x - (legA.sx + 0.5),
    level.sleeperSpot.y - (legA.sy + 0.5)
  );
  const dB = Math.hypot(
    level.sleeperSpot.x - (legB.sx + 0.5),
    level.sleeperSpot.y - (legB.sy + 0.5)
  );
  assert.ok(dA > wrench, `leak A too close to the sleeper: ${dA.toFixed(1)} tiles`);
  assert.ok(dB <= wrench, `leak B should wake the sleeper: ${dB.toFixed(1)} tiles`);
});

test('the layout draws no random numbers, so it is identical every time', () => {
  const a = genTrainingFloor();
  const b = genTrainingFloor();
  assert.deepEqual(Array.from(a.grid), Array.from(b.grid));
  assert.deepEqual(a.leaks, b.leaks);
  assert.deepEqual(a.batteries, b.batteries);
});

test('the training floor has no lore notes and no lifeforms from the spawner', () => {
  const level = genTrainingFloor();
  assert.equal(level.notes.length, 0);
  assert.equal(level.spec.lifeforms, 0);
});
