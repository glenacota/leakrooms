import test from 'node:test';
import assert from 'node:assert/strict';
import { loadGame } from '../helpers/harness.js';
import { startRun, STATE } from '../../src/game/run.js';
import { SETTINGS, setOption } from '../../src/settings/store.js';
import { emit, on } from '../../src/util/events.js';
import { flashReset } from '../../src/ui/hud.js';
import { tickGuidance } from '../../src/ui/guidance.js';

const historyKey = 'leakrooms.tutorials.v1';
global.__store.set(historyKey, JSON.stringify(['sprint', 'radar']));
const { A, G, els, store, press } = await loadGame();

function quietFloor() {
  G.wetArr.fill(0);
  G.maskArr.fill(0);
  G.leaks = [];
  G.lifeforms = [];
  G.radar = false;
}

test('settings reset persists and completed tutorials reappear only on their triggers', () => {
  els['btn-reset-tutorials'].click();
  assert.equal(
    els['tutorials-reset-status'].textContent,
    'Tutorials will reappear as mechanics arise.'
  );
  assert.equal(els['btn-reset-tutorials'].disabled, true);
  A.openBinder('shift', 'manual');
  A.openBinder('shift', 'settings');
  assert.equal(
    els['tutorials-reset-status'].textContent,
    'Tutorials will reappear as mechanics arise.'
  );
  assert.equal(els['btn-reset-tutorials'].disabled, true);
  assert.deepEqual(JSON.parse(store.get(historyKey)), []);
  assert.equal(STATE, 'splash');
  startRun();
  quietFloor();
  tickGuidance();
  assert.equal(els['tutorial-overlay'].hidden, true);
  emit('sprint', 0);
  tickGuidance();
  assert.equal(els['tutorial-title'].textContent, 'Save your legs');
  assert.equal(els['tutorials-reset-status'].textContent, 'TUTORIAL CARD OPENED.');
  assert.equal(els['btn-reset-tutorials'].disabled, false);
  press('Enter');
  assert.deepEqual(JSON.parse(store.get(historyKey)), ['sprint']);
  A.openBinder('shift', 'manual');
  A.openBinder('shift', 'settings');
  assert.equal(
    els['tutorials-reset-status'].textContent,
    'Tutorial cards appear as mechanics arise.'
  );
});

test('reset while paused discards current and queued cards without restarting', () => {
  els['btn-reset-tutorials'].click();
  startRun();
  quietFloor();
  G.radar = true;
  emit('sprint', 0);
  tickGuidance();
  assert.equal(els['tutorial-title'].textContent, 'Save your legs');
  G.radar = false;
  press('Escape');
  assert.equal(STATE, 'pause');
  els['btn-reset-tutorials'].click();
  assert.equal(STATE, 'pause');
  assert.deepEqual(JSON.parse(store.get(historyKey)), []);
  press('Escape');
  tickGuidance();
  assert.equal(els['tutorial-overlay'].hidden, true);
  emit('sprint', 0);
  tickGuidance();
  assert.equal(els['tutorial-title'].textContent, 'Save your legs');
  press('Enter');
  assert.equal(els['tutorial-overlay'].hidden, true);
});

test('reset leaves disabled setting and flashnote history intact', () => {
  startRun();
  quietFloor();
  setOption('tutorials', false);
  flashReset();
  const cues = [];
  const unsubscribe = on('flash', (cue) => cues.push(cue.text));
  try {
    G.radar = true;
    emit('sprint', 0);
    tickGuidance();
    assert.deepEqual(cues, ['RUNNING IS LOUD AND DRAINS STAMINA. STOP RUNNING TO RECOVER']);
    els['btn-reset-tutorials'].click();
    assert.equal(SETTINGS.tutorials, false);
    assert.deepEqual(JSON.parse(store.get(historyKey)), []);
    flashReset();
    emit('sprint', 0);
    tickGuidance();
    assert.deepEqual(cues, [
      'RUNNING IS LOUD AND DRAINS STAMINA. STOP RUNNING TO RECOVER',
      'RADAR IS LOUD AND DRAINS BATTERY',
    ]);
    flashReset();
    emit('sprint', 0);
    tickGuidance();
    assert.equal(cues.length, 2);
    setOption('tutorials', true);
    G.radar = false;
    emit('sprint', 0);
    tickGuidance();
    assert.equal(els['tutorial-title'].textContent, 'Save your legs');
    press('Enter');
  } finally {
    unsubscribe();
    setOption('tutorials', true);
    flashReset();
  }
});

test('storage failure reports an error and preserves history and pending card', () => {
  startRun();
  quietFloor();
  G.radar = true;
  tickGuidance();
  assert.equal(els['tutorial-title'].textContent, 'Use the radar sparingly');
  press('Escape');
  const before = store.get(historyKey);
  const original = global.localStorage;
  const warn = console.warn;
  const warnings = [];
  global.localStorage = {
    ...original,
    setItem() {
      throw new Error('storage unavailable');
    },
  };
  console.warn = (...args) => warnings.push(args);
  try {
    els['btn-reset-tutorials'].click();
    assert.match(els['tutorials-reset-status'].textContent, /COULD NOT REPLAY/);
    assert.equal(warnings.length, 1);
    assert.equal(store.get(historyKey), before);
  } finally {
    global.localStorage = original;
    console.warn = warn;
  }
  press('Escape');
  assert.equal(els['tutorial-overlay'].hidden, false);
  assert.equal(els['tutorial-title'].textContent, 'Use the radar sparingly');
  press('Enter');
  assert.deepEqual(JSON.parse(store.get(historyKey)), ['sprint', 'radar']);
});
