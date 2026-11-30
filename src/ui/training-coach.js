/* The coach card for a training shift. It reuses the tutorial overlay, art and
   styling, so a lesson looks like any other tutorial card. The card is not
   modal: play keeps running behind it. The tutorial controller stays quiet
   during training, so the two never fight over the same overlay. */

import { TRAINING_STEPS } from '../config/training-steps.js';
import { skipTrainingStep } from '../game/training.js';
import { openTrainingComplete } from './training-pause.js';
import { saveTrainingRecord } from '../settings/training-store.js';
import { on, emit, EVENT } from '../util/events.js';
import { paintTutorial } from '../render/tutorial-art.js';

// 'step' while a lesson shows, 'caught' after a catch.
let mode = 'step';
let stepIndex = 0;
let collapsed = false;

const el = id => document.getElementById(id);
const usingTouch = () => !!(document.documentElement && document.documentElement.dataset.input === 'touch');

function setButton(label){
  // The countdown span is unused in training, so it stays empty.
  el('tutorial-label').textContent = label;
  el('tutorial-countdown').textContent = '';
}

function setCollapsed(value){
  collapsed = value;
  el('tutorial-card').setAttribute('data-collapsed', String(value));
  setButton(value ? 'SHOW' : 'HIDE');
}

// Progress ticks: one per lesson. Done ticks are green, the active one yellow.
function paintTicks(doneCount, activeIndex){
  const box = el('training-ticks');
  box.hidden = false;
  box.innerHTML = '';
  TRAINING_STEPS.forEach((_, i) => {
    const tick = document.createElement('i');
    tick.className = i < doneCount ? 'done' : i === activeIndex ? 'current' : '';
    box.appendChild(tick);
  });
}

function paintCard(title, text, artId){
  el('tutorial-title').textContent = title;
  el('tutorial-text').textContent = text;
  paintTutorial(el('tutorial-art'), artId);
  el('tutorial-overlay').hidden = false;
}

// Skip is offered during a lesson, except the last one: the door cannot be skipped.
function showSkip(visible){
  el('training-skip').hidden = !visible;
}

function renderStep(){
  const step = TRAINING_STEPS[stepIndex];
  if (!step) return;
  mode = 'step';
  paintCard(`STEP ${stepIndex + 1}/${TRAINING_STEPS.length} · ${step.title}`,
    usingTouch() ? step.touch : step.kbm, step.art);
  paintTicks(stepIndex, stepIndex);
  setCollapsed(false);
  showSkip(stepIndex < TRAINING_STEPS.length - 1);
}

function renderCaught(){
  mode = 'caught';
  showSkip(false);
  paintCard('CAUGHT · NO CREW LOST',
    'A lifeform reached you. In a real shift this costs a crew member. Your progress is kept. Try again.',
    'lifeform');
  paintTicks(stepIndex, stepIndex);
  setCollapsed(false);
  setButton('TRY AGAIN');
}

/**
 * The coach's share of ENTER, CLOSE and key repeats during training.
 * A repeated key does nothing, so holding ENTER cannot skip a lesson.
 *
 * @param {boolean} dismiss - false for a key repeat.
 * @returns {boolean} true: the coach handled the key.
 */
export function coachAct(dismiss = true){
  if (!dismiss) return true;
  if (mode === 'step') setCollapsed(!collapsed);
  else if (mode === 'caught') renderStep();
  return true;
}

/**
 * Wires the coach to the training events. Called once at boot.
 *
 * @returns {void}
 */
export function bindTrainingCoach(){
  el('training-skip').onclick = () => { skipTrainingStep(); };
  on(EVENT.trainingStep, id => {
    const index = TRAINING_STEPS.findIndex(step => step.id === id);
    if (index < 0) return;
    stepIndex = index;
    renderStep();
  });
  on(EVENT.trainingStepDone, id => {
    const step = TRAINING_STEPS.find(s => s.id === id);
    if (step) emit(EVENT.flash, { cat: 'guide', text: `${step.title} DONE` });
  });
  on(EVENT.trainingCaught, renderCaught);
  // The door ends the lesson card and opens the completion screen (START A SHIFT or MAIN MENU).
  on(EVENT.trainingDone, () => {
    saveTrainingRecord({ completed: true });
    el('tutorial-overlay').hidden = true;
    el('training-ticks').hidden = true;
    openTrainingComplete();
  });
}
