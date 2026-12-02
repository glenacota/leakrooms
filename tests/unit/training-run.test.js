import test from 'node:test';
import assert from 'node:assert/strict';
import { loadGame } from '../helpers/harness.js';
import { FLOOR_CLOCK, REPAIR_TIME } from '../../src/config/tuning.js';
import { setOption } from '../../src/settings/store.js';
import {
  caught,
  doorCycled,
  floorIdx,
  lives,
  outOfTime,
  STATE,
  isTraining,
  setTraining,
} from '../../src/game/run.js';
import {
  currentStepId,
  exitTraining,
  startTraining,
  tickTraining,
} from '../../src/game/training.js';
import { on, EVENT } from '../../src/util/events.js';

globalThis.location = { search: '?input=touch' };
const { G } = await loadGame();

function seen(eventName) {
  const hits = [];
  on(eventName, (...args) => hits.push(args));
  return hits;
}

test('a training shift starts on floor 0 with one dormant sleeper and no spawner lifeforms', () => {
  startTraining();
  assert.equal(isTraining(), true);
  assert.equal(STATE, 'play');
  assert.equal(G.lifeforms.length, 1);
  assert.equal(G.lifeforms[0].state, 'DORMANT');
  exitTraining();
});

test('a catch in training is non-lethal: no crew is lost and the plumber returns to the checkpoint', () => {
  startTraining();
  const livesBefore = lives;
  const checkpoint = { x: G.plumber.x, y: G.plumber.y };
  G.plumber.x += 3;
  const caughtEvents = seen(EVENT.trainingCaught);
  caught();
  assert.equal(caughtEvents.length, 1);
  assert.equal(STATE, 'play');
  assert.equal(lives, livesBefore);
  assert.equal(G.plumber.x, checkpoint.x);
  assert.equal(G.plumber.y, checkpoint.y);
  assert.equal(G.lifeforms[0].state, 'DORMANT');
  exitTraining();
});

test('running out of air is ignored in training', () => {
  startTraining();
  const before = STATE;
  outOfTime();
  assert.equal(STATE, before);
  assert.equal(isTraining(), true);
  exitTraining();
});

test('a cycled door in training ends the lesson without moving to a next floor', () => {
  startTraining();
  const floorBefore = floorIdx;
  const done = seen(EVENT.trainingDone);
  doorCycled();
  assert.equal(done.length, 1);
  assert.equal(floorIdx, floorBefore);
  exitTraining();
});

test('the air supply is held full while training runs', () => {
  startTraining();
  G.clock = 1;
  tickTraining(1 / 60);
  assert.equal(G.clock, FLOOR_CLOCK);
  exitTraining();
});

test('exiting restores the normal run mode', () => {
  startTraining();
  exitTraining();
  assert.equal(isTraining(), false);
  assert.equal(STATE, 'splash');
  setTraining(false);
});

test('walking six tiles completes the move lesson and opens the sprint lesson', () => {
  startTraining();
  assert.equal(currentStepId(), 'move');
  // The card must stay up for MIN_SHOW_SECONDS before the lesson can complete.
  for (let i = 0; i < 100; i++) tickTraining(1 / 60);
  // Small steps, as the real plumber moves: a teleport would not count as walking.
  for (let i = 0; i < 14; i++) {
    G.plumber.x += 0.5;
    tickTraining(1 / 60);
  }
  assert.equal(currentStepId(), 'sprint');
  exitTraining();
});

test('a lesson cannot complete before its card has been up for MIN_SHOW_SECONDS', () => {
  startTraining();
  for (let i = 0; i < 14; i++) {
    G.plumber.x += 0.5;
    tickTraining(1 / 60);
  }
  assert.equal(currentStepId(), 'move');
  exitTraining();
});

test('skipping a lesson moves to the next one, but the door lesson cannot be skipped', async () => {
  const { skipTrainingStep } = await import('../../src/game/training.js');
  startTraining();
  assert.equal(skipTrainingStep(), true);
  assert.equal(currentStepId(), 'sprint');
  for (let i = 0; i < 6; i++) skipTrainingStep();
  assert.equal(currentStepId(), 'exit');
  assert.equal(skipTrainingStep(), false);
  assert.equal(currentStepId(), 'exit');
  exitTraining();
});

test('a door held for longer than one cycle ends training only once', () => {
  startTraining();
  const done = seen(EVENT.trainingDone);
  doorCycled();
  doorCycled();
  assert.equal(done.length, 1);
  exitTraining();
});

test('the sleeper stays asleep during the door lesson', async () => {
  const { skipTrainingStep } = await import('../../src/game/training.js');
  startTraining();
  for (let i = 0; i < 7; i++) skipTrainingStep();
  assert.equal(currentStepId(), 'exit');
  G.lifeforms[0].state = 'HUNT';
  tickTraining(1 / 60);
  assert.equal(G.lifeforms[0].state, 'DORMANT');
  exitTraining();
});

test('skipping every lesson seals both leaks, so the door opens', async () => {
  const { skipTrainingStep } = await import('../../src/game/training.js');
  const { hasOpenLeaks } = await import('../../src/sim/leaks.js');
  startTraining();
  for (let i = 0; i < 7; i++) skipTrainingStep();
  assert.equal(currentStepId(), 'exit');
  assert.equal(G.leaks[0].fixed, true);
  assert.equal(G.leaks[1].fixed, true);
  assert.equal(hasOpenLeaks(G), false);
  exitTraining();
});

test('training plays on NORMAL terms and restores the saved terms on exit', () => {
  setOption('difficulty', 'relaxed');
  startTraining();
  assert.equal(REPAIR_TIME, 5.0);
  exitTraining();
  assert.equal(REPAIR_TIME, 7.0);
  setOption('difficulty', 'normal');
});
