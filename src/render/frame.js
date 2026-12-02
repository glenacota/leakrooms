/* ============================================================
   FRAME
   Builds one render frame context `rc` per frame.
   Owns the camera, the viewport tile range, and the world-device mapping.
   render.js calls this once per frame and sequences the passes.
   ============================================================ */

import { MAP } from '../config/constants.js';
import { G } from '../sim/state.js';
import { cvs, DPR, SCALE } from './canvas.js';
import { catchPresenting, catchProgress } from '../util/catch-presentation.js';
import { SETTINGS } from '../settings/store.js';
import { on, EVENT } from '../util/events.js';

export const cam = { x: 0, y: 0, jx: 0, jy: 0 };

const NO_SHAKE = Object.freeze({ x: 0, y: 0 });
const SHAKE_CUES = Object.freeze({
  loud: { duration: 120, amplitude: 10 },
  seal: { duration: 240, amplitude: 20 },
  door: { duration: 100, amplitude: 10 },
});
let pendingShake = null;
let activeShake = null;
let activeShakeStart = 0;
let activeShakeAngle = 0;

on(EVENT.cameraShake, (cue) => {
  const next = SHAKE_CUES[cue];
  if (next && (!pendingShake || next.amplitude >= SHAKE_CUES[pendingShake].amplitude))
    pendingShake = cue;
});

/* One value per frame. The wall-clock dt is clamped against a tab returning
   from the background; the eased dt drives camera smoothing. Both are exposed
   on rc. */
let prevT = null;
let prevTRaw = null;
let dt = 0;

/**
 * Build one frame context.
 *
 * @param {number} t - the browser's frame timestamp in milliseconds.
 * @returns {object} rc - { t, dt, tx, ty, dx, dy, x0, y0, x1, y1, vw, vh, T, w2sx, w2sy, p }
 */
export function buildFrame(t) {
  const p = G.plumber;

  /* The camera eases toward the player with a time constant against the wall
     clock, so it feels the same at any frame rate. */
  const eased = Math.max(0.001, Math.min(0.1, (t - (prevT || t - 16)) / 1000));
  prevT = t;
  dt = Math.min(0.25, Math.max(0, (t - (prevTRaw ?? t - 16)) / 1000));
  prevTRaw = t;
  const k = 1 - Math.exp(-eased / 0.09);
  cam.x += (p.x - cam.x) * k;
  cam.y += (p.y - cam.y) * k;

  const shakeScale = SETTINGS.shake === 'off' ? 0 : SETTINGS.shake === 'reduced' ? 0.5 : 1;
  if (shakeScale === 0) {
    cam.jx = cam.jy = 0;
  } else {
    const breathe = Math.sin(t * 0.0009) * 0.06;
    const jscale = Math.sqrt(eased / 0.0167);
    cam.jx = ((Math.random() - 0.5) * 0.1 * jscale + breathe * 0.35) * shakeScale;
    cam.jy = (Math.random() - 0.5) * 0.1 * jscale * shakeScale;
  }

  const impact = tickCameraShake(t, shakeScale);

  // Clamp to the map, so the viewport never shows empty space beyond the edge
  const T = MAP.TILE_SIZE_PX * SCALE;
  const halfW = cvs.width / (2 * T);
  const halfH = cvs.height / (2 * T);
  if (MAP.WIDTH_TILES > halfW * 2)
    cam.x = Math.max(halfW, Math.min(MAP.WIDTH_TILES - halfW, cam.x));
  if (MAP.HEIGHT_TILES > halfH * 2)
    cam.y = Math.max(halfH, Math.min(MAP.HEIGHT_TILES - halfH, cam.y));

  /* The catch kick: a short push of the view toward the lifeform that caught the plumber. */
  let { kx, ky } = computeCatchKick(t, shakeScale, p);

  const catchX = kx,
    catchY = ky;
  kx += impact.x;
  ky += impact.y;
  if ((catchX || catchY) && (impact.x || impact.y)) {
    const transientLimit = Math.max(Math.hypot(catchX, catchY), Math.hypot(impact.x, impact.y));
    const transientLength = Math.hypot(kx, ky);
    if (transientLength > transientLimit && transientLimit > 0) {
      const scale = transientLimit / transientLength;
      kx *= scale;
      ky *= scale;
    }
  }

  // The translation applied inside the scaled context, in world pixels
  const tx = -cam.x * MAP.TILE_SIZE_PX + cvs.width / (2 * SCALE) + cam.jx + kx;
  const ty = -cam.y * MAP.TILE_SIZE_PX + cvs.height / (2 * SCALE) + cam.jy + ky;
  // The same mapping, in device pixels
  const dx = tx * SCALE;
  const dy = ty * SCALE;
  const w2sx = (wx) => SCALE * (wx * MAP.TILE_SIZE_PX + tx);
  const w2sy = (wy) => SCALE * (wy * MAP.TILE_SIZE_PX + ty);

  // The visible tile range (with a margin), so the passes only draw what is on screen
  const { x0, y0, x1, y1, vw, vh } = visibleTileRange(cam, T, halfW, halfH);

  return { t, dt, tx, ty, dx, dy, x0, y0, x1, y1, vw, vh, T, w2sx, w2sy, p };
}

/* The catch kick aimed at the nearest lifeform while the catch beat plays.
   Returns zero when the beat is not active or shake is off. */
function computeCatchKick(t, shakeScale, p) {
  let kx = 0,
    ky = 0;
  if (catchPresenting() && shakeScale > 0) {
    const k = catchProgress(t);
    const amp = Math.sin(k * Math.PI) * (1 - k) * 0.35 * MAP.TILE_SIZE_PX * shakeScale;
    let near = null,
      nd = Infinity;
    for (const lf of G.lifeforms) {
      const d = (lf.x - p.x) ** 2 + (lf.y - p.y) ** 2;
      if (d < nd) {
        nd = d;
        near = lf;
      }
    }
    if (near && nd > 0) {
      const d = Math.sqrt(nd);
      kx = (-(near.x - p.x) / d) * amp;
      ky = (-(near.y - p.y) / d) * amp;
    }
  }
  return { kx, ky };
}

/* The tile range visible through the camera, expanded by a one-tile margin so
   edge tiles are never half-cut. Returns the clamped range and its size. */
function visibleTileRange(cam, T, halfW, halfH) {
  const tlx = Math.floor(cam.x - cvs.width / (2 * T)) - 1;
  const tly = Math.floor(cam.y - cvs.height / (2 * T)) - 1;
  const tw = Math.ceil(cvs.width / T) + 3;
  const th = Math.ceil(cvs.height / T) + 3;

  const x0 = Math.max(0, tlx);
  const y0 = Math.max(0, tly);
  const x1 = Math.min(MAP.WIDTH_TILES - 1, tlx + tw);
  const y1 = Math.min(MAP.HEIGHT_TILES - 1, tly + th);
  return { x0, y0, x1, y1, vw: x1 - x0 + 1, vh: y1 - y0 + 1 };
}

function tickCameraShake(t, shakeScale) {
  if (shakeScale === 0) {
    pendingShake = null;
    activeShake = null;
    return NO_SHAKE;
  }

  if (pendingShake) {
    if (!activeShake || t - activeShakeStart >= SHAKE_CUES[activeShake].duration) {
      activeShake = pendingShake;
      activeShakeStart = t;
      activeShakeAngle = Math.random() * Math.PI * 2;
    } else if (SHAKE_CUES[pendingShake].amplitude >= SHAKE_CUES[activeShake].amplitude) {
      activeShake = pendingShake;
      activeShakeStart = t;
      activeShakeAngle = Math.random() * Math.PI * 2;
    }
    pendingShake = null;
  }

  if (!activeShake) return NO_SHAKE;
  const cue = SHAKE_CUES[activeShake];
  const progress = (t - activeShakeStart) / cue.duration;
  if (progress >= 1) {
    activeShake = null;
    return NO_SHAKE;
  }

  const wave = Math.cos(progress * Math.PI * 2);
  const amplitude = (cue.amplitude * shakeScale * (1 - progress) * wave * DPR) / SCALE;
  return {
    x: Math.cos(activeShakeAngle) * amplitude,
    y: Math.sin(activeShakeAngle) * amplitude,
  };
}
