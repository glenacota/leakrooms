import test from 'node:test';
import assert from 'node:assert/strict';
import { loadGame } from '../helpers/harness.js';
import { loadTrainingRecord, saveTrainingRecord } from '../../src/settings/training-store.js';
import { skipTrainingOffer } from '../../src/ui/splash.js';
import { isTraining } from '../../src/game/run.js';
import { exitTraining } from '../../src/game/training.js';

globalThis.location = { search: '?input=touch' };
const { A, els } = await loadGame();

const KEY = 'leakrooms.training.v1';
const shown = (id) => !els['screen-' + id].hidden;

test('the training record starts empty and survives a save', () => {
  localStorage.removeItem(KEY);
  assert.deepEqual(loadTrainingRecord(), { offered: false, completed: false });
  saveTrainingRecord({ offered: true });
  assert.deepEqual(loadTrainingRecord(), { offered: true, completed: false });
});

test('a blocked store reads as not offered and reports a failed save', () => {
  const real = globalThis.localStorage;
  globalThis.localStorage = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
  };
  try {
    assert.deepEqual(loadTrainingRecord(), { offered: false, completed: false });
    assert.equal(saveTrainingRecord({ offered: true }), false);
  } finally {
    globalThis.localStorage = real;
  }
});

test('the first PLAY offers training before the binder opens', () => {
  localStorage.removeItem(KEY);
  A.activateMenu('start');
  assert.equal(shown('training'), true);
  assert.equal(shown('binder'), false);
});

test('SKIP remembers the answer and opens the Order page', () => {
  skipTrainingOffer();
  assert.equal(loadTrainingRecord().offered, true);
  assert.equal(shown('binder'), true);
});

test('after an answer, PLAY goes straight to the binder', () => {
  A.backSplash();
  A.activateMenu('start');
  assert.equal(shown('training'), false);
  assert.equal(shown('binder'), true);
});

test('the TRAINING menu entry starts a shift without the offer', () => {
  A.backSplash();
  A.activateMenu('training');
  assert.equal(isTraining(), true);
  assert.equal(shown('training'), false);
  exitTraining();
});
