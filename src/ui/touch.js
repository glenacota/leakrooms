/* ============================================================
   THE TOUCH LAYER
   A floating stick on the left half of the screen, a radar button and a pause
   button. The stick writes to `pad` (sim/keys.js), which tickMovement reads
   next to the keys; the buttons call the same functions the keys call.

   Everything is Pointer Events on the #touch element. There are no window
   listeners here on purpose: input.js owns the window ones, and the test
   harness keeps only one handler per window event type.

   Input mode ('touch' or 'kbm') lives on <html data-input>. The layer shows
   only in touch mode during a run. Add ?input=touch to the URL to force touch
   mode on a desktop browser (use Chromium touch emulation to drive it). A
   forced mode is not switched off by a key or a mouse click, or the layer would
   vanish the first time the tester pressed ESC.
   ============================================================ */
import { STICK } from '../config/constants.js';
import { STATE } from '../game/run.js';
import { SETTINGS } from '../settings/store.js';
import { pad } from '../sim/keys.js';
import { on, EVENT } from '../util/events.js';
import { stickMap, sprintThresholds } from '../util/stick.js';
import { toggleRadar } from './input.js';
import { togglePause } from './pause.js';
import { toggleFullscreen } from './fullscreen.js';

/* Which half of the screen the stick lives on. It is a setting; the buttons sit
   on the other side. */
const stickSide = () => (SETTINGS.touchSide === 'right' ? 'right' : 'left');

let inputMode = 'kbm';
let forceTouchInput = false;
let layer = null;
let stickRing = null;
let stickKnob = null;

let activeStick = null; // { id, ox, oy } while a finger drives the stick
const heldButtons = new Map(); // pointerId -> { name, element } for fingers on a button

const documentRoot = () => document.documentElement;
const isTouchLayerVisible = () => inputMode === 'touch' && STATE === 'play';

/* Pixels. A fraction of the short side, so the stick feels the same in portrait
   and landscape, kept inside a range a thumb can use. */
function stickRadius() {
  const shortSide = Math.min(window.innerWidth || 0, window.innerHeight || 0);
  return Math.max(
    STICK.RADIUS_MIN,
    Math.min(STICK.RADIUS_MAX, shortSide * STICK.RADIUS_BY_VIEWPORT)
  );
}

function onStickSide(x) {
  const half = (window.innerWidth || 0) / 2;
  return stickSide() === 'left' ? x < half : x >= half;
}

/* The control under a finger, by walking up from the event target. A pointer
   that is captured reports the layer as its target, so this is only used on
   pointerdown. */
function controlAt(target) {
  for (let element = target; element && element !== layer; element = element.parentNode) {
    if (element.dataset && element.dataset.touch) return { action: element.dataset.touch, element };
  }
  return null;
}

/* Only the stick state is zeroed here, never the keys. A key press that flips
   the mode to keyboard calls this, and the key it carries must survive. */
function zeroPad() {
  pad.x = 0;
  pad.y = 0;
  pad.sprint = false;
}

/* Where the sprint line is, for the dashed marker in css/touch.css. It is the
   `on` threshold of the SPRINT PUSH preset, as a fraction of the ring's size. */
function paintSprintAt() {
  if (stickRing && stickRing.style && stickRing.style.setProperty)
    stickRing.style.setProperty('--sprint-at', String(sprintThresholds(SETTINGS.sprintPush).on));
}

function setSprintClass(isSprinting) {
  stickRing.classList.toggle('sprint', isSprinting);
  stickRing.classList.toggle('sprinting', isSprinting);
}

function releaseStick() {
  activeStick = null;
  zeroPad();
  if (stickRing) {
    stickRing.hidden = true;
    setSprintClass(false);
  }
}

function releaseAll() {
  releaseStick();
  for (const control of heldButtons.values())
    if (control.element.classList) control.element.classList.remove('down');
  heldButtons.clear();
}

/* Tells the stylesheet which side the stick is on, so the radar button can sit
   on the other one. Read again on every state change as well, because the saved
   setting is loaded after initTouch() runs. */
function layout() {
  if (layer && layer.dataset) layer.dataset.side = stickSide();
}

function refresh() {
  layout();
  const shouldShow = isTouchLayerVisible();
  if (layer) layer.hidden = !shouldShow;
  if (!shouldShow) releaseAll();
}

function setInputMode(nextMode) {
  if (nextMode !== 'touch' && nextMode !== 'kbm') return;
  if (forceTouchInput && nextMode !== 'touch') return;
  const changed = nextMode !== inputMode;
  inputMode = nextMode;
  const root = documentRoot();
  if (root && root.dataset) root.dataset.input = inputMode;
  if (changed) refresh();
}

function capturePointer(event) {
  /* Capture keeps the move and up events coming to the layer when the thumb
     slides over a button or off the screen edge. It throws for a pointer that
     is already gone, which is not worth a crash. */
  try {
    if (layer.setPointerCapture) layer.setPointerCapture(event.pointerId);
  } catch (_) {
    /* gone */
  }
}

function onDown(e) {
  if (e.pointerType === 'mouse') {
    setInputMode('kbm');
    return;
  }
  if (e.pointerType === 'touch') setInputMode('touch');
  if (!isTouchLayerVisible()) return;
  if (e.preventDefault) e.preventDefault();

  const control = controlAt(e.target);
  if (control) {
    /* The fullscreen glyph acts on click (see initTouch), because the browser
       only allows fullscreen from a finished tap. Nothing is captured, so the
       click can reach it. */
    if (control.action === 'fullscreen') return;
    /* A finger that lands on a button belongs to that button until it lifts. It
       never becomes the stick. */
    if (heldButtons.has(e.pointerId)) return;
    heldButtons.set(e.pointerId, control);
    if (control.element.classList) control.element.classList.add('down');
    capturePointer(e);
    if (control.action === 'radar') toggleRadar();
    else if (control.action === 'pause') togglePause();
    return;
  }

  // One stick finger at a time, and only on the stick side.
  if (activeStick || !onStickSide(e.clientX)) return;
  activeStick = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
  capturePointer(e);
  const radius = stickRadius();
  stickRing.style.left = e.clientX + 'px';
  stickRing.style.top = e.clientY + 'px';
  stickRing.style.width = stickRing.style.height = 2 * radius + 'px';
  stickKnob.style.transform = 'translate(0px,0px)';
  paintSprintAt();
  stickRing.hidden = false;
}

function onMove(e) {
  if (!activeStick || e.pointerId !== activeStick.id) return;
  const dx = e.clientX - activeStick.ox;
  const dy = e.clientY - activeStick.oy;
  const radius = stickRadius();
  const movement = stickMap(dx, dy, radius, pad.sprint, SETTINGS.sprintPush);
  pad.x = movement.x;
  pad.y = movement.y;
  pad.sprint = movement.sprint;

  // The knob follows the thumb but stops at the ring.
  const distance = Math.hypot(dx, dy);
  const scaleToRing = distance > radius ? radius / distance : 1;
  stickKnob.style.transform = `translate(${dx * scaleToRing}px,${dy * scaleToRing}px)`;
  setSprintClass(movement.sprint);
}

function onUp(e) {
  if (activeStick && e.pointerId === activeStick.id) releaseStick();
  const control = heldButtons.get(e.pointerId);
  if (control) {
    if (control.element.classList) control.element.classList.remove('down');
    heldButtons.delete(e.pointerId);
  }
}

/* The rotate card (#rotate, shown by css/touch.css) covers the game while a touch
   device is held upright. Here the run is paused when that begins. Only the
   change INTO portrait pauses, and nothing resumes: the player taps RESUME on
   the pause screen once the phone is back sideways. `mq` is a MediaQueryList for
   the portrait-and-coarse query; it is a parameter so a test can drive it. */
export function bindRotate(mediaQuery) {
  if (!mediaQuery || typeof mediaQuery.addEventListener !== 'function') return;
  const onChange = (event) => {
    if (event.matches && STATE === 'play') togglePause();
  };
  mediaQuery.addEventListener('change', onChange);
  // Already upright at load: nothing is playing yet, so there is nothing to pause.
}

// Wires the layer. Called once from boot().
export function initTouch() {
  layer = document.getElementById('touch');
  stickRing = document.getElementById('touch-ring');
  stickKnob = document.getElementById('touch-knob');
  if (!layer || !stickRing || !stickKnob) return;

  layer.addEventListener('pointerdown', onDown);
  layer.addEventListener('pointermove', onMove);
  layer.addEventListener('pointerup', onUp);
  layer.addEventListener('pointercancel', onUp);
  layer.addEventListener('click', (event) => {
    const control = controlAt(event.target);
    if (control && control.action === 'fullscreen') toggleFullscreen();
  });
  // A long press must not open the browser menu over the controls.
  layer.addEventListener('contextmenu', (event) => {
    if (event.preventDefault) event.preventDefault();
  });

  /* Before a layer exists a touch cannot reach it, so the first touch is seen
     on the document. A pointer that arrives while the layer is off is only
     used to switch modes. */
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType === 'touch') setInputMode('touch');
      else if (event.pointerType === 'mouse') setInputMode('kbm');
    },
    true
  );

  /* Pinch-zoom on the play view does nothing in touch mode: a two-finger
     pinch must not scale the page under the game. Not active in kbm mode. */
  document.addEventListener('gesturestart', (e) => {
    if (inputMode === 'touch' && e.preventDefault) e.preventDefault();
  });

  on(EVENT.state, refresh);
  on(EVENT.inputMode, setInputMode);
  on(EVENT.inputLost, releaseAll);
  /* A finger that is down when the side changes would be on the wrong half. */
  on(EVENT.settingsChanged, (key) => {
    if (key === 'touchSide' || key === '*') {
      releaseAll();
      layout();
    }
    /* The new line applies from the next move. The finger stays down, so the
       marker is repainted and the latch is left alone. */
    if (key === 'sprintPush' || key === '*') paintSprintAt();
  });

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    bindRotate(window.matchMedia('(orientation: portrait) and (pointer: coarse)'));
  }

  const queryString = globalThis.location && globalThis.location.search;
  forceTouchInput = !!queryString && new URLSearchParams(queryString).get('input') === 'touch';
  setInputMode(forceTouchInput ? 'touch' : 'kbm');
  refresh();
}
