/* The coach card for a training shift. It reuses the tutorial overlay, art and
   styling, so a lesson looks like any other tutorial card. The card is not
   modal: play keeps running behind it. The guidance flow yields the shared
   overlay during training. */

import { TRAINING_STEPS } from '../config/training-steps.js';
import { skipTrainingStep } from '../game/training.js';
import { paintTutorial } from '../render/tutorial-art.js';

// 'step' while a lesson shows, 'caught' after a catch.
let coachCardMode = 'step';
let stepIndex = 0;
let collapsed = false;

const el = (id) => document.getElementById(id);
const isTouchInput = () =>
  !!(document.documentElement && document.documentElement.dataset.input === 'touch');

function setTutorialButtonLabel(label) {
  // The countdown span is unused in training, so it stays empty.
  el('tutorial-label').textContent = label;
  el('tutorial-countdown').textContent = '';
}

function setCollapsed(isCollapsed) {
  collapsed = isCollapsed;
  el('tutorial-card').setAttribute('data-collapsed', String(isCollapsed));
  setTutorialButtonLabel(isCollapsed ? 'SHOW' : 'HIDE');
}

// Progress ticks: one per lesson. Done ticks are green, the active one yellow.
function paintTicks(completedStepCount, activeStepIndex) {
  const tickContainer = el('training-ticks');
  tickContainer.hidden = false;
  tickContainer.innerHTML = '';
  TRAINING_STEPS.forEach((_, index) => {
    const tick = document.createElement('i');
    tick.className =
      index < completedStepCount ? 'done' : index === activeStepIndex ? 'current' : '';
    tickContainer.appendChild(tick);
  });
}

function paintCard(title, text, artId) {
  el('tutorial-title').textContent = title;
  el('tutorial-text').textContent = text;
  paintTutorial(el('tutorial-art'), artId);
  el('tutorial-overlay').hidden = false;
}

// Skip is offered during a lesson, except the last one: the door cannot be skipped.
function showSkip(isVisible) {
  el('training-skip').hidden = !isVisible;
}

export function showTrainingStep(stepId) {
  const nextStepIndex = TRAINING_STEPS.findIndex((step) => step.id === stepId);
  if (nextStepIndex < 0) return;
  stepIndex = nextStepIndex;
  const step = TRAINING_STEPS[stepIndex];
  coachCardMode = 'step';
  paintCard(
    `STEP ${stepIndex + 1}/${TRAINING_STEPS.length} · ${step.title}`,
    isTouchInput() ? step.touch : step.kbm,
    step.art
  );
  paintTicks(stepIndex, stepIndex);
  setCollapsed(false);
  showSkip(stepIndex < TRAINING_STEPS.length - 1);
}

export function showTrainingCaught() {
  coachCardMode = 'caught';
  showSkip(false);
  paintCard(
    'CAUGHT · NO CREW LOST',
    'A lifeform reached you. In a real shift this costs a crew member. Your progress is kept. Try again.',
    'lifeform'
  );
  paintTicks(stepIndex, stepIndex);
  setCollapsed(false);
  setTutorialButtonLabel('TRY AGAIN');
}

/**
 * The coach's share of ENTER, CLOSE and key repeats during training.
 * A repeated key does nothing, so holding ENTER cannot skip a lesson.
 *
 * @param {boolean} dismiss - false for a key repeat.
 * @returns {boolean} true: the coach handled the key.
 */
export function coachAct(shouldDismiss = true) {
  if (!shouldDismiss) return true;
  if (coachCardMode === 'step') setCollapsed(!collapsed);
  else if (coachCardMode === 'caught') showTrainingStep(TRAINING_STEPS[stepIndex].id);
  return true;
}

/** Hides the training card when the training shift ends. */
export function hideTrainingCards() {
  el('tutorial-overlay').hidden = true;
  el('training-ticks').hidden = true;
}

/** Binds the coach's skip action. The guidance flow owns training event handoffs. */
export function bindTrainingCoach() {
  el('training-skip').onclick = () => {
    skipTrainingStep();
  };
}
