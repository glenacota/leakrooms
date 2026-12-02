import {
  dismissClear,
  retryFloor,
  rollRunSeed,
  lives,
  STATE,
  armReset,
  resetArmed,
  resetRun,
  isTraining,
} from '../game/run.js';
import {
  activateMenu,
  beginShift,
  beginTrainingFromTitle,
  returnToOrder,
  skipTrainingOffer,
} from './splash.js';
import { exitTraining, isTrainingFinished } from '../game/training.js';
import { togglePause } from './pause.js';
import { setBinderTab } from './binder.js';
import { toggleFullscreen, dismissHint } from './fullscreen.js';
import { resetSettings } from '../settings/store.js';
import { syncSettingsUI } from './settings-panel.js';
import { openLeaderboard } from './leaderboard.js';

/* Attaches the buttons and screen clicks to the run functions that do the
   work. This function is the only place where that wiring happens. Adding the
   same listener twice is not harmless: one click on the title screen would
   advance twice and skip the work order. */
export function bindButtons() {
  document.getElementById('btn-start').onclick = () => beginShift();
  document.getElementById('btn-descend').onclick = () => dismissClear();
  document.getElementById('btn-retry').onclick = () => {
    if (STATE === 'dead' && lives <= 0) {
      returnToOrder();
      return;
    }
    retryFloor();
  };
  document.getElementById('btn-again').onclick = () => {
    rollRunSeed();
    returnToOrder();
  };
  /* The pause screen's way back into the run for a player with no ESC key.
     It only acts on the pause screen: togglePause() would also START a pause
     from play, which a RESUME button must never do. */
  document.getElementById('btn-resume').onclick = () => {
    if (STATE === 'pause') togglePause();
  };

  /* The fullscreen button and the tip's dismiss buttons. Both are touch-only
     and both act on click, which is the gesture fullscreen needs. */
  document.getElementById('btn-fullscreen').onclick = () => {
    toggleFullscreen();
  };
  for (const id of ['btn-hint-title', 'btn-hint-pause'])
    document.getElementById(id).onclick = () => dismissHint();

  /* The title menu buttons open the binder. A click on the title background
     does nothing: the menu is the only way in. */
  for (const menuButton of document.querySelectorAll('[data-menu]'))
    menuButton.onclick = () => activateMenu(menuButton.dataset.menu);
  for (const leaderboardButton of document.querySelectorAll('[data-open-leaderboard]'))
    leaderboardButton.onclick = () =>
      openLeaderboard(leaderboardButton.dataset.terms, leaderboardButton.dataset.returnScreen);

  const resetSettingsBtn = document.getElementById('btn-settings-reset');
  if (resetSettingsBtn)
    resetSettingsBtn.onclick = () => {
      resetSettings({ keepTerms: true });
      syncSettingsUI();
    };
  for (const binderTabButton of document.querySelectorAll('[data-binder-tab]'))
    binderTabButton.onclick = () => setBinderTab(binderTabButton.dataset.binderTab);
  const resetRunBtn = document.getElementById('btn-reset-run');
  if (resetRunBtn)
    resetRunBtn.onclick = () => {
      if (!resetArmed) {
        armReset();
        return;
      }
      // In training the same two-step button leaves the shift without a crew loss or a record.
      if (isTraining()) exitTraining();
      else resetRun();
    };
  // The training pause screen: resume, start a shift (leave training for the order), or the menu.
  document.getElementById('btn-tp-resume').onclick = () => {
    if (STATE === 'pause' && !isTrainingFinished()) togglePause();
  };
  document.getElementById('btn-tp-shift').onclick = () => {
    exitTraining();
    returnToOrder();
  };
  document.getElementById('btn-tp-menu').onclick = () => {
    exitTraining();
  };
  const trainingStartButton = document.getElementById('btn-training-start');
  if (trainingStartButton) trainingStartButton.onclick = beginTrainingFromTitle;
  const trainingSkipButton = document.getElementById('btn-training-skip');
  if (trainingSkipButton) trainingSkipButton.onclick = skipTrainingOffer;
}
