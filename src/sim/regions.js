import { MAP, ROOM_LIGHT, TILE_TYPES } from '../config/constants.js';
import { distanceField } from './path.js';

/**
 * Splits the floor into "regions" and works out which regions touch.
 * A region is one lit space: a room, or a stretch of floor between rooms (a
 * gate tunnel). This is what makes "the room you are in" a well-defined thing.
 * The whole maze is one connected area, so a simple flood fill from the player
 * would light everything and the room-scoped light would do nothing.
 *
 * @param {object} level - the result of genLevel.
 * @returns {{regionOf: Int32Array, regionAdj: number[][], regionCount: number}}
 */
export function labelRegions(level) {
  const grid = level.grid;
  const at = (x, y) => grid[y * MAP.WIDTH_TILES + x];

  /* ---------- Rooms ----------
     Room rectangles come from separate BSP leaves, so they never overlap. Only
     TILE_TYPES.FLOOR tiles inside a rectangle are labelled. Labelling the whole rectangle
     would include the small wall stubs that rooms are carved with, and a stub
     would then take its room's brightness directly and skip the
     brightest-neighbour rule used for walls (see scopeRoomLight), so a wall in the
     middle of a room rendered darker than the floor around it. Walls are lit BY
     the spaces around them. This also keeps a stub from splitting a room into
     two regions, which is right: a stub is furniture, not a doorway. */
  const regionOf = new Int32Array(MAP.WIDTH_TILES * MAP.HEIGHT_TILES).fill(-1);
  level.rooms.forEach((r, ri) => {
    for (let y = r.ry; y < r.ry + r.rh; y++)
      for (let x = r.rx; x < r.rx + r.rw; x++)
        if (at(x, y) === TILE_TYPES.FLOOR) regionOf[y * MAP.WIDTH_TILES + x] = ri;
  });
  /* ---------- Corridors ----------
     The tiles between rooms are not in any rectangle. Each connected group of
     them is flood filled into its own region, because standing in a doorway
     lights the doorway, not the whole room behind you. */
  let nRegions = level.rooms.length;
  for (let y = 0; y < MAP.HEIGHT_TILES; y++)
    for (let x = 0; x < MAP.WIDTH_TILES; x++) {
      const i0 = y * MAP.WIDTH_TILES + x;
      if (at(x, y) !== TILE_TYPES.FLOOR || regionOf[i0] >= 0) continue;
      const id = nRegions++;
      const { order } = distanceField(grid, [i0], { canEnter: (i) => regionOf[i] < 0 });
      for (const i of order) regionOf[i] = id;
    }
  /* ---------- Open spaces ----------
     Rooms the generator left touching, and floor that cleanup opened up outside
     any rectangle, are one open space to the eye. Two regions that share a 3x3
     block of floor are merged, so such a space is lit as one room. A gate is only
     2 wide, so it can never hold a 3x3 block and stays a separate region. The
     lowest id wins, which keeps room indices stable. */
  const parent = Array.from({ length: nRegions }, (_, i) => i);
  const find = (a) => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  for (let y = 1; y < MAP.HEIGHT_TILES - 1; y++)
    for (let x = 1; x < MAP.WIDTH_TILES - 1; x++) {
      let first = -1,
        open = true;
      for (let dy = -1; dy <= 1 && open; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const r = regionOf[(y + dy) * MAP.WIDTH_TILES + x + dx];
          if (r < 0) {
            open = false;
            break;
          }
          if (first < 0) first = r;
          else {
            const a = find(first),
              b = find(r);
            if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
          }
        }
    }
  for (let i = 0; i < regionOf.length; i++) if (regionOf[i] >= 0) regionOf[i] = find(regionOf[i]);

  /* Count the distinct regions after the union-find merge. regionCount must
     reflect the actual number of regions, not the pre-merge count, so that
     code allocating per-region arrays (vision.js) sizes them correctly. */
  let nActual = 0;
  const seenRoot = new Uint8Array(nRegions);
  for (let i = 0; i < regionOf.length; i++) {
    const r = regionOf[i];
    if (r >= 0 && !seenRoot[r]) {
      seenRoot[r] = 1;
      nActual++;
    }
  }

  /* ---------- Adjacency ----------
     Two regions are neighbours when they share an edge of floor tiles. A room
     with two gates has two different neighbours, so the search needs the real
     graph and not just "the next room over". */
  const regAdj = Array.from({ length: nRegions }, () => []);
  const regSeen = new Set();
  for (let y = 0; y < MAP.HEIGHT_TILES; y++)
    for (let x = 0; x < MAP.WIDTH_TILES; x++) {
      const a = regionOf[y * MAP.WIDTH_TILES + x];
      if (a < 0) continue;
      for (const [nx, ny] of [
        [x + 1, y],
        [x, y + 1],
      ]) {
        if (nx >= MAP.WIDTH_TILES || ny >= MAP.HEIGHT_TILES) continue;
        const b = regionOf[ny * MAP.WIDTH_TILES + nx];
        if (b < 0 || a === b) continue;
        const key = a < b ? a + ',' + b : b + ',' + a;
        if (regSeen.has(key)) continue;
        regSeen.add(key);
        regAdj[a].push(b);
        regAdj[b].push(a);
      }
    }

  return { regionOf, regionAdj: regAdj, regionCount: nActual };
}

// How much of a room's own light you can see through `hops` gates (see ROOM_LIGHT.SCOPE_FALLOFF).
export function scopeFor(hops) {
  if (hops < 0) return 0;
  return ROOM_LIGHT.SCOPE_FALLOFF[Math.min(hops, ROOM_LIGHT.SCOPE_FALLOFF.length - 1)];
}

/**
 * Reads one tile's region without allocating a closure. Called once per frame
   in scopeRoomLight, so a plain function keeps that call allocation-free.
 * @param {Int32Array} regionOf - one region id per tile.
 * @param {number} x - world position, in tiles.
 * @param {number} y
 * @returns {number} the region id at that tile, or -1 off the map.
 */
export function regionAt(regionOf, x, y) {
  const tx = Math.floor(x),
    ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= MAP.WIDTH_TILES || ty >= MAP.HEIGHT_TILES) return -1;
  return regionOf[ty * MAP.WIDTH_TILES + tx];
}
