/* The training record: whether the first-PLAY offer was answered and whether a
   training shift was completed. Kept under its own key, so RESET SETTINGS and the
   tutorial history never touch it. Storage can be blocked (private windows), so a
   failed read counts as "not offered yet" and a failed write is reported, not thrown. */

const STORAGE_KEY = 'leakrooms.training.v1';

/** @returns {{offered: boolean, completed: boolean}} */
export function loadTrainingRecord() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { offered: false, completed: false };
    const value = JSON.parse(raw);
    return { offered: value.offered === true, completed: value.completed === true };
  } catch (error) {
    return { offered: false, completed: false };
  }
}

/**
 * Merges fields into the training record.
 *
 * @param {{offered?: boolean, completed?: boolean}} patch
 * @returns {boolean} false if the browser refused to store it.
 */
export function saveTrainingRecord(patch) {
  const next = { ...loadTrainingRecord(), ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return true;
  } catch (error) {
    console.warn('Could not save training record:', error);
    return false;
  }
}
