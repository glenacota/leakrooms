/* ============================================================
   TILE_TYPES.FLOOR RIPPLES AND GLOW
   The noise indicator. It has two parts, both centred on the plumber's feet
   and both travelling with them, so nothing is left behind on the floor.

   The glow is a soft ring of light around the body. It grows and brightens with
   the noise level, flashes a little as each ripple leaves, and shifts from
   yellow to red as the noise passes NOISE.LOUD. Its middle is clear, so it never
   washes out the plumber's suit.

   The ripples are rings that spread out from the glow every 0.5 to 0.65 s. Size
   and speed follow the noise level, so a wade, a walk and a sprint look
   different with no words. A ring that grows past 1.5 tiles turns red, because
   that is the range that wakes sleepers and starts hunts. Nothing marks that
   radius on screen: the colour change is the signal.

   Render-only. It reads G.selfNoise and the plumber's drawn position and writes
   nothing back to the simulation. It is drawn after post() (see render.js), so
   the light bake, the radar tint and the CRT never touch it, and it reads in
   the dark. Rings are cleared on every new floor.
   ============================================================ */

import { G } from '../../sim/state.js';
import { simAlpha } from './actors.js';
import { ctx, SCALE } from '../canvas.js';
import { MAP, NOISE } from '../../config/constants.js';
import { on, EVENT } from '../../util/events.js';
import { drawNoiseGlow, drawNoiseRipple } from '../noise-visuals.js';
import {
  glowAlpha,
  glowKick,
  glowRadius,
  glowRgb,
  glowStops,
  isRedRing,
  ringAlpha,
  ringLife,
  ringRadius,
  spawnGap,
} from '../ripple-math.js';

export {
  GLOW_HOLE,
  RADIUS_AT_LOUD,
  glowAlpha,
  glowKick,
  glowRadius,
  glowRgb,
  glowStops,
  isRedRing,
  maxRadius,
  ringAlpha,
  ringLife,
  ringRadius,
  spawnGap,
} from '../ripple-math.js';

/* Below this noise nothing is drawn or spawned. Same gate as the old ring, so
   the HUD appears at the same moments it always did. */
export const NOISE_FLOOR = 0.02;

/* Hard cap on live rings. Only a few are ever alive at once (a ring lives
   about a second), so this only matters if the timer is ever wrong. */
export const MAX_RINGS = 24;

/* Seconds for the glow to fade in and out. Quick in, so it is there when the
   sound is; slower out, so it does not flicker between footsteps. */
const FADE_IN = 0.15;
const FADE_OUT = 0.4;

/* The glow follows the noise level through this ease, in seconds, so the 60 Hz
   simulation values do not make it flicker. */
const LEVEL_EASE = 0.1;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* Moves the presence value toward its target at the fade speed. */
function fade(a, on, dt) {
  return on ? Math.min(1, a + dt / FADE_IN) : Math.max(0, a - dt / FADE_OUT);
}

/* The live rings and the timer state. Render-only. */
const rings = Array.from({ length: MAX_RINGS }, () => ({ n: 0, age: 0 }));
const ringOrder = new Uint8Array(MAX_RINGS);
const freeRingSlots = new Uint8Array(MAX_RINGS);
let ringHead = 0;
let ringCount = 0;
let freeRingCount = MAX_RINGS;
let gapT = 0;
let presence = 0;
let level = 0; // the eased noise level, 0 to 1

for (let i = 0; i < MAX_RINGS; i++) freeRingSlots[i] = MAX_RINGS - 1 - i;

function ringIndexAt(offset) {
  return ringOrder[(ringHead + offset) % MAX_RINGS];
}

function removeRingAt(offset) {
  const slot = ringIndexAt(offset);
  if (offset === 0) ringHead = (ringHead + 1) % MAX_RINGS;
  else {
    for (let i = offset; i < ringCount - 1; i++)
      ringOrder[(ringHead + i) % MAX_RINGS] = ringIndexAt(i + 1);
  }
  ringCount--;
  freeRingSlots[freeRingCount++] = slot;
}

function addRing(noise) {
  let slot;
  if (ringCount === MAX_RINGS) {
    slot = ringIndexAt(0);
    ringHead = (ringHead + 1) % MAX_RINGS;
  } else {
    slot = freeRingSlots[--freeRingCount];
    ringCount++;
  }
  const ring = rings[slot];
  ring.n = noise;
  ring.age = 0;
  ringOrder[(ringHead + ringCount - 1) % MAX_RINGS] = slot;
}

/* How many rings are alive. The tests read this; nothing in the game does. */
export function liveRingCount() {
  return ringCount;
}

/* Forgets every ring. Called when a new floor is built, so the old floor's
   trail never shows up over the new one. */
export function resetRipples() {
  ringHead = 0;
  ringCount = 0;
  freeRingCount = MAX_RINGS;
  for (let i = 0; i < MAX_RINGS; i++) freeRingSlots[i] = MAX_RINGS - 1 - i;
  gapT = 0;
  presence = 0;
  level = 0;
}
on(EVENT.floorBuilt, resetRipples);

/* Draws the glow around the plumber at (x, y), in world pixels. */
function glow(x, y) {
  const R = glowRadius(level) * MAP.TILE_SIZE_PX;
  const [r, g, b] = glowRgb(level * NOISE.FULL_SCALE);
  const kick = glowKick(gapT);
  drawNoiseGlow(
    ctx,
    x,
    y,
    R,
    [r, g, b],
    presence * glowAlpha(level, kick),
    glowStops(glowRadius(level))
  );
}

/* Draws one ring around the plumber at (x, y): a dark outline under a coloured
   stroke, so it reads on carpet and on the dark. The ring is centred on the
   plumber as they are now, not where the ring was made. */
function drawRing(r, x, y) {
  const radius = ringRadius(r.n, r.age);
  drawNoiseRipple(
    ctx,
    x,
    y,
    radius * MAP.TILE_SIZE_PX,
    ringAlpha(r.n, r.age),
    r.age,
    ringLife(r.n),
    isRedRing(radius)
  );
}

/**
 * Spawns, ages and draws the glow and the floor ripples. Called once per frame
 * from render(), inside the frame, after post() and before the battery ring.
 *
 * @param {object} rc - the render frame context.
 */
export function ripples(rc) {
  const { p } = rc;
  if (!p) return;

  const noise = G.selfNoise || 0;
  const dt = rc.dt;
  presence = fade(presence, noise > NOISE_FLOOR, dt);
  level += (clamp(noise / NOISE.FULL_SCALE, 0, 1) - level) * (1 - Math.exp(-dt / LEVEL_EASE));

  /* The same smoothed position the battery ring uses, so the glow and rings sit
     under the figure you see and not one tick behind it. */
  const px = p.px + (p.x - p.px) * simAlpha;
  const py = p.py + (p.y - p.py) * simAlpha;

  if (noise > NOISE_FLOOR) {
    gapT += dt;
    if (gapT >= spawnGap(noise)) {
      gapT = 0;
      addRing(noise);
    }
  } else {
    /* Silent: the next noise spawns a ring on its first frame. */
    gapT = spawnGap(0);
  }

  for (let i = 0; i < ringCount; i++) rings[ringIndexAt(i)].age += dt;
  for (let i = ringCount - 1; i >= 0; i--) {
    const r = rings[ringIndexAt(i)];
    if (r.age >= ringLife(r.n)) removeRingAt(i);
  }

  if (presence <= 0 && ringCount === 0) return;

  ctx.save();
  /* The pass runs after post(), which leaves the context in device space, so
     the world transform is set up here, and only when something is drawn. */
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.translate(rc.tx, rc.ty);
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineCap = 'round';
  if (presence > 0) glow(px * MAP.TILE_SIZE_PX, py * MAP.TILE_SIZE_PX);
  for (let i = 0; i < ringCount; i++)
    drawRing(rings[ringIndexAt(i)], px * MAP.TILE_SIZE_PX, py * MAP.TILE_SIZE_PX);
  ctx.restore();
}
