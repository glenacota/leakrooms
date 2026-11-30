import test from 'node:test';
import assert from 'node:assert/strict';
import { loadGame } from '../helpers/harness.js';
import { caught, doorCycled, isTraining } from '../../src/game/run.js';
import { currentStepId, exitTraining, startTraining, tickTraining } from '../../src/game/training.js';
import { coachAct } from '../../src/ui/training-coach.js';
import { updateHUD } from '../../src/ui/hud.js';

globalThis.location = { search:'?input=touch' };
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
  for (let i = 0; i < 14; i++){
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

test('the door shows the completion card, and its button leaves training', () => {
  doorCycled();
  assert.equal(title(), 'TRAINING COMPLETE');
  coachAct();
  assert.equal(isTraining(), false);
});
