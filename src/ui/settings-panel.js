import { DIFFICULTIES } from '../config/presets.js';
import { applyDifficulty } from '../config/tuning.js';
import { SETTINGS, setOption, currentTerms } from '../settings/store.js';
import { SETTINGS_SCHEMA } from '../settings/schema.js';
import { emit, on, EVENT } from '../util/events.js';
import { repaintDirty } from '../util/repaint.js';
import { G } from '../sim/state.js';
import { Audio_ } from '../audio/index.js';
import { paintTerms } from './terms.js';
import { tutorialReplayState, resetTutorialReplayStatus } from './guidance.js';

export { resetTutorialReplayStatus };

/* The buttons for each segmented row (value and label pairs). They are listed
   here and not in the HTML, so the allowed values and their labels cannot
   drift apart. */
export const SEGMENTS = {
  difficulty: Object.keys(DIFFICULTIES).map((key) => [key, DIFFICULTIES[key].label]),
  waterHue: [
    ['slate', 'SLATE'],
    ['teal', 'TEAL'],
    ['violet', 'VIOLET'],
    ['grey', 'GREY'],
  ],
  shake: [
    ['off', 'OFF'],
    ['reduced', 'REDUCED'],
    ['full', 'FULL'],
  ],
  flash: [
    ['true', 'ON'],
    ['false', 'OFF'],
  ],
  tutorials: [
    ['true', 'ON'],
    ['false', 'OFF'],
  ],
  touchHud: [
    ['auto', 'AUTO'],
    ['always', 'ALWAYS'],
    ['minimal', 'MINIMAL'],
  ],
  touchSide: [
    ['left', 'LEFT'],
    ['right', 'RIGHT'],
  ],
  haptics: [
    ['true', 'ON'],
    ['false', 'OFF'],
  ],
  fullscreen: [
    ['auto', 'AUTO'],
    ['off', 'OFF'],
  ],
  sprintPush: [
    ['light', 'LIGHT'],
    ['normal', 'NORMAL'],
    ['firm', 'FIRM'],
  ],
};

/* Builds and wires the settings controls from the empty rows in index.html.
   Called once at boot. The settings are pages of the pause screen, so there is
   no separate settings screen to return from: ESC steps from the briefing back
   to the settings page. */
export function buildSettingsUI() {
  for (const settingsRow of document.querySelectorAll('.seg[data-opt]')) {
    const settingKey = settingsRow.dataset.opt;
    const options = SEGMENTS[settingKey] || [];
    settingsRow.innerHTML = '';
    for (const [value, label] of options) {
      const button = document.createElement('button');
      button.textContent = label;
      button.dataset.value = String(value);
      button.className = 'btn btn--ghost btn--compact touch-target';
      button.onclick = () =>
        setOption(
          settingKey,
          SETTINGS_SCHEMA[settingKey].type === 'enum' ? value : value === 'true'
        );
      settingsRow.appendChild(button);
    }
  }
  for (const slider of document.querySelectorAll('input[type=range][data-opt]')) {
    const settingKey = slider.dataset.opt;
    slider.addEventListener('input', () => setOption(settingKey, parseFloat(slider.value)));
  }

  document.getElementById('btn-reset-tutorials').onclick = () => emit(EVENT.tutorialsReset);
  on(EVENT.tutorialsResetResult, (success) => {
    let message = 'COULD NOT REPLAY TUTORIALS. CHECK BROWSER STORAGE AND TRY AGAIN.';
    if (success) {
      const replay = tutorialReplayState();
      message = replay.pending
        ? 'Tutorials will reappear as mechanics arise.'
        : 'Tutorial cards appear as mechanics arise.';
    }
    document.getElementById('tutorials-reset-status').textContent = message;
  });
  on(EVENT.tutorialsReplayStarted, () => {
    const replay = document.getElementById('btn-reset-tutorials');
    const status = document.getElementById('tutorials-reset-status');
    if (replay) replay.disabled = true;
    if (status) status.textContent = 'Tutorials will reappear as mechanics arise.';
  });
  on(EVENT.tutorialsReplayCardOpened, () => {
    const replay = document.getElementById('btn-reset-tutorials');
    const status = document.getElementById('tutorials-reset-status');
    if (replay) replay.disabled = false;
    if (status) status.textContent = 'TUTORIAL CARD OPENED.';
  });
}

/* Makes every control show the current settings: slider positions, which
   segmented button is pressed, and the difficulty stamps and note. Called after
   any change to the settings. */
export function syncSettingsUI() {
  for (const slider of document.querySelectorAll('input[type=range][data-opt]')) {
    const settingValue = SETTINGS[slider.dataset.opt];
    if (settingValue !== undefined && Number(slider.value) !== settingValue)
      slider.value = settingValue;
  }
  for (const settingsRow of document.querySelectorAll('.seg[data-opt]')) {
    const currentValue = String(SETTINGS[settingsRow.dataset.opt]);
    for (const button of settingsRow.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.value === currentValue));
    }
  }
  const replayButton = document.getElementById('btn-reset-tutorials');
  const status = document.getElementById('tutorials-reset-status');
  const replayState = tutorialReplayState();
  if (replayButton) replayButton.disabled = !SETTINGS.tutorials || replayState.pending;
  if (status) {
    if (!SETTINGS.tutorials) {
      status.textContent = 'Turn on tutorial cards to replay them during play.';
    } else if (replayState.pending)
      status.textContent = 'Tutorials will reappear as mechanics arise.';
    else if (replayState.acknowledged) status.textContent = 'TUTORIAL CARD OPENED.';
    else status.textContent = 'Tutorial cards appear as mechanics arise.';
  }
  // The difficulty text in three places is painted from here, so they always match.
  paintTerms();
}

/* Copies saved difficulty, volume, mute, and ambience settings into the live
   game. Runs at boot and every time a setting changes. */
export function applySettings() {
  applyDifficulty(currentTerms());
  Audio_.setMaster(SETTINGS.master);
  Audio_.setMuted(SETTINGS.muted);
  Audio_.setBeds(SETTINGS.ambience);
}

/* Wires the settings listener: water tint changes repaint the water surface,
   then settings are applied and the settings UI re-synced. */
export function bindSettings() {
  on(EVENT.settingsChanged, (settingKey) => {
    if ((settingKey === '*' || settingKey === 'waterHue' || settingKey === 'waterContrast') && G)
      repaintDirty.water = true;
    applySettings();
    syncSettingsUI();
  });
}
