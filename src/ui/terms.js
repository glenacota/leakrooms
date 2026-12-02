import { currentTerms, setOption } from '../settings/store.js';
import { DIFFICULTIES } from '../config/presets.js';

/* ============================================================
   THE TERMS OF THE SHIFT (difficulty)
   The terms are chosen on the shift-mode settings page, before the run
   starts, and not while paused. Changing them mid-run would rewrite the clock,
   repair time and chase speed under a floor already being played, while the
   number of lives was fixed at the start.

   The chooser is visible on the shift-mode settings page, and whatever it
   shows when the player clocks in is what the run is built with.

   The value is saved, so a returning player sees their last choice, and a new
   player sees NORMAL. paintTerms() is the one place the derived text is
   written, and syncSettingsUI() calls it, so every way the value can change
   (the chooser, the number keys, RESET SETTINGS, a reloaded save) leaves the
   note, the pause page and the field manual showing the same thing.
   ============================================================ */

/* Turns seconds into words for the field manual: 240 is "4 minutes", 150 is
   "2 minutes 30 seconds". */
export function proseClock(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.round(seconds % 60);
  const minuteText = minutes ? `${minutes} minute${minutes === 1 ? '' : 's'}` : '';
  const secondText = remainingSeconds
    ? `${remainingSeconds} second${remainingSeconds === 1 ? '' : 's'}`
    : '';
  return [minuteText, secondText].filter(Boolean).join(' ') || 'no time at all';
}

// A clock as the HUD writes it: 150 is "2:30".
function clockWords(seconds) {
  return `${seconds / 60} min`;
}

/* Writes the current terms into every place that shows them: the note under
   the chooser, the pause page, and the clock and seal times in the field
   manual. */
export function paintTerms() {
  const terms = currentTerms();
  const setText = (id, text) => {
    const element = document.getElementById(id);
    if (element) element.textContent = text;
  };
  setText('pause-terms', terms.label);
  setText('manual-repair', `${terms.repairTime} sec`);
  setText(
    'note-difficulty',
    `${terms.lives} crew member${terms.lives === 1 ? '' : 's'} \u00b7 ${clockWords(terms.clock)} air supply per floor \u00b7 ${terms.repairTime} sec to seal a leak`
  );
}

/**
 * Handles a key press on the shift-mode settings page. The number keys pick
 * terms (in DIFFICULTIES order). The arrow keys turn the binder pages.
 *
 * @param {KeyboardEvent} e
 * @returns {boolean} true if the key was one of the chooser's.
 */
export function handleTermsKey(event) {
  const difficultyKeys = Object.keys(DIFFICULTIES);
  const selectedIndex = Number(event.key) - 1;
  if (/^[1-9]$/.test(event.key) && selectedIndex < difficultyKeys.length) {
    setOption('difficulty', difficultyKeys[selectedIndex]);
    event.preventDefault();
    return true;
  }
  return false;
}
