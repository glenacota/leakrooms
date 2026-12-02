import test from 'node:test';
import assert from 'node:assert/strict';
import { loadGame } from '../helpers/harness.js';
import { caught, doorCycled, isTraining, STATE } from '../../src/game/run.js';
import { togglePause } from '../../src/ui/pause.js';
import {
  currentStepId,
  exitTraining,
  isTrainingFinished,
  startTraining,
  tickTraining,
} from '../../src/game/training.js';
import { coachAct } from '../../src/ui/training-coach.js';
import { updateHUD } from '../../src/ui/hud.js';

globalThis.location = { search: '?input=touch' };
const { G } = await loadGame();

const title = () => document.getElementById('tutorial-title').textContent;
const overlayShown = () => document.getElementById('tutorial-overlay').hidden === false;

test('the coach shows the first lesson when a training shift starts', () => {
  startTraining();
  assert.equal(overlayShown(), true);
  assert.equal(title(), 'STEP 1/8 · MOVE');
  // The HUD writes on its own frame, so the test runs one update to see the chip.
  updateHUD();
  assert.equal(document.getElementById('lbl-crew').textContent, 'TRAINING');
  assert.equal(document.getElementById('val-lives').textContent, '1/8');
});

test('completing a lesson moves the coach to the next one', () => {
  // The card must stay up for MIN_SHOW_SECONDS before the lesson can complete.
  for (let i = 0; i < 100; i++) tickTraining(1 / 60);
  for (let i = 0; i < 14; i++) {
    G.plumber.x += 0.5;
    tickTraining(1 / 60);
  }
  assert.equal(currentStepId(), 'sprint');
  assert.equal(title(), 'STEP 2/8 · SPRINT');
});

test('a catch shows the non-lethal card, and TRY AGAIN returns to the lesson', () => {
  caught();
  assert.equal(title(), 'CAUGHT · NO CREW LOST');
  coachAct();
  assert.equal(title(), 'STEP 2/8 · SPRINT');
});

test('HIDE collapses the card to its title, and a key repeat does nothing', () => {
  coachAct(true);
  const card = document.getElementById('tutorial-card');
  assert.equal(card.getAttribute('data-collapsed'), 'true');
  coachAct(false);
  assert.equal(card.getAttribute('data-collapsed'), 'true');
  coachAct(true);
  assert.equal(card.getAttribute('data-collapsed'), 'false');
});

test('the door opens the completion screen, with the shift still open behind it', () => {
  doorCycled();
  assert.equal(isTraining(), true);
  assert.equal(isTrainingFinished(), true);
  assert.equal(STATE, 'pause');
  assert.equal(document.getElementById('tutorial-overlay').hidden, true);
  assert.equal(document.getElementById('tp-title').textContent, 'TRAINING COMPLETE');
  assert.equal(document.getElementById('btn-tp-resume').hidden, true);
  // Escape on the completion screen leaves for the menu and does not resume play.
  togglePause();
  assert.equal(isTraining(), false);
  assert.equal(STATE, 'splash');
});

test('Escape in a training shift opens the training pause screen, not the binder', () => {
  startTraining();
  togglePause();
  assert.equal(STATE, 'pause');
  assert.equal(document.getElementById('screen-training-pause').hidden, false);
  assert.equal(document.getElementById('btn-tp-resume').hidden, false);
  assert.equal(document.getElementById('tp-title').textContent, 'TRAINING PAUSED');
  togglePause();
  assert.equal(STATE, 'play');
  exitTraining();
});
