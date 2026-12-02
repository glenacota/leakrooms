import test from 'node:test';
import { strict as assert } from 'node:assert';
import { softAssert } from '../helpers/soft-assert.js';
import { loadGame } from '../helpers/harness.js';

const { A, G } = await loadGame();
const buildFloor = A.buildFloor;
const { MAP, TILE_TYPES } = await import('../../src/config/constants.js');
const { distanceField, nextStep, traverseFloor } = await import('../../src/sim/path.js');

test('multi-source traversal keeps breadth-first order and nearest distances', () => {
  const grid = new Uint8Array(MAP.WIDTH_TILES * MAP.HEIGHT_TILES);
  const a = MAP.WIDTH_TILES + 1,
    b = a + 4;
  for (let i = a; i <= b; i++) grid[i] = TILE_TYPES.FLOOR;
  const { dist, order } = distanceField(grid, [a, b, a]);
  assert.deepEqual(order, [a, b, a + 1, b - 1, a + 2]);
  assert.deepEqual(
    order.map((i) => dist[i]),
    [0, 0, 1, 1, 2]
  );
});

test('multi-source traversal accepts tile coordinates and typed arrays', () => {
  const grid = new Uint8Array(MAP.WIDTH_TILES * MAP.HEIGHT_TILES);
  const a = MAP.WIDTH_TILES + 1,
    b = a + 1;
  grid[a] = grid[b] = TILE_TYPES.FLOOR;
  assert.deepEqual(
    distanceField(grid, [
      { x: 1.5, y: 1.5 },
      { x: 2, y: 1 },
    ]).order,
    [a, b]
  );
  assert.deepEqual(distanceField(grid, new Uint32Array([a, b])).order, [a, b]);
  assert.deepEqual(distanceField(grid, []).order, []);
});

test('traversal applies tile restrictions, unit costs and stop-on-dequeue', () => {
  const grid = new Uint8Array(MAP.WIDTH_TILES * MAP.HEIGHT_TILES);
  const a = MAP.WIDTH_TILES + 1,
    right = a + 1,
    down = a + MAP.WIDTH_TILES;
  for (const i of [a, right, right + 1, down, down + MAP.WIDTH_TILES]) grid[i] = TILE_TYPES.FLOOR;

  const restricted = distanceField(grid, [a], { canEnter: (i) => i !== right });
  assert.deepEqual(restricted.order, [a, down, down + MAP.WIDTH_TILES]);
  assert.equal(restricted.dist[right], -1);
  const blocked = distanceField(grid, [a], { cost: (i) => (i === right ? Infinity : 1) });
  assert.deepEqual(blocked.order, restricted.order);
  assert.throws(() => distanceField(grid, [a], { cost: () => 2 }), RangeError);

  const stopped = distanceField(grid, [a], { stopAt: (i) => i === right });
  assert.deepEqual(stopped.order, [a, right]);
  assert.equal(stopped.dist[down], 1);
  assert.equal(stopped.dist[right + 1], -1);
  assert.deepEqual(distanceField(grid, [a], { stopAt: () => true }).order, [a]);
  assert.deepEqual(distanceField(grid, [a], { canEnter: () => false }).order, []);
});

test('depth-first traversal preserves mark-on-push and pop order', () => {
  const grid = new Uint8Array(MAP.WIDTH_TILES * MAP.HEIGHT_TILES);
  const a = MAP.WIDTH_TILES + 1;
  for (const i of [a, a + 1, a + MAP.WIDTH_TILES, a + MAP.WIDTH_TILES + 1])
    grid[i] = TILE_TYPES.FLOOR;
  const { order } = traverseFloor(grid, [a], { depthFirst: true });
  assert.deepEqual(order, [a, a + MAP.WIDTH_TILES, a + MAP.WIDTH_TILES + 1, a + 1]);
});

/* Unreachable tiles (walls, off-map) give -1. */
test('unreachable tiles give -1', () => {
  const t = softAssert();
  buildFloor(0, 4242);
  const grid = G.grid;

  /* Pick a floor tile as target. */
  let tx = -1,
    ty = -1;
  for (let y = 0; y < MAP.HEIGHT_TILES && tx < 0; y++)
    for (let x = 0; x < MAP.WIDTH_TILES && tx < 0; x++)
      if (grid[y * MAP.WIDTH_TILES + x] === TILE_TYPES.FLOOR) {
        tx = x;
        ty = y;
      }
  assert(tx >= 0, 'found a floor tile');

  const field = distanceField(grid, tx, ty);

  /* The target tile itself should be 0. */
  t.assert(
    field[ty * MAP.WIDTH_TILES + tx] === 0,
    `target tile is ${field[ty * MAP.WIDTH_TILES + tx]}, expected 0`
  );

  /* Find a wall tile - should be -1. */
  let wx = -1,
    wy = -1;
  for (let y = 0; y < MAP.HEIGHT_TILES && wx < 0; y++)
    for (let x = 0; x < MAP.WIDTH_TILES && wx < 0; x++)
      if (grid[y * MAP.WIDTH_TILES + x] !== TILE_TYPES.FLOOR) {
        wx = x;
        wy = y;
      }
  assert(wx >= 0, 'found a wall tile');
  t.assert(
    field[wy * MAP.WIDTH_TILES + wx] === -1,
    `wall tile is ${field[wy * MAP.WIDTH_TILES + wx]}, expected -1`
  );

  /* Off-map access (handled by nextStep bounds, but field is only MAP.WIDTH_TILES*MAP.HEIGHT_TILES). */
  console.log('  unreachable tiles correctly give -1');
  t.done();
});

/* The field decreases by exactly 1 along a returned step. */
test('field decreases by exactly 1 along nextStep', () => {
  const t = softAssert();
  buildFloor(0, 4242);
  const grid = G.grid;

  /* Pick two floor tiles far apart. */
  let tx = -1,
    ty = -1,
    sx = -1,
    sy = -1;
  for (let y = 0; y < MAP.HEIGHT_TILES && (tx < 0 || sx < 0); y++) {
    for (let x = 0; x < MAP.WIDTH_TILES && (tx < 0 || sx < 0); x++) {
      if (grid[y * MAP.WIDTH_TILES + x] === TILE_TYPES.FLOOR) {
        if (tx < 0) {
          tx = x;
          ty = y;
        } else if (Math.abs(x - tx) + Math.abs(y - ty) > 20) {
          sx = x;
          sy = y;
        }
      }
    }
  }
  assert(tx >= 0 && sx >= 0, 'found two floor tiles');

  const field = distanceField(grid, tx, ty);
  const startDist = field[sy * MAP.WIDTH_TILES + sx];
  t.assert(startDist >= 0, `start tile reachable, dist=${startDist}`);

  /* Walk the gradient from start to target. */
  let cx = sx,
    cy = sy;
  let steps = 0;
  while (cx !== tx || cy !== ty) {
    const step = nextStep(field, cx, cy);
    t.assert(step !== null, `step ${steps}: nextStep returned null at ${cx},${cy}`);
    if (!step) break;
    const cur = field[cy * MAP.WIDTH_TILES + cx];
    const nxt = field[step.y * MAP.WIDTH_TILES + step.x];
    t.assert(
      nxt === cur - 1,
      `step ${steps}: ${cx},${cy} val=${cur} -> ${step.x},${step.y} val=${nxt}, expected decrease by 1`
    );
    cx = step.x;
    cy = step.y;
    steps++;
    t.assert(steps < MAP.WIDTH_TILES * MAP.HEIGHT_TILES, 'infinite loop protection');
  }
  t.assert(cx === tx && cy === ty, `reached target after ${steps} steps`);
  console.log(`  gradient walk: ${steps} steps, each decreasing by 1`);
  t.done();
});

/* Two builds of the same floor give identical fields. */
test('distanceField is deterministic for the same seed', () => {
  const t = softAssert();
  const seed = 12345;
  buildFloor(0, seed);
  const grid1 = new Uint8Array(G.grid);

  /* Pick a target. */
  let tx = -1,
    ty = -1;
  for (let y = 0; y < MAP.HEIGHT_TILES && tx < 0; y++)
    for (let x = 0; x < MAP.WIDTH_TILES && tx < 0; x++)
      if (grid1[y * MAP.WIDTH_TILES + x] === TILE_TYPES.FLOOR) {
        tx = x;
        ty = y;
      }

  const field1 = distanceField(grid1, tx, ty);

  /* Rebuild the same floor. */
  buildFloor(0, seed);
  const grid2 = new Uint8Array(G.grid);
  const field2 = distanceField(grid2, tx, ty);

  /* Compare byte-for-byte. */
  let diffs = 0;
  for (let i = 0; i < field1.length; i++) {
    if (field1[i] !== field2[i]) diffs++;
  }
  t.assert(diffs === 0, `${diffs} differences between two builds of the same seed`);
  console.log('  two builds of same seed produce identical fields');
  t.done();
});

/* nextStep returns null at target or on unreachable tiles. */
test('nextStep returns null at target and unreachable', () => {
  const t = softAssert();
  buildFloor(0, 4242);
  const grid = G.grid;

  let tx = -1,
    ty = -1,
    wx = -1,
    wy = -1;
  for (let y = 0; y < MAP.HEIGHT_TILES && (tx < 0 || wx < 0); y++) {
    for (let x = 0; x < MAP.WIDTH_TILES && (tx < 0 || wx < 0); x++) {
      if (grid[y * MAP.WIDTH_TILES + x] === TILE_TYPES.FLOOR && tx < 0) {
        tx = x;
        ty = y;
      }
      if (grid[y * MAP.WIDTH_TILES + x] !== TILE_TYPES.FLOOR && wx < 0) {
        wx = x;
        wy = y;
      }
    }
  }
  assert(tx >= 0 && wx >= 0);

  const field = distanceField(grid, tx, ty);

  /* At target. */
  const atTarget = nextStep(field, tx, ty);
  t.assert(
    atTarget === null,
    `nextStep at target returned ${JSON.stringify(atTarget)}, expected null`
  );

  /* On wall. */
  const atWall = nextStep(field, wx, wy);
  t.assert(atWall === null, `nextStep on wall returned ${JSON.stringify(atWall)}, expected null`);

  console.log('  nextStep returns null at target and walls');
  t.done();
});
