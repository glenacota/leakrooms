/* The training floor: two rooms joined by a gap in a partition wall.
   Pure and fixed: it draws no random numbers, so every training shift is the
   same map. The layout is in config/training.js. */

import { MAP, TILE_TYPES } from '../config/constants.js';
import { LEVELS } from '../config/levels.js';
import { TRAINING } from '../config/training.js';

/**
 * Builds the training floor. The shape matches what the normal floor builder
 * expects, plus `sleeperSpot`, where the controller places the one dormant lifeform.
 *
 * @returns {object} a level compatible with genLevel and genCompactFloor.
 */
export function genTrainingFloor() {
  const { width, height, partitionX, partitionWidth, gapRows } = TRAINING.ROOM;
  // Centred on the map, the same way the compact floor is placed.
  const rx = Math.floor((MAP.WIDTH_TILES - width) / 2);
  const ry = Math.floor((MAP.HEIGHT_TILES - height) / 2);

  const grid = new Uint8Array(MAP.WIDTH_TILES * MAP.HEIGHT_TILES);
  for (let y = ry; y < ry + height; y++)
    for (let x = rx; x < rx + width; x++) grid[y * MAP.WIDTH_TILES + x] = TILE_TYPES.FLOOR;

  // Raise the partition, leaving the gap rows open.
  for (let row = 0; row < height; row++) {
    if (gapRows.includes(row)) continue;
    for (let dx = 0; dx < partitionWidth; dx++) {
      grid[(ry + row) * MAP.WIDTH_TILES + rx + partitionX + dx] = TILE_TYPES.WALL;
    }
  }

  const westRoom = { rx, ry, rw: partitionX, rh: height };
  const eastStart = rx + partitionX + partitionWidth;
  const eastRoom = { rx: eastStart, ry, rw: rx + width - eastStart, rh: height };

  // Leaks sit in the north wall. The standing spot is the floor tile just inside it.
  const leakA = {
    x: rx + TRAINING.LEAK_A_X,
    y: ry - 1,
    sx: rx + TRAINING.LEAK_A_X,
    sy: ry,
    fixed: false,
    repair: 0,
    fixedAt: 0,
    room: westRoom,
  };
  const leakB = {
    x: rx + TRAINING.LEAK_B_X,
    y: ry - 1,
    sx: rx + TRAINING.LEAK_B_X,
    sy: ry,
    fixed: false,
    repair: 0,
    fixedAt: 0,
    room: eastRoom,
  };

  const spawn = { x: rx + TRAINING.SPAWN.x, y: ry + TRAINING.SPAWN.y };
  const exit = [{ x: rx + TRAINING.DOOR_X, y: ry - 1, open: 0, facing: 'S' }];
  // One light in the west room only. The east room stays dark until the plumber enters it.
  const fixtures = [{ x: rx + 5, y: ry + 6, r: 19, i: 1, flicker: 0, phase: 0 }];
  const batteries = [
    { x: rx + 7.5, y: ry + 9.5, taken: false },
    { x: rx + 13.5, y: ry + 10.5, taken: false },
  ];
  const sleeperSpot = { x: rx + TRAINING.SLEEPER.x, y: ry + TRAINING.SLEEPER.y };

  // The lifeform count is zero: the controller adds the one sleeper, so the normal spawner stays out of training.
  const spec = { ...LEVELS[0], leaks: 2, lifeforms: 0 };

  return {
    grid,
    rooms: [westRoom, eastRoom],
    spawn,
    exit,
    leaks: [leakA, leakB],
    fixtures,
    batteries,
    // Lore notes are off in training so a flavour note cannot compete with the coach.
    notes: [],
    spec,
    sleeperSpot,
  };
}
