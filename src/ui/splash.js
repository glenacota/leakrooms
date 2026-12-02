import { Audio_ } from '../audio/index.js';
import { setState, startRun, STATE } from '../game/run.js';
import { startTraining } from '../game/training.js';
import { loadTrainingRecord, saveTrainingRecord } from '../settings/training-store.js';
import { openBinder } from './binder.js';
import { currentTerms } from '../settings/store.js';
import { openLeaderboard } from './leaderboard.js';
import { showScreen } from './dom.js';
import { on, EVENT } from '../util/events.js';

/* Starts or stops the ambient room sound to match the current state. */
export function syncAmbience() {
  Audio_.ambience(STATE === 'splash' || STATE === 'binder' || STATE === 'clear');
}

/* The title menu routes to a shift, training, or the leaderboard. */
export const TITLE_MENU = ['start', 'training', 'leaderboard'];
export let menuIndex = 0;

function paintMenu() {
  TITLE_MENU.forEach((menuEntry, index) => {
    const menuButton = document.getElementById('menu-' + menuEntry);
    if (menuButton) {
      const isSelected = index === menuIndex;
      menuButton.classList.toggle('sel', isSelected);
      menuButton.setAttribute('aria-current', String(isSelected));
    }
  });
}

/** Moves the title menu selection, wrapping at the ends. @param {number} delta */
export function moveMenu(delta) {
  menuIndex = (menuIndex + delta + TITLE_MENU.length) % TITLE_MENU.length;
  paintMenu();
}

/** Sets the title menu selection by name or index. @param {string|number} which */
export function selectMenu(menuEntryOrIndex) {
  const selectedIndex =
    typeof menuEntryOrIndex === 'number' ? menuEntryOrIndex : TITLE_MENU.indexOf(menuEntryOrIndex);
  if (selectedIndex >= 0) {
    menuIndex = selectedIndex;
    paintMenu();
  }
}

function openShiftBinder(tabName) {
  setState('binder');
  openBinder('shift', tabName);
  showScreen('binder');
  syncAmbience();
}

/** Opens the binder from the title for the selected (or given) menu entry. @param {string} [entry] */
export function activateMenu(menuEntry) {
  if (STATE !== 'splash') return;
  if (menuEntry) selectMenu(menuEntry);
  const selectedMenuEntry = TITLE_MENU[menuIndex];
  if (selectedMenuEntry === 'leaderboard') {
    openLeaderboard(currentTerms().label, 'splash');
  } else if (selectedMenuEntry === 'training') {
    beginTrainingFromTitle();
  } else if (!loadTrainingRecord().offered) {
    // The first PLAY offers training once. Either answer is remembered.
    showTrainingOffer();
  } else {
    openShiftBinder('order');
  }
}

/** Shows the one-time training offer that comes before the first PLAY. */
export function showTrainingOffer() {
  showScreen('training');
}

/** START TRAINING, from the offer or the menu entry. */
export function beginTrainingFromTitle() {
  saveTrainingRecord({ offered: true });
  startTraining();
  syncAmbience();
}

/** SKIP from the offer: remember the answer, then open the Order page as PLAY would. */
export function skipTrainingOffer() {
  saveTrainingRecord({ offered: true });
  returnToOrder();
}

/** Returns to the start binder on the Order tab. */
export function returnToOrder() {
  openShiftBinder('order');
}

/** BEGIN MISSION: starts the run. */
export function beginShift() {
  startRun();
  syncAmbience();
}

// ESC returns from end and binder screens to the title.
export function backSplash() {
  if (STATE === 'binder' || STATE === 'dead' || STATE === 'win') {
    setState('splash');
    showScreen('splash');
    syncAmbience();
    return true;
  }
  return false;
}

/* Wires the state listener for ambience: the room bed follows the run state. */
export function bindStateAmbience() {
  on(EVENT.state, () => syncAmbience());
}
