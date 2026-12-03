/* ============================================================
   FRAME-TIME OVERLAY
   With ?perf=1 in the URL, a small fixed readout bottom-left inside the safe
   area: active-play mean and p95 frame ms, estimated refresh interval, render
   scale index and value, canvas size, device pixel ratio, run state and
   hardware concurrency. It updates twice per second and only writes changed
   text. Without ?perf=1 nothing is revealed or sampled.
   ============================================================ */

import {
  getFrameMetrics,
  getRefreshMs,
  startFrameMetrics,
  stopFrameMetrics,
} from '../render/adaptive.js';
import { cvs, renderScaleIdx, SCALE } from '../render/canvas.js';
import { STATE } from '../game/run.js';

/* The readout lives in index.html (hidden until ?perf=1 shows it). */
let overlayElement = null;
let updateInterval = null;
let lastRenderedText = '';

function locationHasPerf() {
  try {
    const loc =
      typeof document !== 'undefined' && document.location ? document.location : undefined;
    return !!loc && loc.search.includes('perf=1');
  } catch {
    return false;
  }
}

/**
 * Starts the frame-time overlay. A no-op unless the page was loaded with
 * ?perf=1, and idempotent: calling it again while it runs does nothing.
 *
 * @param {HTMLElement} [element] - the readout element; defaults to #perf in the DOM.
 * @returns {Function|null} a cleanup that stops the update interval, or null.
 */
export function initPerf(element) {
  if (updateInterval) return null;
  if (!locationHasPerf()) return null;
  overlayElement = element || document.getElementById('perf');
  if (!overlayElement) return null;
  overlayElement.hidden = false;
  overlayElement.style.display = '';
  startFrameMetrics();
  updateInterval = setInterval(tick, 500); // twice per second
  tick();
  return () => {
    if (updateInterval) {
      clearInterval(updateInterval);
      updateInterval = null;
    }
    stopFrameMetrics();
  };
}

function tick() {
  const frameMetrics = getFrameMetrics();
  const refreshIntervalMs = getRefreshMs();
  const scaleIndex = renderScaleIdx;
  const scaleFactor = SCALE;
  const canvasWidth = cvs.width;
  const canvasHeight = cvs.height;
  const devicePixelRatio =
    typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1;
  const hardwareConcurrency =
    typeof navigator !== 'undefined' && navigator.hardwareConcurrency
      ? navigator.hardwareConcurrency
      : 0;
  const averageFrameMs = frameMetrics ? frameMetrics.meanMs.toFixed(1) : '-';
  const p95FrameMs = frameMetrics ? frameMetrics.p95Ms.toFixed(1) : '-';
  const text =
    `perf: ${averageFrameMs} ms mean / ${p95FrameMs} ms p95 | ` +
    `${refreshIntervalMs ? refreshIntervalMs.toFixed(0) : '-'} ms refresh | ` +
    `scale ${scaleIndex} = ${scaleFactor.toFixed(2)} | ${canvasWidth}x${canvasHeight} | ` +
    `dpr ${devicePixelRatio} | ${STATE} | hc ${hardwareConcurrency}`;
  if (text !== lastRenderedText) {
    lastRenderedText = text;
    overlayElement.textContent = text;
  }
}
