import { MAP, NOISE } from '../config/constants.js';
import { TRAINING_STEPS } from '../config/training-steps.js';
import { isTraining, STATE } from '../game/run.js';
import { SETTINGS } from '../settings/store.js';
import { saveTrainingRecord } from '../settings/training-store.js';
import { G } from '../sim/state.js';
import { emit, on, EVENT } from '../util/events.js';
import { flashBusy } from './hud.js';
import {
  coachAct,
  hideTrainingCards,
  showTrainingCaught,
  showTrainingStep,
} from './training-coach.js';
import {
  bindTutorialCard,
  showTutorialCard,
  showTutorialOverlay,
  syncTutorialCountdown,
} from './tutorial-card.js';
import { openTrainingComplete } from './training-pause.js';
import { cvs, SCALE } from '../render/canvas.js';
import { cam } from '../render/render.js';

const STORAGE_KEY = 'leakrooms.tutorials.v1';
const TUTORIAL_DURATION_SECONDS = 9;
// Starting value for introducing the water clue early on the first floor.
const WATER_TUTORIAL_AT_SECONDS = 20;
// One active minute gives the player a clear example of elapsed air supply.
const AIR_TUTORIAL_AT_SECONDS = 60;
// Delay the locked-door hint and repeat it slowly while someone waits there.
const LOCKED_DOOR_CUE_DELAY_MS = 800;
const LOCKED_DOOR_CUE_REPEAT_MS = 20_000;
// A small amount of door progress is enough to confirm the player found it.
const FIRST_FLOOR_DOOR_PROGRESS_THRESHOLD = 0.02;
// The hint should activate while the plumber is beside the exit tile.
const DOOR_PROXIMITY_TILES = 1.25;
// Ignore visibility too faint to make a target readable.
const PIPE_VISIBILITY_THRESHOLD = 0.02;
const LIT_TILE_VISIBILITY_THRESHOLD = 0.05;
// Treat tiny remainder values as zero after repeated frame subtraction.
const GUIDANCE_TIME_EPSILON = 1e-8;
const LOUD_NOISE_CUE = 'NOISE.LOUD';
const TUTORIALS = {
  sprint: {
    title: 'Save your legs',
    text: 'Running drains stamina and makes enough noise to draw unwanted attention. Walk to recover and stay undetected.',
    flash: 'RUNNING IS LOUD AND DRAINS STAMINA. STOP RUNNING TO RECOVER',
  },
  radar: {
    title: 'Use the radar sparingly',
    text: 'The radar reveals the floor for ten seconds, but its pulse can draw attention. Grab batteries when you find them.',
    flash: 'RADAR IS LOUD AND DRAINS BATTERY',
  },
  water: {
    title: 'How to find a leak',
    text: 'Water runs from broken pipes. Follow the wet carpet to find the leak.',
    flash: 'FOLLOW THE WET CARPET TO FIND A LEAK',
  },
  repair: {
    title: 'How to seal a leak',
    text: 'Hold still beside the leak to seal it. The clatter of your wrench could draw unwanted attention.',
    flash: 'HOLD STILL BESIDE THE LEAK TO SEAL IT. REPAIR IS LOUD',
  },
  lifeform: {
    title: 'Watch for lifeforms',
    text: 'Loud sounds can wake a dormant lifeform or start a hunt. Awake lifeforms can still see you nearby.',
    flash: 'LOUD SOUNDS WAKE LIFEFORMS OR START A HUNT. AWAKE LIFEFORMS CAN SEE YOU NEARBY',
  },
  airsupply: {
    title: 'Limited air supply',
    text: 'One minute of air supply is already gone. The countdown timer shows how much is left.',
    flash: 'USED ONE MINUTE OF AIR SUPPLY. MONITOR THE TIMER',
  },
  doorCompass: {
    title: 'All leaks sealed. Find the door',
    text: 'The door is open now. Stand still to remember which way you came.',
    flash: 'STOP TO REMEMBER THE WAY BACK TO THE EXIT',
  },
};

let completedTutorials = new Set();
let fallbackGuidesShown = new Set();
let tutorialQueue = [];
let fallbackGuideQueue = [];
let currentTutorial = null;
let sprintUsedSinceLastStep = false;
let tutorialSecondsRemaining = 0;
let isHoveringTutorial = false;
let tutorialHasFocus = false;
let openLeakCountBeforeStep = 0;
let replayPending = false;
let replayAcknowledged = false;
const announcedCues = new Set();
let firstFloorDoorCueShown = false;
let doorPresenceStartedAtMs = null;
let lastLockedDoorCueAtMs = -Infinity;

/** Returns the tutorial replay state shown by settings. */
export function tutorialReplayState() {
  return { pending: replayPending, acknowledged: replayAcknowledged };
}

/** Clears the settings panel's replay acknowledgment. */
export function resetTutorialReplayStatus() {
  replayAcknowledged = false;
}

function loadCompletedTutorials() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const value = JSON.parse(raw);
    if (!Array.isArray(value)) throw new Error('Invalid tutorial history');
    return new Set(value.filter((id) => Object.hasOwn(TUTORIALS, id)));
  } catch (error) {
    console.warn('Could not load tutorial history:', error);
    return new Set();
  }
}

function saveCompletedTutorials() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...completedTutorials]));
  } catch (error) {
    console.warn('Could not save tutorial history:', error);
  }
}

function onScreen(x, y) {
  if (!SCALE || !cvs.width || !cvs.height) return false;
  const screenX = (x - cam.x) * MAP.TILE_SIZE_PX * SCALE + cvs.width / 2 + cam.jx * SCALE;
  const screenY = (y - cam.y) * MAP.TILE_SIZE_PX * SCALE + cvs.height / 2 + cam.jy * SCALE;
  return screenX >= 0 && screenX < cvs.width && screenY >= 0 && screenY < cvs.height;
}

function tileVisible(x, y, isPipe = false) {
  const tx = Math.floor(x),
    ty = Math.floor(y);
  if (tx < 0 || tx >= MAP.WIDTH_TILES || ty < 0 || ty >= MAP.HEIGHT_TILES || !onScreen(x, y))
    return false;
  const i = ty * MAP.WIDTH_TILES + tx;
  return isPipe
    ? G.maskArr[i] > PIPE_VISIBILITY_THRESHOLD
    : G.maskArr[i] * G.lightArr[i] > LIT_TILE_VISIBILITY_THRESHOLD;
}

function isTutorialNeeded(tutorialId) {
  if (SETTINGS.tutorials) {
    return (
      !completedTutorials.has(tutorialId) &&
      currentTutorial !== tutorialId &&
      !tutorialQueue.includes(tutorialId)
    );
  }
  return !fallbackGuidesShown.has(tutorialId) && !fallbackGuideQueue.includes(tutorialId);
}

function candidates() {
  const result = [];
  const sealedJustNow = openLeakCountBeforeStep > 0 && G.openLeaks === 0;
  openLeakCountBeforeStep = G.openLeaks;
  if (sprintUsedSinceLastStep && isTutorialNeeded('sprint')) result.push('sprint');
  if (G.radar && isTutorialNeeded('radar')) result.push('radar');
  if (
    G.floor === 0 &&
    G.time >= WATER_TUTORIAL_AT_SECONDS - GUIDANCE_TIME_EPSILON &&
    isTutorialNeeded('water')
  )
    result.push('water');
  if (
    isTutorialNeeded('repair') &&
    G.leaks.some((leak) => !leak.fixed && tileVisible(leak.x + 0.5, leak.y + 0.5, true))
  )
    result.push('repair');
  if (
    isTutorialNeeded('lifeform') &&
    G.lifeforms.some((lifeform) => tileVisible(lifeform.x, lifeform.y))
  )
    result.push('lifeform');
  if (G.time >= AIR_TUTORIAL_AT_SECONDS - GUIDANCE_TIME_EPSILON && isTutorialNeeded('airsupply'))
    result.push('airsupply');
  if (sealedJustNow && isTutorialNeeded('doorCompass')) result.push('doorCompass');
  return result;
}

function displayNext() {
  currentTutorial = tutorialQueue.shift();
  if (!currentTutorial) return;
  tutorialSecondsRemaining = TUTORIAL_DURATION_SECONDS;
  showTutorialCard(currentTutorial, TUTORIALS[currentTutorial]);
  syncTutorialCountdown(tutorialSecondsRemaining);
  if (replayPending) {
    replayPending = false;
    replayAcknowledged = true;
    emit(EVENT.tutorialsReplayCardOpened);
  }
}

function clearTutorialCards() {
  tutorialQueue = [];
  currentTutorial = null;
  sprintUsedSinceLastStep = false;
  tutorialSecondsRemaining = 0;
  isHoveringTutorial = false;
  tutorialHasFocus = false;
  showTutorialOverlay(false);
}

function clearPending() {
  fallbackGuideQueue = [];
  clearTutorialCards();
  openLeakCountBeforeStep = 0;
}

/** Evaluates player guidance after a completed simulation step. */
export function tickGuidance(deltaSeconds = 0) {
  if (STATE !== 'play' || !G) return;
  if (isTraining()) return;
  const activeTutorial = currentTutorial;
  for (const tutorialId of candidates()) {
    if (!SETTINGS.tutorials) fallbackGuideQueue.push(tutorialId);
    else tutorialQueue.push(tutorialId);
  }
  sprintUsedSinceLastStep = false;
  if (!SETTINGS.tutorials && fallbackGuideQueue.length && !flashBusy()) {
    const tutorialId = fallbackGuideQueue.shift();
    fallbackGuidesShown.add(tutorialId);
    emit(EVENT.flash, { cat: 'guide', text: TUTORIALS[tutorialId].flash });
  }
  if (
    activeTutorial &&
    currentTutorial === activeTutorial &&
    !isHoveringTutorial &&
    !tutorialHasFocus
  ) {
    tutorialSecondsRemaining = Math.max(0, tutorialSecondsRemaining - deltaSeconds);
    if (tutorialSecondsRemaining < GUIDANCE_TIME_EPSILON) dismissTutorial();
    else syncTutorialCountdown(tutorialSecondsRemaining);
  }
  if (!currentTutorial && tutorialQueue.length && SETTINGS.tutorials) displayNext();
}

/** Dismisses a visible tutorial card or delegates the action to training. */
export function dismissTutorial(shouldDismiss = true) {
  if (STATE === 'play' && isTraining()) return coachAct(shouldDismiss);
  if (STATE !== 'play' || !currentTutorial) return false;
  if (!shouldDismiss) return true;
  completedTutorials.add(currentTutorial);
  saveCompletedTutorials();
  currentTutorial = null;
  if (tutorialQueue.length) displayNext();
  else {
    showTutorialOverlay(false);
    isHoveringTutorial = false;
    tutorialHasFocus = false;
  }
  return true;
}

/** Advances locked-door and first-floor door guidance once per frame. */
export function tickCues() {
  if (!G) return;
  const nowMs = performance.now();
  if (G.openLeaks > 0 && atDoor()) {
    if (doorPresenceStartedAtMs === null) doorPresenceStartedAtMs = nowMs;
    if (
      nowMs - doorPresenceStartedAtMs >= LOCKED_DOOR_CUE_DELAY_MS &&
      nowMs - lastLockedDoorCueAtMs >= LOCKED_DOOR_CUE_REPEAT_MS
    ) {
      lastLockedDoorCueAtMs = nowMs;
      emit(EVENT.flash, {
        cat: 'alert',
        text: `DOOR LOCKED — ${G.openLeaks} LEAK${G.openLeaks === 1 ? '' : 'S'} STILL OPEN`,
      });
    }
  } else doorPresenceStartedAtMs = null;
  if (G.floor === 0 && !firstFloorDoorCueShown && G.descend > FIRST_FLOOR_DOOR_PROGRESS_THRESHOLD) {
    firstFloorDoorCueShown = true;
    emit(EVENT.flash, { cat: 'guide', text: 'HOLD STILL AT THE DOOR UNTIL IT OPENS' });
  }
}

function atDoor() {
  if (!G || !G.plumber || !G.exitTiles) return false;
  const plumber = G.plumber;
  for (const exitTile of G.exitTiles) {
    if (
      Math.hypot(exitTile.x + 0.5 - plumber.x, exitTile.y + 0.5 - plumber.y) < DOOR_PROXIMITY_TILES
    )
      return true;
  }
  return false;
}

/** Emits the first cue when the plumber's own noise crosses LOUD. */
export function tickLoudFlash() {
  if (!announcedCues.has(LOUD_NOISE_CUE) && G && G.selfNoise >= NOISE.LOUD) {
    announcedCues.add(LOUD_NOISE_CUE);
    emit(EVENT.flash, { cat: 'danger', text: 'LOUD SOUND. A LIFEFORM MAY HEAR YOU' });
  }
}

/** Wires tutorial, hint, and training events into the guidance flow. */
export function bindGuidance() {
  completedTutorials = loadCompletedTutorials();
  fallbackGuidesShown = new Set();
  clearPending();
  bindTutorialCard({
    onDismiss: dismissTutorial,
    onHoverChange: (isHovering) => {
      isHoveringTutorial = isHovering;
    },
    onFocusChange: (hasFocus) => {
      tutorialHasFocus = hasFocus;
    },
  });
  on(EVENT.sprint, () => {
    sprintUsedSinceLastStep = true;
  });
  on(EVENT.runStart, () => {
    fallbackGuidesShown.clear();
    clearPending();
  });
  on(EVENT.floorBuilt, clearPending);
  on(EVENT.tutorialsReset, resetTutorials);
  on(EVENT.settingsChanged, tutorialSettingChanged);
  on(EVENT.state, stateChanged);
  on(EVENT.heard, lifeformHeard);
  on(EVENT.trainingStep, showTrainingStep);
  on(EVENT.trainingStepDone, trainingStepDone);
  on(EVENT.trainingCaught, showTrainingCaught);
  on(EVENT.trainingDone, trainingDone);
}

function resetTutorials() {
  try {
    localStorage.setItem(STORAGE_KEY, '[]');
  } catch (error) {
    console.warn('Could not reset tutorial history:', error);
    emit(EVENT.tutorialsResetResult, false);
    return;
  }
  completedTutorials.clear();
  replayPending = SETTINGS.tutorials;
  replayAcknowledged = false;
  clearTutorialCards();
  emit(EVENT.tutorialsResetResult, true);
  if (replayPending) emit(EVENT.tutorialsReplayStarted);
}

function tutorialSettingChanged(key) {
  if (key !== 'tutorials' && key !== '*') return;
  if (SETTINGS.tutorials) fallbackGuideQueue = [];
  else clearPending();
}

function stateChanged() {
  if (STATE === 'splash') {
    announcedCues.clear();
    firstFloorDoorCueShown = false;
    doorPresenceStartedAtMs = null;
    lastLockedDoorCueAtMs = -Infinity;
  }
  if (STATE === 'pause') {
    showTutorialOverlay(false);
    isHoveringTutorial = false;
    tutorialHasFocus = false;
  } else if (STATE === 'play') showTutorialOverlay(!!currentTutorial || isTraining());
  else clearPending();
}

const HEARD_CUE_BY_STATE = {
  RISING: 'SOMETHING WOKE UP',
  SEARCH: "IT KNOWS THERE'S SOMEONE HERE",
  HUNT: "IT'S COMING AFTER YOU",
};

function lifeformHeard({ to: nextState }) {
  const cue = HEARD_CUE_BY_STATE[nextState];
  if (cue && !announcedCues.has(nextState)) {
    announcedCues.add(nextState);
    emit(EVENT.flash, { cat: 'danger', text: cue });
  }
}

function trainingStepDone(stepId) {
  const step = TRAINING_STEPS.find((trainingStep) => trainingStep.id === stepId);
  if (step) emit(EVENT.flash, { cat: 'guide', text: `${step.title} DONE` });
}

function trainingDone() {
  saveTrainingRecord({ completed: true });
  hideTrainingCards();
  openTrainingComplete();
}
