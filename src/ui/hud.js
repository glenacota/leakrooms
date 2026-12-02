/* The HUD writes values into the instrument panel defined in index.html.
   This file owns the element table and the two update functions. clockText
   formats run state, so the run owns it and the HUD re-exports it.

   The corner panel now carries air supply, crew and leak marks only:
   the noise and radar readings moved to diegetic rings above the plumber
   (see render/passes/diegetic.js). */

import { G } from '../sim/state.js';
import { SETTINGS } from '../settings/store.js';
import { clockText, isTraining, lives, runLives } from '../game/run.js';
import { currentStepNumber } from '../game/training.js';
import { TRAINING_STEPS } from '../config/training-steps.js';
import { buildHudSnap, hudVisibility } from './touch-hud-rules.js';
import { on, EVENT } from '../util/events.js';

// Every HUD element the code writes to, looked up once.
export const HUD = {
  vClock: document.getElementById('val-clock'),
  clockWrap: document.getElementById('clock'),
  airBar: document.getElementById('air-bar'),
  vLeaks: document.getElementById('val-leaks'),
  vLives: document.getElementById('val-lives'),
  lblCrew: document.getElementById('lbl-crew'),
  hud: document.getElementById('hud'),
};
const AIR_SEGMENTS = 20;
const airCells = Array.from({ length: AIR_SEGMENTS }, () => {
  const cell = document.createElement('span');
  cell.className = 'crt-air-segment';
  HUD.airBar.appendChild(cell);
  return cell;
});

/* Flash cues with priority tiers. A higher tier replaces what is on screen;
   an alert/guide/lore cue displaced by a higher one is held and re-shown when
   the slot frees, if it is still true. Danger repeats its icon alone after the
   first spoken instance. Info waits up to 1.5 s behind a higher cue. */
const CUE_CATEGORIES = {
  danger: { tier: 1, hold: 2800 },
  alert: { tier: 2, hold: 3400 },
  guide: { tier: 3, hold: 3400 },
  info: { tier: 4, hold: 2000, wait: 1500 },
  lore: { tier: 5, hold: 5200 },
};
const HOLDABLE_CUE_CATEGORIES = new Set(['alert', 'guide', 'lore']);
let currentCue = null;
let heldCue = null;
let waitingCue = null;
let cueTimer = null;
let infoTimer = null;
const spokenDangerCues = new Set();

/** Whether a flash cue is still being displayed or held. */
export function flashBusy() {
  return currentCue !== null || heldCue !== null || waitingCue !== null;
}

function flashElement() {
  return document.getElementById('flashnote');
}

function drawFlashCue(cue) {
  const element = flashElement();
  if (!cue) {
    element.classList.remove('on', 'icon');
    element.textContent = '';
    element.style.opacity = '';
    return;
  }
  element.innerHTML =
    '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><use href="#i-' +
    cue.cat +
    '"/></svg><span class="txt"></span>';
  const textElement = element.querySelector('.txt');
  if (textElement) textElement.textContent = cue.text;
  else element.textContent = cue.text;
  element.dataset.cat = cue.cat;
  element.classList.toggle('icon', !!cue.icon);
  element.classList.toggle('quiet', !SETTINGS.flash);
  element.style.opacity = '1';
  element.classList.add('on');
}

function startFlashCue(cue) {
  currentCue = cue;
  drawFlashCue(cue);
  clearTimeout(cueTimer);
  cueTimer = setTimeout(finishFlashCue, CUE_CATEGORIES[cue.cat].hold);
  if (cueTimer.unref) cueTimer.unref();
}

function finishFlashCue() {
  clearTimeout(infoTimer);
  infoTimer = null;
  const nextHeldCue = heldCue;
  heldCue = null;
  const nextWaitingCue = waitingCue;
  waitingCue = null;
  currentCue = null;
  if (nextHeldCue && HOLDABLE_CUE_CATEGORIES.has(nextHeldCue.cat)) {
    startFlashCue(nextHeldCue);
    return;
  }
  if (nextWaitingCue) {
    startFlashCue(nextWaitingCue);
    return;
  }
  drawFlashCue(null);
}

function dropWaitingInfo() {
  waitingCue = null;
  if (!currentCue) drawFlashCue(null);
}

export function flashReset() {
  clearTimeout(cueTimer);
  clearTimeout(infoTimer);
  currentCue = null;
  heldCue = null;
  waitingCue = null;
  infoTimer = null;
  spokenDangerCues.clear();
  drawFlashCue(null);
}

export function flash(payload) {
  if (typeof payload === 'string') payload = { cat: 'info', text: payload };
  const { cat, text } = payload;
  const tier = CUE_CATEGORIES[cat].tier;
  const currentTier = currentCue ? CUE_CATEGORIES[currentCue.cat].tier : 0;
  let icon = false;
  if (cat === 'danger') {
    if (spokenDangerCues.has(text)) icon = true;
    else spokenDangerCues.add(text);
  }
  const cue = { cat, text, icon };
  if (!currentCue) {
    startFlashCue(cue);
    return;
  }
  if (tier <= currentTier) {
    /* Newer cue is higher or equal priority: interrupt what is on screen. The
       displaced holdable cue goes into the single hold slot. */
    if (
      tier < currentTier &&
      HOLDABLE_CUE_CATEGORIES.has(currentCue.cat) &&
      !currentCue.icon &&
      (!heldCue || CUE_CATEGORIES[currentCue.cat].tier < CUE_CATEGORIES[heldCue.cat].tier)
    ) {
      heldCue = currentCue;
    }
    startFlashCue(cue);
  } else {
    /* Newer cue is lower priority: it waits. Holdable cues are re-shown when
       the slot frees; info waits up to its timeout, then drops. */
    if (HOLDABLE_CUE_CATEGORIES.has(cat)) {
      if (!heldCue || tier < CUE_CATEGORIES[heldCue.cat].tier) heldCue = cue;
    } else if (cat === 'info') {
      clearTimeout(infoTimer);
      waitingCue = cue;
      infoTimer = setTimeout(dropWaitingInfo, CUE_CATEGORIES[cat].wait);
      if (infoTimer.unref) infoTimer.unref();
    }
  }
}

/* Wires the HUD listeners: show/hide the panel on state change, and refresh
   the lives readout when the crew count changes. */
export function bindHud() {
  on(EVENT.hud, (isShowing) => {
    const hudElement = document.getElementById('hud');
    if (isShowing) hudElement.classList.add('on');
    else hudElement.classList.remove('on');
  });
  on(EVENT.lives, renderLives);
}

/* Wires the flash listener: show a categorized flashnote on each flash event. */
export function bindFlash() {
  on(EVENT.flash, flash);
}

let touchHudPanel = null;
let previousTouchHudSnapshot = null;

/** Updates touch-mode HUD visibility once per simulation frame. */
export function tickTouchHud() {
  if (!touchHudPanel) touchHudPanel = document.querySelector('.crt-c');
  const isTouchInput =
    document.documentElement && document.documentElement.dataset.input === 'touch';
  if (!isTouchInput || !G) {
    hudFlag(touchHudPanel, 'touchQuiet', 'hud-quiet', false);
    return;
  }
  const nowMs = performance.now();
  const snapshot = buildHudSnap(G, lives, nowMs);
  const visibility = hudVisibility(snapshot, previousTouchHudSnapshot, nowMs, SETTINGS.touchHud);
  previousTouchHudSnapshot = {
    lives: snapshot.lives,
    lastTriggerMs: visibility.lastTriggerMs,
  };
  hudFlag(touchHudPanel, 'touchQuiet', 'hud-quiet', !visibility.visible);
}

/* ---------- Write-only-when-changed helpers ----------
   updateHUD runs every frame, but most values stay the same for many frames.
   Writing to the DOM when nothing changed would force the browser to redo
   layout for no reason, so each write is skipped if it matches the last value
   written under the same key. */
const hudCache = Object.create(null);
function hudSet(element, cacheKey, property, value) {
  if (!element || hudCache[cacheKey] === value) return;
  hudCache[cacheKey] = value;
  if (property === 'text') element.textContent = value;
  else if (property === 'html') element.innerHTML = value;
  else element.style[property] = value;
}
function setText(element, text) {
  if (element && element.textContent !== text) element.textContent = text;
}
export function hudFlag(element, cacheKey, className, isActive) {
  if (!element || hudCache[cacheKey] === isActive) return;
  hudCache[cacheKey] = isActive;
  element.classList.toggle(className, isActive);
}

/* Refreshes every readout from the current floor state (G). Called once per
   frame while playing. */
export function updateHUD() {
  if (!G) return;
  /* ---------- Leaks ----------
     One mark per leak on the floor. */
  hudSet(HUD.vLeaks, 'vLeaks', 'html', leaksHTML());

  /* ---------- Clock ---------- */
  hudSet(HUD.vClock, 'vClock', 'text', clockText(G.clock));
  hudFlag(HUD.clockWrap, 'clockLow', 'low', G.clock <= 60);
  hudFlag(HUD.clockWrap, 'clockCrit', 'critical', G.clock <= 30);
  const airSupplyDuration = G.time + G.clock;
  const remainingAirFraction = airSupplyDuration > 0 ? Math.max(0, G.clock / airSupplyDuration) : 0;
  const litAirSegments = G.clock > 0 ? Math.ceil(remainingAirFraction * AIR_SEGMENTS) : 0;
  for (let segmentIndex = 0; segmentIndex < AIR_SEGMENTS; segmentIndex++) {
    hudFlag(
      airCells[segmentIndex],
      `airCell${segmentIndex}On`,
      'on',
      segmentIndex < litAirSegments
    );
    hudFlag(
      airCells[segmentIndex],
      `airCell${segmentIndex}Edge`,
      'edge',
      G.clock <= 30 && G.clock > 0 && segmentIndex === litAirSegments - 1
    );
  }
  /* innerHTML is used here because the pips are small HTML spans, and the
     cache above means it is only parsed when a crew member is lost. */
  /* ---------- Crew row ----------
     A training shift shows its lesson count in the CREW row, so the HUD never
     suggests that crew can be lost. The label set stays CREW/LEAKS. */
  if (isTraining()) {
    setText(HUD.lblCrew, 'TRAINING');
    hudSet(HUD.vLives, 'vLives', 'text', `${currentStepNumber()}/${TRAINING_STEPS.length}`);
  } else {
    setText(HUD.lblCrew, 'CREW');
    hudSet(HUD.vLives, 'vLives', 'html', livesHTML());
  }
}

// One plumber head per crew member in the run, with spent ones marked "gone".
export function livesHTML() {
  const icons = Array.from(
    { length: Math.max(1, runLives) },
    (_, plumberIndex) =>
      `<svg class="life-pip${plumberIndex < lives ? '' : ' gone'}" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><use href="#i-plumber-head"/></svg>`
  ).join('');
  return `<span class="life-pips" role="img" aria-label="${lives} of ${runLives} crew members remaining">${icons}</span>`;
}

// The leaks marks as HTML: one per leak on the floor. The open ones are
// packed to the left and the sealed ones sit hollow on the right, so the lit
// run is the number still open and the row drains as the floor is fixed.
export function leaksHTML() {
  if (!G || !G.leaks) return '';
  const openLeaks = G.leaks.filter((leak) => !leak.fixed);
  const sealedLeaks = G.leaks.filter((leak) => leak.fixed);
  return openLeaks
    .concat(sealedLeaks)
    .map((leak) => `<span class="${leak.fixed ? 'done' : 'open'}"></span>`)
    .join('');
}

export function renderLives() {
  // Goes through the same cache as updateHUD, so the two can never disagree about what is on screen.
  hudSet(document.getElementById('val-lives'), 'vLives', 'html', livesHTML());
}
