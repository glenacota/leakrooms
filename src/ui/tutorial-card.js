import { paintTutorial } from '../render/tutorial-art.js';

const el = id => document.getElementById(id);

/** Paints a regular tutorial card without owning its timing or completion. */
export function showTutorialCard(id, tutorial){
  el('tutorial-title').textContent = tutorial.title;
  el('tutorial-text').textContent = tutorial.text;
  paintTutorial(el('tutorial-art'), id);
  el('tutorial-overlay').hidden = false;
}

/** Updates the visible countdown for the active tutorial card. */
export function syncTutorialCountdown(remaining){
  const countdown = el('tutorial-countdown');
  const text = `[${Math.ceil(remaining)}s]`;
  if (countdown.textContent !== text) countdown.textContent = text;
}

/** Shows or hides the shared tutorial and training card. */
export function showTutorialOverlay(visible){
  el('tutorial-overlay').hidden = !visible;
}

/** Binds card interactions to the guidance flow. */
export function bindTutorialCard({ dismiss, hover, focus }){
  el('tutorial-continue').onclick = () => dismiss();
  const card = el('tutorial-overlay');
  card.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') hover(true); });
  card.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') hover(false); });
  card.addEventListener('focusin', () => focus(true));
  card.addEventListener('focusout', e => focus(!!e.relatedTarget && card.contains(e.relatedTarget)));
}
