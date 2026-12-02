import { genMaze } from './maze.js';
import { LEAK, MAP, TILE_TYPES, PLUMBER } from '../config/constants.js';
import { LEVELS, LEVELS_N } from '../config/levels.js';
import { NOTES } from '../config/notes.js';
import { hash2 } from '../util/hash.js';

/**
 * Generates a whole level from a seeded random function: the maze, the door,
 * the leaks, the ceiling lights, the batteries and the notes on the carpet. It
 * is a pure function of its inputs, so the same seed always gives the same
 * level. It needs no floor state (G), so the tests call it on its own.
 *
 * @param {Function} rng - seeded random function (0 to 1).
 * @param {number} [floorNum] - 0-based floor index; picks the row in LEVELS.
 * @returns {object} grid, rooms, spawn, exit (the door), leaks, fixtures,
 *   batteries, notes, spec (the LEVELS row) and rng.
 */
export function genLevel(rng, floorNum = 0) {
  const maze = genMaze(rng);
  const grid = maze.grid;
  const at = (x, y) => grid[y * MAP.WIDTH_TILES + x];
  const inB = (x, y) => x >= 0 && y >= 0 && x < MAP.WIDTH_TILES && y < MAP.HEIGHT_TILES;

  const INTERIOR = (x, y) => x > 0 && y > 0 && x < MAP.WIDTH_TILES - 1 && y < MAP.HEIGHT_TILES - 1;

  /* ---------- The door ----------
     One door, found from the spawn room. It is known from the first frame
     because the player walked in through it, so there is nothing to search
     for. The level is a journey (do the work, then walk back before the clock
     runs out), not a hunt for the exit. */

  // Which way the door opens
  // The bake paints exactly one wall face per wall tile — the south one — so a
  // door always faces SOUTH. That is a rendering contract, not a choice.

  /* A slot for the door is a wall tile with floor directly SOUTH of it. This is
     a rendering rule and not a style choice: the bake paints one wall face per
     wall tile, the south one, into the bottom of that wall tile. A door anywhere
     else would stand on a dark ceiling top with no lit wall behind it, and
     look like a frame painted on the floor. Touching floor on any side is not
     enough: a wall on the east side of a room touches floor but has no face. */
  const southFacing = (tx, ty) =>
    INTERIOR(tx, ty) &&
    at(tx, ty) === TILE_TYPES.WALL &&
    INTERIOR(tx, ty + 1) &&
    at(tx, ty + 1) === TILE_TYPES.FLOOR;

  /* Finds door slots for a room, trying wider searches until something fits:
       1. the ring of tiles just around the room
       2. any usable wall tile near this room (in a dense map the ring is often
          another room's floor)
       3. any usable wall tile on the map, nearest the room first, so the level
          stays winnable even if the room is walled in by other rooms */
  function wallSlotFor(r) {
    const ring = [];
    for (let x = r.rx; x < r.rx + r.rw; x++) {
      ring.push([x, r.ry - 1]);
      ring.push([x, r.ry + r.rh]);
    }
    for (let y = r.ry; y < r.ry + r.rh; y++) {
      ring.push([r.rx - 1, y]);
      ring.push([r.rx + r.rw, y]);
    }
    let cand = ring.filter(([tx, ty]) => southFacing(tx, ty));

    if (!cand.length) {
      const near = [];
      for (let y = r.ry - 1; y <= r.ry + r.rh; y++)
        for (let x = r.rx - 1; x <= r.rx + r.rw; x++) {
          if (southFacing(x, y)) near.push([x, y]);
        }
      cand = near;
    }
    if (!cand.length) {
      const any = [];
      for (let y = 1; y < MAP.HEIGHT_TILES - 1 && any.length < 4000; y++)
        for (let x = 1; x < MAP.WIDTH_TILES - 1; x++) {
          if (southFacing(x, y)) any.push([x, y]);
        }
      // Sorted before the slice, so the cap keeps the nearest USABLE tiles
      const cx = r.rx + r.rw / 2,
        cy = r.ry + r.rh / 2;
      any.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
      cand = any.slice(0, 60);
    }
    return cand;
  }

  const candidates = maze.rooms.filter((r) => r.rw >= 6 && r.rh >= 6);
  const pool = candidates.length >= 6 ? candidates : maze.rooms;
  const entryRoom = pool[0];
  // The spawn point. The leaks are placed relative to it, so it is worked out first.
  // It must be a floor tile: a level whose start is inside a wall is unwinnable.
  // The room centre is the first choice; if a partition or stub landed there the
  // search falls back to the nearest floor tile in the same room.
  const cx = entryRoom.rx + entryRoom.rw / 2;
  const cy = entryRoom.ry + entryRoom.rh / 2;
  let spawn = { x: cx, y: cy };
  if (!inB(cx | 0, cy | 0) || at(cx | 0, cy | 0) !== TILE_TYPES.FLOOR) {
    let best = null,
      bd = Infinity;
    for (let y = entryRoom.ry; y < entryRoom.ry + entryRoom.rh; y++)
      for (let x = entryRoom.rx; x < entryRoom.rx + entryRoom.rw; x++) {
        if (at(x, y) !== TILE_TYPES.FLOOR) continue;
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d < bd) {
          bd = d;
          best = { x: x + 0.5, y: y + 0.5 };
        }
      }
    spawn = best || spawn;
  }

  const exitTiles = [];
  {
    let cand = wallSlotFor(entryRoom);
    if (!cand.length) cand = wallSlotFor(maze.rooms[(rng() * maze.rooms.length) | 0] || entryRoom);
    if (cand.length) {
      const [bx, by] = cand[(rng() * cand.length) | 0];
      exitTiles.push({ x: bx, y: by, open: 0, facing: 'S' });
    }
  }
  /* A last resort that should never run on a 76x76 map, because every room has
     wall around it. It exists so the player never gets a level without a door.
     It scans the whole map for a tile that follows the same south-facing rule,
     and only if that fails too does it use a fixed tile. */
  if (!exitTiles.length) {
    let fb = null;
    outer: for (let y = 1; y < MAP.HEIGHT_TILES - 1 && !fb; y++)
      for (let x = 1; x < MAP.WIDTH_TILES - 1; x++)
        if (southFacing(x, y)) {
          fb = [x, y];
          break outer;
        }
    if (!fb) fb = [1, 1];
    exitTiles.push({ x: fb[0], y: fb[1], open: 0, facing: 'S' });
  }

  /* ---------- The leaks ----------
     Each leak is a single wall tile, as far from the spawn as the map allows. It
     must be a TILE_TYPES.WALL with walkable floor directly SOUTH of it (southFacing): the
     leak is painted on that wall's face, and the bake only paints the south face,
     so a leak anywhere else would hang on a dark ceiling top. If the farthest tile is unusable the search steps
     back toward the spawn, because an unreachable leak makes the level
     unwinnable and every repair is required.

     Farthest-first means the usual case is a real trek and the rare case is a
     shorter one. With several leaks, picks must be LEAK.GAP_TILES apart, so four leaks
     are four corners of the building and not four faces of one wall. */
  const faceTiles = [];
  for (let y = 1; y < MAP.HEIGHT_TILES - 1; y++)
    for (let x = 1; x < MAP.WIDTH_TILES - 1; x++) {
      if (!southFacing(x, y)) continue;
      faceTiles.push({ x, y, d: Math.hypot(x + 0.5 - spawn.x, y + 0.5 - spawn.y) });
    }
  faceTiles.sort((a, b) => b.d - a.d);

  const standSpot = (c) => {
    /* Finds the standing spot: the floor tile beside the leak where the player
       can physically stand. The player stands on the CENTRE of that tile. (An
       earlier version nudged the spot flush against the wall, which is where the
       collision circle already stops the player, so every candidate counted as
       "inside" and every level used the fallback.) How close counts as "at the
       pipe" is LEAK.REPAIR_REACH_TILES's job, not this function's.

       It checks the local grid and not blocked(), because G does not exist yet
       while the level is being built. */
    for (const [nx, ny] of [[c.x, c.y + 1]]) {
      // the leak is on the south face, so the spot is the tile below
      if (!inB(nx, ny) || at(nx, ny) !== TILE_TYPES.FLOOR) continue;
      const px = nx + 0.5,
        py = ny + 0.5;
      let inside = false;
      for (
        let ty = Math.floor(py - PLUMBER.RADIUS_TILES);
        ty <= Math.floor(py + PLUMBER.RADIUS_TILES) && !inside;
        ty++
      )
        for (
          let tx = Math.floor(px - PLUMBER.RADIUS_TILES);
          tx <= Math.floor(px + PLUMBER.RADIUS_TILES);
          tx++
        ) {
          if (!inB(tx, ty) || at(tx, ty) !== TILE_TYPES.WALL) continue;
          const cx = px < tx ? tx : px > tx + 1 ? tx + 1 : px;
          const cy = py < ty ? ty : py > ty + 1 ? ty + 1 : py;
          if ((px - cx) ** 2 + (py - cy) ** 2 < PLUMBER.RADIUS_TILES * PLUMBER.RADIUS_TILES) {
            inside = true;
            break;
          }
        }
      if (inside) continue;
      return { x: nx, y: ny };
    }
    return null;
  };
  // The room a standing spot is in, for the battery guarantee below. A leak is a wall tile and belongs to no room, but the floor beside it does.
  const roomAt = (tx, ty) =>
    maze.rooms.find((r) => tx >= r.rx && tx < r.rx + r.rw && ty >= r.ry && ty < r.ry + r.rh) ||
    null;

  // How many leaks this level has is fixed by the level, not by difficulty (see LEVELS).
  const spec = LEVELS[Math.min(floorNum, LEVELS_N - 1)];
  const want = spec.leaks;
  const leaks = [];
  const reach = LEAK.FAR_DISTANCE_TILES[Math.min(want, LEAK.FAR_DISTANCE_TILES.length) - 1];
  const capped = faceTiles.filter((c) => c.d <= reach);
  const shortlist = capped.length ? capped : faceTiles;
  /* Scan the shortlist (farthest first). The first pick that keeps the required
     gap wins. If that does not find enough leaks, the gap is relaxed twice.

     The gap is measured between STANDING SPOTS, not wall tiles. Two leaks three
     wall tiles apart can have standing spots 1.0 apart, which is inside
     LEAK.REPAIR_REACH_TILES, and then one five-second hold would seal both leaks. Each leak
     must need its own repair. */
  for (let gap of [LEAK.GAP_TILES, Math.max(4, LEAK.GAP_TILES >> 1), 0]) {
    for (const c of shortlist) {
      if (leaks.length >= want) break;
      const spot = standSpot(c);
      if (!spot) continue;
      if (
        leaks.some((L) => Math.hypot(L.sx - spot.x, L.sy - spot.y) < gap + LEAK.REPAIR_REACH_TILES)
      )
        continue;
      const L = { x: c.x, y: c.y, sx: spot.x, sy: spot.y, fixed: false, repair: 0, fixedAt: 0 };
      L.room = roomAt(spot.x, spot.y);
      leaks.push(L);
    }
    if (leaks.length >= want) break;
  }
  /* Should never run on a map this size, since there are always interior walls.
     It exists so a mandatory objective never fails softly. */
  while (leaks.length < want) {
    const L = { x: 1, y: 1, sx: 1, sy: 1, fixed: false, repair: 0, fixedAt: 0 };
    L.room = entryRoom;
    leaks.push(L);
  }

  /* Picks a floor tile inside a room. Rooms contain wall stubs, so a random pick
     can land inside a wall and is checked. `away` and `minD` keep a pickup away
     from a point (the spawn, or a leak), so a battery is never handed over for free. */
  const floorTileIn = (r, inset = 1, away = null, minD = 0) => {
    const w = r.rw - 2 * inset,
      h = r.rh - 2 * inset;
    if (w > 0 && h > 0) {
      for (let i = 0; i < 16; i++) {
        const tx = r.rx + inset + Math.floor(rng() * w);
        const ty = r.ry + inset + Math.floor(rng() * h);
        if (maze.grid[ty * MAP.WIDTH_TILES + tx] !== TILE_TYPES.FLOOR) continue;
        if (away && Math.hypot(tx + 0.5 - away.x, ty + 0.5 - away.y) < minD) continue;
        return { x: tx, y: ty };
      }
    }
    /* The fallback is the room's centre. For the spawn room that is the spawn
       itself, so the pickup would be collected on the first frame. Placing no
       battery is better than placing one on the player's head. */
    const fb = { x: r.rx + (r.rw >> 1), y: r.ry + (r.rh >> 1) };
    if (away && Math.hypot(fb.x + 0.5 - away.x, fb.y + 0.5 - away.y) < minD) return null;
    return fb;
  };

  /* ---------- Ceiling lights ----------
     About 18% of rooms have no light, and large rooms sometimes get two. */
  const fixtures = [];
  for (const r of maze.rooms) {
    if (r.rw < 4 || r.rh < 4) continue;
    if (rng() < 0.18) continue;
    const n = r.rw * r.rh > 260 && rng() < 0.4 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      // The light's radius follows the room size, so no room is left as a black hole
      const rad = Math.max(9, Math.min(19, Math.hypot(r.rw, r.rh) * 0.62));
      const sp = floorTileIn(r);
      fixtures.push({
        x: sp.x + 0.5,
        y: sp.y + 0.5,
        r: rad * (0.85 + rng() * 0.3),
        i: 0.85 + rng() * 0.2,
        /* The flicker rate comes from a hash of the light's own tile and not from
           the global random generator. It is a property of that light, the same
           every time the level is built. Using Math.random() here made it the one
           part of the level that a seed could not reproduce. The hash draws
           nothing from rng, so the layout is unchanged. */
        flicker: rng() < 0.16 ? 0.5 + hash2(Math.floor(sp.x * 7), Math.floor(sp.y * 13)) * 2.4 : 0,
        phase: rng() * Math.PI * 2,
      });
    }
  }

  /* ---------- Batteries ----------
     Guaranteed: one in the door's room, and one in the room each leak's standing
     spot is in. */
  const batteries = [];
  const litRooms = maze.rooms.filter((r) =>
    fixtures.some((f) => f.x >= r.rx && f.x <= r.rx + r.rw && f.y >= r.ry && f.y <= r.ry + r.rh)
  );
  const battRooms = new Set();
  for (const b of [
    { room: entryRoom, away: spawn, d: 3 },
    ...leaks.map((L) => ({ room: L.room, away: { x: L.sx + 0.5, y: L.sy + 0.5 }, d: 1.5 })),
  ]) {
    const r = b.room;
    if (!r || r.rw < 5 || r.rh < 5) continue;
    // One per room: two leaks can share a room, and two stacked batteries look like a bug.
    if (battRooms.has(r)) continue;
    battRooms.add(r);
    // Never within reach of the spawn or of the leak's own standing spot: that would be battery you did not have to walk for.
    const sp = floorTileIn(r, 1, b.away, b.d);
    if (!sp) continue;
    batteries.push({ x: sp.x + 0.5, y: sp.y + 0.5, taken: false });
  }
  // Extra batteries scattered around, more on later floors. Most go in lit rooms.
  for (let i = 0; i < 6 + floorNum * 2; i++) {
    const src = rng() < 0.6 && litRooms.length ? litRooms : maze.rooms;
    const r = src[(rng() * src.length) | 0];
    if (!r || r.rw < 4 || r.rh < 4) continue;
    // They respect the spawn exclusion too, so none is handed over for walking through the door.
    const sp = floorTileIn(r, 1, spawn, 3);
    if (!sp) continue;
    batteries.push({ x: sp.x + 0.5, y: sp.y + 0.5, taken: false });
  }

  /* ---------- Notes on the carpet ----------
     Short scrawled messages (see config/notes.js), read by the lore ticker. */
  const notes = [];
  for (let i = 0; i < 9 + floorNum * 2; i++) {
    const r = maze.rooms[(rng() * maze.rooms.length) | 0];
    if (!r || r.rw < 5 || r.rh < 5) continue;
    const sp = floorTileIn(r);
    notes.push({
      x: sp.x + 0.5,
      y: sp.y + 0.5,
      text: NOTES[(rng() * NOTES.length) | 0],
      seen: false,
    });
  }

  return {
    grid,
    rooms: maze.rooms,
    spawn,
    exit: exitTiles,
    leaks,
    fixtures,
    batteries,
    notes,
    spec,
  };
}
