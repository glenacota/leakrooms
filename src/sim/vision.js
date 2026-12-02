/* ============================================================
   WHAT THE CHARACTER CAN SEE
   The bake (see lightmap.js) says how bright a tile is under its own lights.
   This file decides which of those tiles the plumber can see right now.

   There is one mask, built in one place (combineMask):
     radar on    everything
     radar off   room scope x distance fade x cone of vision

   The three terms are:
     scope     the room you are in, plus rooms you can look into through gates.
               A BFS over REGIONS (not tiles) decides it, because the far side
               of a 2-tile-wide gate is closer in tiles than the far corner of
               your own room. Region distance is what makes "your room" mean a room.
     distance  fades rooms that are not your own (never your own room)
     cone      a 200 degree fan of rays from the eye, stopped by walls

   The mask can only remove light that the bake provides, never add it.
   ============================================================ */

import { MAP, RADAR, RENDER, ROOM_LIGHT, TILE_TYPES, VISION } from '../config/constants.js';
import { scopeFor, regionAt } from './regions.js';
import { wallNeighbourMax } from './walls.js';
import { emit, EVENT } from '../util/events.js';

/**
 * Vision state bundle passed by reference.
 * @typedef {{
 *   grid: Uint8Array,
 *   wallIdx: Int32Array,
 *   regionOf: Int32Array,
 *   regionAdj: number[][],
 *   regionCount: number,
 *   visArr: Float32Array,
 *   visFrom: Float32Array,
 *   visTgt: Float32Array,
 *   visScratch: Float32Array,
 *   maskArr: Float32Array,
 *   maskTgt: Float32Array,
 *   coneArr: Float32Array,
 *   visRegion: number,
 *   visStep: number,
 *   visFadeT: number,
 *   coneX: number,
 *   coneY: number,
 *   coneFace: number,
 *   coneRadar: boolean|null,
 *   scopeDirty: boolean
 * }} VisionState
 */

/**
 * Plumber state for vision.
 * @typedef {{x:number, y:number, face:number, radar:boolean}} VisionPlumberState
 */

/* Rewriting the visibility image on every frame wastes a full pass while the
   mask is still easing. Easing continues every step so edges stay smooth;
   only the canvas upload is rate-limited. */
const MASK_UPLOAD_EVERY = 4;
let maskUploadThrottle = 0;

/* How visible a ceiling light is: the mask value of the tile it hangs over.
   It reads the current mask, so a light fades in smoothly as you turn and does
   not jump to full brightness. */
export function fixtureVis(f, visionState) {
  const tx = Math.floor(f.x),
    ty = Math.floor(f.y);
  if (tx < 0 || ty < 0 || tx >= MAP.WIDTH_TILES || ty >= MAP.HEIGHT_TILES) return 0;
  return visionState.maskArr[ty * MAP.WIDTH_TILES + tx];
}

/**
 * Casts a fan of rays and marks the tiles they see in `out`.
 * Each ray stops at the first wall. `gain` scales the result, and `fall` is how
 * much brightness is lost at maximum range (0 for none). The cone passes 0: it
 * is only about angles and walls, and brightness falloff is a separate step.
 *
 * Each ray walks the grid one tile at a time (the Amanatides-Woo method).
 *
 * @param {Float32Array} out - one value per tile; the best value seen is kept.
 * @param {number} ox - eye position, in tiles.
 * @param {number} oy
 * @param {number} facing - direction of the middle ray, in radians.
 * @param {number} halfAngle - half the width of the fan, in radians.
 * @param {number} range - how far a ray goes, in tiles.
 * @param {number} rays - how many rays make up the fan.
 * @param {number} gain
 * @param {number} fall
 * @param {Uint8Array} grid
 */
export function castFan(out, ox, oy, facing, halfAngle, range, rays, gain, fall, grid) {
  for (let r = 0; r < rays; r++) {
    const a = facing - halfAngle + (rays === 1 ? 0 : (r / (rays - 1)) * halfAngle * 2);
    const dx = Math.cos(a),
      dy = Math.sin(a);
    let ix = Math.floor(ox),
      iy = Math.floor(oy);
    if (ix < 0 || iy < 0 || ix >= MAP.WIDTH_TILES || iy >= MAP.HEIGHT_TILES) continue;
    if (grid[iy * MAP.WIDTH_TILES + ix] === TILE_TYPES.WALL) continue; // eye inside a wall: see nothing
    const stepX = dx > 0 ? 1 : -1,
      stepY = dy > 0 ? 1 : -1;
    const invX = dx !== 0 ? 1 / Math.abs(dx) : Infinity;
    const invY = dy !== 0 ? 1 / Math.abs(dy) : Infinity;
    let tMaxX = dx !== 0 ? (dx > 0 ? ix + 1 - ox : ox - ix) * invX : Infinity;
    let tMaxY = dy !== 0 ? (dy > 0 ? iy + 1 - oy : oy - iy) * invY : Infinity;
    const tDeltaX = invX,
      tDeltaY = invY;
    let t = 0;
    while (t <= range) {
      if (ix < 0 || iy < 0 || ix >= MAP.WIDTH_TILES || iy >= MAP.HEIGHT_TILES) break;
      const i = iy * MAP.WIDTH_TILES + ix;
      if (grid[i] === TILE_TYPES.WALL) break; // the wall blocks the ray
      /* Only mark a tile if the ray passes near its CENTRE (within VISION.MID_TILE_FRACTION),
         not when it just clips a corner. Otherwise you could see a sliver of
         floor around the far side of a wall corner, which is geometrically
         behind the wall. "Visible" means there is a clear line to the middle of
         the tile. */
      const cx = ix + 0.5 - ox,
        cy = iy + 0.5 - oy;
      const tc = cx * dx + cy * dy; // closest approach along the ray
      if (tc >= 0 && tc <= range) {
        const miss2 = cx * cx + cy * cy - tc * tc; // the ray direction has length 1, so this is the squared miss distance
        if (miss2 <= VISION.MID_TILE_FRACTION * VISION.MID_TILE_FRACTION) {
          const v = gain * (1 - fall * Math.min(1, tc / range));
          if (v > out[i]) out[i] = v;
        }
      }
      /* The ray passes exactly through a tile corner. Step both axes, but stop
         if both tiles beside the corner are solid, so a ray cannot slip through
         the diagonal gap between two wall stubs. */
      if (Math.abs(tMaxX - tMaxY) < 1e-9) {
        const ax = ix + stepX,
          ay = iy;
        const bx = ix,
          by = iy + stepY;
        const sa =
          ax < 0 ||
          ay < 0 ||
          ax >= MAP.WIDTH_TILES ||
          ay >= MAP.HEIGHT_TILES ||
          grid[ay * MAP.WIDTH_TILES + ax] === TILE_TYPES.WALL;
        const sb =
          bx < 0 ||
          by < 0 ||
          bx >= MAP.WIDTH_TILES ||
          by >= MAP.HEIGHT_TILES ||
          grid[by * MAP.WIDTH_TILES + bx] === TILE_TYPES.WALL;
        if (sa && sb) break;
        t = tMaxX;
        tMaxX += tDeltaX;
        tMaxY += tDeltaY;
        ix = ax;
        iy = ay;
      } else if (tMaxX < tMaxY) {
        t = tMaxX;
        tMaxX += tDeltaX;
        ix += stepX;
      } else {
        t = tMaxY;
        tMaxY += tDeltaY;
        iy += stepY;
      }
    }
  }
}

/**
 * Rebuilds the cone of vision (visionState.coneArr) and folds everything into the target
 * mask. It only does the work when the plumber's pose changed (position, facing
 * or radar), so standing still costs nothing.
 *
 * The pose test uses the exact position and not the tile. When it used the
 * tile, the vision boundary jumped a whole tile at a time and the world
 * flickered at each tile boundary. Retracing on any movement costs the same
 * per frame and the edge follows you smoothly.
 *
 * @param {VisionState} visionState
 * @param {VisionPlumberState} plumber
 * @param {boolean} radar
 * @param {boolean} [force] - retrace even if nothing moved.
 * @returns {boolean} true if the cone was rebuilt.
 */
export function traceViewCone(visionState, plumber, radar, force) {
  const tx = Math.floor(plumber.x),
    ty = Math.floor(plumber.y);
  // Retrace only when the plumber crosses a tile boundary, turns, or toggles
  // the radar. Within a tile the mask target is unchanged, and smoothMask()
  // eases any target change over a few steps instead of flickering.
  if (
    !force &&
    tx === visionState.coneX &&
    ty === visionState.coneY &&
    plumber.face === visionState.coneFace &&
    radar === visionState.coneRadar
  )
    return false;
  visionState.coneX = tx;
  visionState.coneY = ty;
  visionState.coneFace = plumber.face;
  visionState.coneRadar = radar;

  visionState.coneArr.fill(0);

  const ex = plumber.x + Math.cos(plumber.face) * RADAR.HAND_OFF_TILES;
  const ey = plumber.y + Math.sin(plumber.face) * RADAR.HAND_OFF_TILES;

  /* The cone has no distance falloff. It is only about angle and walls: within
     100 degrees of where you face, until a wall. What you can see is bright and
     what you cannot is black. */
  castFan(
    visionState.coneArr,
    ex,
    ey,
    plumber.face,
    VISION.HALF_RADIANS,
    VISION.RANGE_TILES,
    VISION.RAYS,
    1,
    0,
    visionState.grid
  );

  // Always see the tile under the plumber, or backing into a corner (where every ray exits early) would draw the figure in a black hole.
  if (tx >= 0 && ty >= 0 && tx < MAP.WIDTH_TILES && ty < MAP.HEIGHT_TILES)
    visionState.coneArr[ty * MAP.WIDTH_TILES + tx] = 1;

  /* Walls take the brightest neighbouring floor value, with no dimming.
     Walking wallIdx avoids scanning the whole map. */
  const cone = visionState.coneArr,
    widx = visionState.wallIdx;
  for (let k = 0; k < widx.length; k++) {
    const i = widx[k];
    cone[i] = Math.max(cone[i], wallNeighbourMax(visionState.grid, cone, i));
  }

  combineMask(visionState, plumber, radar);
  return true;
}

/**
 * Combines scope, distance fade and cone into the target mask (visionState.maskTgt).
 * This is separate from traceViewCone because it also has to run when only the
 * room scope changed (during the crossfade) and the cone did not.
 *
 * The radar short-circuits it: sweeping lights the whole floor. That is handled
 * here and not at draw time, so "what can the plumber see" is decided in one
 * place.
 *
 * The distance fade is skipped for the plumber's own region (scope 1.0), so the
 * room you stand in is evenly bright wherever you are in it.
 *
 * It loops row by row and carries x and y along, instead of recovering them
 * from the index with a divide and a modulo. This runs 5776 times per frame
 * while moving, and that division was most of its cost. The tests read the
 * result directly, so the output must not change.
 *
 * @param {VisionState} visionState
 * @param {VisionPlumberState} plumber
 * @param {boolean} radar
 */
export function combineMask(visionState, plumber, radar) {
  const px2 = plumber.x,
    py2 = plumber.y;
  const vis = visionState.visArr,
    cone = visionState.coneArr,
    tgt = visionState.maskTgt;
  const fadeSpan = ROOM_LIGHT.VIEW_FADE_FAR_TILES - ROOM_LIGHT.VIEW_FADE_NEAR_TILES;
  let i = 0;
  for (let y = 0; y < MAP.HEIGHT_TILES; y++) {
    const cy = y + 0.5 - py2;
    for (let x = 0; x < MAP.WIDTH_TILES; x++, i++) {
      const sc = vis[i],
        cn = cone[i];
      let v = 0;
      if (sc > 0 && cn > 0) {
        if (sc >= 0.999) {
          v = cn; // your own room: no falloff
        } else {
          const dx = x + 0.5 - px2,
            dy = cy;
          const d = Math.sqrt(dx * dx + dy * dy);
          const f =
            d <= ROOM_LIGHT.VIEW_FADE_NEAR_TILES
              ? 1
              : d >= ROOM_LIGHT.VIEW_FADE_FAR_TILES
                ? 0
                : (ROOM_LIGHT.VIEW_FADE_FAR_TILES - d) / fadeSpan;
          v = sc * f * cn;
        }
      }
      tgt[i] = v;
    }
  }
  /* Radar: keep the normally visible part fully lit; only the dark part becomes 15% transparent. */
  if (radar) {
    const tgt = visionState.maskTgt;
    for (let i = 0; i < tgt.length; i++) if (tgt[i] < 0.5) tgt[i] = 0.15;
  }
}

/**
 * Works out which rooms are visible from the room the plumber is in, and starts
 * a crossfade toward that. `instant` skips the fade (floor start, retry).
 *
 * @param {VisionState} visionState
 * @param {VisionPlumberState} plumber
 * @param {boolean} radar
 * @param {boolean} instant - jump straight to the new scope.
 * @returns {boolean} true if the room changed.
 */
export function scopeRoomLight(visionState, plumber, radar, instant) {
  const here = regionAt(visionState.regionOf, plumber.x, plumber.y);
  if (here === visionState.visRegion && !instant) return false;

  // Remember the current field so the change fades instead of popping.
  visionState.visFrom.set(visionState.visArr);
  visionState.visRegion = here;
  visionState.visFadeT = instant ? 1 : 0;
  visionState.visStep = instant ? RENDER.LIGHT_FADE_STEPS : 0;

  if (here < 0) {
    // Off the map (only possible in a broken state): everything dark, since there is nothing to borrow light from.
    visionState.visTgt.fill(ROOM_LIGHT.DARK_LEVEL);
  } else {
    // BFS over the region graph: how many gates away is each region?
    // regionAdj.length is the pre-merge region id space; regionCount is the
    // distinct count after merging. The array must cover every possible id,
    // not just the dense count, because region ids are not renumbered.
    const hops = new Int32Array(visionState.regionAdj.length).fill(-1);
    const q = [here];
    hops[here] = 0;
    for (let h = 0; h < q.length; h++) {
      const r = q[h];
      for (const nb of visionState.regionAdj[r])
        if (hops[nb] < 0) {
          hops[nb] = hops[r] + 1;
          q.push(nb);
        }
    }
    for (let i = 0; i < visionState.regionOf.length; i++) {
      const r = visionState.regionOf[i];
      visionState.visTgt[i] = r < 0 ? -1 : scopeFor(hops[r] < 0 ? 99 : hops[r]);
    }
    /* Solid rock has no region. Scoping by region alone would make every
       partition as dark as ROOM_LIGHT.DARK_LEVEL, including the wall you are leaning on,
       which would look like a black hole in a lit room. So walls take the
       brightest scope of the floor beside them, the same way the bake lights
       them. A wall with no lit neighbour stays dark, which is correct. */
    const src = visionState.visScratch;
    src.set(visionState.visTgt);
    for (let y = 0; y < MAP.HEIGHT_TILES; y++)
      for (let x = 0; x < MAP.WIDTH_TILES; x++) {
        const i = y * MAP.WIDTH_TILES + x;
        if (src[i] >= 0) continue;
        let m = ROOM_LIGHT.DARK_LEVEL;
        if (x + 1 < MAP.WIDTH_TILES && src[i + 1] >= 0) m = Math.max(m, src[i + 1]);
        if (x > 0 && src[i - 1] >= 0) m = Math.max(m, src[i - 1]);
        if (y + 1 < MAP.HEIGHT_TILES && src[i + MAP.WIDTH_TILES] >= 0)
          m = Math.max(m, src[i + MAP.WIDTH_TILES]);
        if (y > 0 && src[i - MAP.WIDTH_TILES] >= 0) m = Math.max(m, src[i - MAP.WIDTH_TILES]);
        visionState.visTgt[i] = m;
      }
  }
  if (instant) {
    visionState.visArr.set(visionState.visTgt);
    snapMask(visionState, plumber, radar);
  }
  return true;
}

/* Moves the room crossfade forward. It is done in RENDER.LIGHT_FADE_STEPS steps over
   RENDER.LIGHT_FADE_SECONDS seconds, so a room change costs ten repacks and not one per frame. */
export function fadeRoomLight(visionState, dt) {
  if (visionState.visStep >= RENDER.LIGHT_FADE_STEPS) return;
  visionState.visFadeT = Math.min(1, visionState.visFadeT + dt / RENDER.LIGHT_FADE_SECONDS);
  const step = Math.max(
    visionState.visStep,
    Math.ceil(visionState.visFadeT * RENDER.LIGHT_FADE_STEPS)
  );
  if (step !== visionState.visStep) {
    visionState.visStep = step;
    const k = step / RENDER.LIGHT_FADE_STEPS;
    const { visArr, visFrom, visTgt } = visionState;
    for (let i = 0; i < visArr.length; i++) visArr[i] = visFrom[i] + (visTgt[i] - visFrom[i]) * k;
    // The mask includes the room scope, so it has to be recombined, but only on fade steps and not every frame.
    visionState.scopeDirty = true;
  }
}

/**
 * Eases the drawn mask toward the freshly calculated one (visionState.maskTgt).
 * The mask is per tile, so tiles enter and leave the cone one at a time as you
 * walk and the edge of vision would flicker. Approaching the target gradually
 * turns that flicker into a sliding edge. ROOM_LIGHT.MASK_TAU_SECONDS is much shorter than
 * RENDER.LIGHT_FADE_SECONDS: this only smooths per-frame noise, while the room crossfade is a
 * deliberate 0.3 s animation of its own.
 *
 * @param {VisionState} visionState
 * @param {number} dt - seconds since the last step.
 * @returns {boolean} true if the mask moved enough to be worth re-uploading.
 */
export function smoothMask(visionState, dt) {
  const k = 1 - Math.exp(-dt / ROOM_LIGHT.MASK_TAU_SECONDS);
  const { maskArr, maskTgt } = visionState;
  let moved = false;
  for (let i = 0; i < maskArr.length; i++) {
    const d = maskTgt[i] - maskArr[i];
    if (d > 0.0025 || d < -0.0025) {
      maskArr[i] += d * k;
      moved = true;
    } else if (d !== 0) {
      maskArr[i] = maskTgt[i];
      moved = true;
    }
  }
  if (moved) {
    if (maskUploadThrottle <= 0) {
      emit(EVENT.maskChanged);
      maskUploadThrottle = MASK_UPLOAD_EVERY;
    } else {
      maskUploadThrottle--;
    }
  }
  return moved;
}

/* Skips the easing and jumps to the settled mask. Used at floor start, on a
   retry, and by the tests, which need the final value and not one 55 ms behind. */
export function snapMask(visionState, plumber, radar) {
  traceViewCone(visionState, plumber, radar, true);
  visionState.maskArr.set(visionState.maskTgt);
  emit(EVENT.maskChanged);
  maskUploadThrottle = 0;
}
