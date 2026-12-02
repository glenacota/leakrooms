import { paintTutorial } from '../render/tutorial-art.js';

const el = (id) => document.getElementById(id);

/** Paints a regular tutorial card without owning its timing or completion. */
export function showTutorialCard(tutorialId, tutorial) {
  el('tutorial-title').textContent = tutorial.title;
  el('tutorial-text').textContent = tutorial.text;
  paintTutorial(el('tutorial-art'), tutorialId);
  el('tutorial-overlay').hidden = false;
}

/** Updates the visible countdown for the active tutorial card. */
export function syncTutorialCountdown(secondsRemaining) {
  const countdown = el('tutorial-countdown');
  const countdownLabel = `[${Math.ceil(secondsRemaining)}s]`;
  if (countdown.textContent !== countdownLabel) countdown.textContent = countdownLabel;
}

/** Shows or hides the shared tutorial and training card. */
export function showTutorialOverlay(isVisible) {
  el('tutorial-overlay').hidden = !isVisible;
}

/** Binds card interactions to the guidance flow. */
export function bindTutorialCard({ onDismiss, onHoverChange, onFocusChange }) {
  el('tutorial-continue').onclick = () => onDismiss();
  const card = el('tutorial-overlay');
  card.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'touch') onHoverChange(true);
  });
  card.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'touch') onHoverChange(false);
  });
  card.addEventListener('focusin', () => onFocusChange(true));
  card.addEventListener('focusout', (event) => {
    onFocusChange(!!event.relatedTarget && card.contains(event.relatedTarget));
  });
}
