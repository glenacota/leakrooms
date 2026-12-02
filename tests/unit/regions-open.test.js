import test from 'node:test';
import assert from 'node:assert/strict';
import { genMaze } from '../../src/sim/maze.js';
import { labelRegions } from '../../src/sim/regions.js';
import { MAP, TILE_TYPES } from '../../src/config/constants.js';
import { mulberry32 } from '../../src/util/rng.js';

test('room tiles separate corridor regions', () => {
  const grid = new Uint8Array(MAP.WIDTH_TILES * MAP.HEIGHT_TILES);
  const x = 2;
  for (let y = 1; y <= 5; y++) grid[y * MAP.WIDTH_TILES + x] = TILE_TYPES.FLOOR;
  const { regionOf, regionAdj, regionCount } = labelRegions({
    grid,
    rooms: [{ rx: x, ry: 3, rw: 1, rh: 1 }],
  });
  assert.equal(regionCount, 3);
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((y) => regionOf[y * MAP.WIDTH_TILES + x]),
    [1, 1, 0, 2, 2]
  );
  assert.deepEqual(regionAdj, [[1, 2], [0], [0]]);
});

test('an open 3x3 block of floor is never split across regions', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const { grid, rooms } = genMaze(mulberry32(seed));
    const { regionOf } = labelRegions({ grid, rooms });
    for (let y = 1; y < MAP.HEIGHT_TILES - 1; y++)
      for (let x = 1; x < MAP.WIDTH_TILES - 1; x++) {
        const c = y * MAP.WIDTH_TILES + x;
        let open = true;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++)
            if (grid[c + dy * MAP.WIDTH_TILES + dx] !== TILE_TYPES.FLOOR) open = false;
        if (!open) continue;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++)
            assert.equal(
              regionOf[c + dy * MAP.WIDTH_TILES + dx],
              regionOf[c],
              `seed ${seed} at ${x},${y}`
            );
      }
  }
});
