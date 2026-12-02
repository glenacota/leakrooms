/* ============================================================
   FULLSCREEN
   On a phone the browser bars eat a fifth of a landscape screen. This asks the
   browser to hide them, and nothing more: it never fails loudly, because on
   some devices (iPhone Safari above all) the page cannot go fullscreen at all.
   There the Add-to-Home-Screen hint takes its place.

   Two rules decide how this file is written:
     - requestFullscreen needs a user gesture. It is called from a click handler
       and from nowhere else (never pointerdown, a timer or page load).
     - nothing here may throw. Every browser piece is optional, so every call
       is guarded, and the logic is split into pure functions that take an
       `env` object ({ doc, win, nav }) so a test can hand it a fake one.
   ============================================================ */
import { STATE } from '../game/run.js';
import { SETTINGS } from '../settings/store.js';
import { togglePause } from './pause.js';

/* The real browser pieces, read when asked so a missing global is never a
   ReferenceError. */
export function realEnv() {
  return {
    doc: typeof document !== 'undefined' ? document : undefined,
    win: typeof window !== 'undefined' ? window : undefined,
    nav: typeof navigator !== 'undefined' ? navigator : undefined,
  };
}

const documentElementOf = (browserEnvironment) =>
  (browserEnvironment && browserEnvironment.doc && browserEnvironment.doc.documentElement) || null;
const fullscreenRequestMethod = (element) =>
  element && (element.requestFullscreen || element.webkitRequestFullscreen);

/* ---------- pure answers ---------- */

/* True if the page can ask for fullscreen: the browser says it is allowed AND
   the element has the method. Prefixed (webkit) names count. An iPhone has
   neither, which is the case this exists to tell apart. */
export function fullscreenSupported(browserEnvironment) {
  try {
    const doc = browserEnvironment && browserEnvironment.doc;
    if (!doc) return false;
    const enabled = !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
    return (
      enabled &&
      typeof fullscreenRequestMethod(documentElementOf(browserEnvironment)) === 'function'
    );
  } catch {
    return false;
  }
}

export function isFullscreen(browserEnvironment) {
  try {
    const doc = browserEnvironment && browserEnvironment.doc;
    return !!(doc && (doc.fullscreenElement || doc.webkitFullscreenElement));
  } catch {
    return false;
  }
}

/* Running from the home screen: already without browser bars. */
export function isStandalone(browserEnvironment) {
  try {
    if (browserEnvironment && browserEnvironment.nav && browserEnvironment.nav.standalone === true)
      return true;
    const win = browserEnvironment && browserEnvironment.win;
    if (win && typeof win.matchMedia === 'function') {
      for (const mediaQuery of ['(display-mode: standalone)', '(display-mode: fullscreen)'])
        if (win.matchMedia(mediaQuery).matches) return true;
    }
  } catch {
    /* unknown: not standalone */
  }
  return false;
}

/* Whether the first tap on the title should ask for fullscreen. Every
   condition has to hold; any one of them stops it. */
export function shouldAutoEnter({
  setting,
  touch,
  supported,
  active,
  standalone,
  exitedByUser,
  alreadyTried,
}) {
  return (
    setting === 'auto' &&
    !!touch &&
    !!supported &&
    !active &&
    !standalone &&
    !exitedByUser &&
    !alreadyTried
  );
}

/* The tip about adding the game to the home screen. It is for the phones that
   cannot go fullscreen (iPhone), and only until it is dismissed or the game is
   already running from the home screen. */
export function needsHomeScreenHint({ ua: userAgentString, standalone, supported, dismissed }) {
  return (
    /iPhone|iPad|iPod/i.test(String(userAgentString || '')) &&
    !standalone &&
    !supported &&
    !dismissed
  );
}

/* ---------- doing it ---------- */

/* Asks for fullscreen. The request is made before the first await, so it runs
   inside the click that called this and keeps the user gesture. Resolves true
   if the browser agreed, false for every other outcome; never rejects. */
export async function enterFullscreen(browserEnvironment) {
  try {
    if (!fullscreenSupported(browserEnvironment)) return false;
    const documentElement = documentElementOf(browserEnvironment);
    await fullscreenRequestMethod(documentElement).call(documentElement);
    try {
      const orientation =
        browserEnvironment.win &&
        browserEnvironment.win.screen &&
        browserEnvironment.win.screen.orientation;
      if (orientation && typeof orientation.lock === 'function')
        await orientation.lock('landscape');
    } catch {
      /* the lock is a bonus: desktops and some phones refuse it */
    }
    return true;
  } catch {
    return false;
  }
}

export async function exitFullscreen(browserEnvironment) {
  try {
    const doc = browserEnvironment && browserEnvironment.doc;
    const exitMethod = doc && (doc.exitFullscreen || doc.webkitExitFullscreen);
    if (typeof exitMethod !== 'function') return false;
    await exitMethod.call(doc);
    return true;
  } catch {
    return false;
  }
}

export function toggleFullscreen(browserEnvironment = realEnv()) {
  return isFullscreen(browserEnvironment)
    ? exitFullscreen(browserEnvironment)
    : enterFullscreen(browserEnvironment);
}

/* ---------- the tip's memory ----------
   Its own key, and not a setting: RESET SETTINGS must not bring it back. Storage
   can be missing or throw (private browsing), so the answer is also kept in
   memory for the rest of the session. */
export const HINT_KEY = 'leakrooms.hint.v1';
let hintGone = false;

function storageFor(browserEnvironment) {
  return (
    (browserEnvironment && browserEnvironment.win && browserEnvironment.win.localStorage) ||
    globalThis.localStorage
  );
}
export function hintDismissed(browserEnvironment = realEnv()) {
  if (hintGone) return true;
  try {
    const raw = storageFor(browserEnvironment).getItem(HINT_KEY);
    return !!raw && JSON.parse(raw).homeScreen === true;
  } catch {
    return false;
  }
}
export function dismissHint(browserEnvironment = realEnv()) {
  hintGone = true;
  try {
    storageFor(browserEnvironment).setItem(HINT_KEY, JSON.stringify({ homeScreen: true }));
  } catch {
    /* memory only */
  }
  if (activeFullscreenBindings) activeFullscreenBindings.syncHomeScreenHint();
}

/* ---------- wiring ---------- */

let activeFullscreenBindings = null;

/* Called once from boot(). `dependencies` is for tests: the state, the pause call and
   the setting come from the game unless a test hands in others. Returns the
   handlers it attached so a test can drive them. */
export function initFullscreen(browserEnvironment = realEnv(), dependencies = {}) {
  const doc = browserEnvironment && browserEnvironment.doc;
  const getState = dependencies.getState || (() => STATE);
  const pause = dependencies.pause || togglePause;
  const getSetting = dependencies.getSetting || (() => SETTINGS.fullscreen);
  const documentRoot = () => documentElementOf(browserEnvironment);
  const isTouchInput = () => {
    const root = documentRoot();
    return !!(root && root.dataset && root.dataset.input === 'touch');
  };
  const autoFullscreenAttempts = { exitedByUser: false, alreadyTried: false };
  const getElementById = (id) => (doc && doc.getElementById ? doc.getElementById(id) : null);

  const syncFullscreenState = () => {
    const fullscreenState = !fullscreenSupported(browserEnvironment)
      ? 'unsupported'
      : isFullscreen(browserEnvironment)
        ? 'on'
        : 'off';
    const root = documentRoot();
    if (root && root.dataset) root.dataset.fs = fullscreenState;
    const fullscreenButton = getElementById('btn-fullscreen');
    if (fullscreenButton)
      fullscreenButton.textContent =
        fullscreenState === 'on' ? 'EXIT FULLSCREEN' : 'ENTER FULLSCREEN';
    return fullscreenState;
  };

  const syncHomeScreenHint = () => {
    const shouldShow = needsHomeScreenHint({
      ua: browserEnvironment && browserEnvironment.nav && browserEnvironment.nav.userAgent,
      standalone: isStandalone(browserEnvironment),
      supported: fullscreenSupported(browserEnvironment),
      dismissed: hintDismissed(browserEnvironment),
    });
    if (doc && doc.querySelectorAll)
      for (const hint of doc.querySelectorAll('.fs-hint')) hint.hidden = !shouldShow;
    return shouldShow;
  };

  /* A click on the title or the work order screen. This is a second listener,
     next to the one in buttons.js that advances the screens. */
  const onScreenClick = () => {
    const canAutoEnter = shouldAutoEnter({
      setting: getSetting(),
      touch: isTouchInput(),
      supported: fullscreenSupported(browserEnvironment),
      active: isFullscreen(browserEnvironment),
      standalone: isStandalone(browserEnvironment),
      ...autoFullscreenAttempts,
    });
    if (!canAutoEnter) return false;
    autoFullscreenAttempts.alreadyTried = true;
    enterFullscreen(browserEnvironment); // called here, inside the click, on purpose
    return true;
  };

  const onChange = () => {
    const fullscreenState = syncFullscreenState();
    if (fullscreenState === 'on') return;
    autoFullscreenAttempts.exitedByUser = true;
    /* Leaving fullscreen mid-run (a swipe, the back gesture, a notification)
       must not leave a live stealth game running behind the bars. */
    if (getState() === 'play') pause();
  };

  if (doc && doc.addEventListener) {
    doc.addEventListener('fullscreenchange', onChange);
    doc.addEventListener('webkitfullscreenchange', onChange);
  }
  for (const id of ['screen-splash', 'screen-binder']) {
    const screen = getElementById(id);
    if (screen && screen.addEventListener) screen.addEventListener('click', onScreenClick);
  }

  syncFullscreenState();
  syncHomeScreenHint();
  activeFullscreenBindings = { syncHomeScreenHint };
  return {
    onScreenClick,
    onChange,
    paintHint: syncHomeScreenHint,
    flags: autoFullscreenAttempts,
  };
}
