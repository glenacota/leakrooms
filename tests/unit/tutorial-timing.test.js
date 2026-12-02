import test from 'node:test';
import assert from 'node:assert/strict';
import { loadGame } from '../helpers/harness.js';
import { startRun, transition, STATE } from '../../src/game/run.js';
import { MAP } from '../../src/config/constants.js';
import { cam } from '../../src/render/render.js';
import { emit, EVENT, on } from '../../src/util/events.js';
import { tickCues, tickGuidance } from '../../src/ui/guidance.js';

const { G, els, store, press } = await loadGame();
const historyKey = 'leakrooms.tutorials.v1';

function quietFloor() {
  G.wetArr.fill(0);
  G.maskArr.fill(0);
  G.leaks = [];
  G.lifeforms = [];
  G.radar = false;
  cam.x = G.plumber.x;
  cam.y = G.plumber.y;
  cam.jx = cam.jy = 0;
}

test('active countdown freezes on pause and interaction, then advances the queue', () => {
  startRun();
  quietFloor();
  G.radar = true;
  emit('sprint', 0);
  tickGuidance();
  assert.equal(STATE, 'play');
  assert.equal(els['tutorial-countdown'].textContent, '[9s]');
  assert.equal(els['tutorial-title'].textContent, 'Save your legs');

  emit('sprint', 0);
  tickGuidance(2);
  assert.equal(els['tutorial-countdown'].textContent, '[7s]');
  press('Escape');
  assert.equal(STATE, 'pause');
  assert.equal(els['tutorial-overlay'].hidden, true);
  tickGuidance(100);
  press('Escape');
  assert.equal(STATE, 'play');
  assert.equal(els['tutorial-overlay'].hidden, false);
  assert.equal(els['tutorial-countdown'].textContent, '[7s]');

  els['tutorial-overlay']._fire('pointerenter', { pointerType: 'mouse' });
  tickGuidance(20);
  assert.equal(els['tutorial-countdown'].textContent, '[7s]');
  els['tutorial-overlay']._fire('pointerleave', { pointerType: 'mouse' });
  els['tutorial-overlay']._fire('focusin', {});
  tickGuidance(20);
  assert.equal(els['tutorial-countdown'].textContent, '[7s]');
  els['tutorial-overlay']._fire('focusout', { relatedTarget: null });

  tickGuidance(6.99);
  assert.equal(els['tutorial-countdown'].textContent, '[1s]');
  assert.equal(store.has(historyKey), false);
  tickGuidance(0.01);
  assert.deepEqual(JSON.parse(store.get(historyKey)), ['sprint']);
  assert.equal(els['tutorial-title'].textContent, 'Use the radar sparingly');
  assert.equal(els['tutorial-countdown'].textContent, '[9s]');
  press('Enter', { repeat: true });
  assert.equal(els['tutorial-title'].textContent, 'Use the radar sparingly');
  els['tutorial-overlay']._fire('pointerenter', { pointerType: 'touch' });
  tickGuidance(1);
  assert.equal(els['tutorial-countdown'].textContent, '[8s]');
  tickGuidance(9);
  assert.deepEqual(JSON.parse(store.get(historyKey)), ['sprint', 'radar']);
  assert.equal(els['tutorial-overlay'].hidden, true);
  assert.equal(STATE, 'play');
});

test('locked-door guidance starts its delay when the performance clock is zero', (t) => {
  const performanceDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  let nowMs = 0;
  Object.defineProperty(globalThis, 'performance', {
    configurable: true,
    value: { now: () => nowMs },
  });
  t.after(() => Object.defineProperty(globalThis, 'performance', performanceDescriptor));

  const flashes = [];
  const unsubscribe = on(EVENT.flash, (cue) => flashes.push(cue));
  t.after(unsubscribe);

  startRun();
  quietFloor();
  G.openLeaks = 1;
  const exitTile = G.exitTiles[0];
  G.plumber.x = exitTile.x + 0.5;
  G.plumber.y = exitTile.y + 0.5;

  tickCues();
  nowMs = 799;
  tickCues();
  assert.equal(flashes.length, 0, 'the hint appeared before its delay elapsed');

  nowMs = 800;
  tickCues();
  assert.equal(flashes.length, 1);
  assert.match(flashes[0].text, /^DOOR LOCKED/);
});

test('death discards visible and queued cards without completing them', () => {
  startRun();
  quietFloor();
  const x = Math.floor(G.plumber.x),
    y = Math.floor(G.plumber.y);
  const i = y * MAP.WIDTH_TILES + x;
  G.wetArr[i] = 1;
  G.maskArr[i] = G.lightArr[i] = 1;
  G.leaks = [{ x, y, fixed: false }];
  G.time = 20;
  tickGuidance();
  assert.equal(els['tutorial-title'].textContent, 'How to find a leak');
  assert.equal(els['tutorial-overlay'].hidden, false);
  const before = store.get(historyKey);
  transition('dead');
  assert.equal(els['tutorial-overlay'].hidden, true);
  assert.equal(store.get(historyKey), before);

  startRun();
  quietFloor();
  G.wetArr[i] = G.maskArr[i] = G.lightArr[i] = 1;
  G.time = 20;
  cam.x = x + 0.5;
  cam.y = y + 0.5;
  tickGuidance();
  press('Enter');
  assert.equal(els['tutorial-overlay'].hidden, true, 'the previous repair card is not queued');
  assert.deepEqual(JSON.parse(store.get(historyKey)), ['sprint', 'radar', 'water']);
});

test('rebuilding a floor discards the current card without completing it', () => {
  startRun();
  quietFloor();
  const x = Math.floor(G.plumber.x),
    y = Math.floor(G.plumber.y);
  const i = y * MAP.WIDTH_TILES + x;
  G.leaks = [{ x, y, fixed: false }];
  G.maskArr[i] = 1;
  tickGuidance();
  assert.equal(els['tutorial-title'].textContent, 'How to seal a leak');
  const before = store.get(historyKey);
  emit('floorBuilt');
  assert.equal(els['tutorial-overlay'].hidden, true);
  assert.equal(store.get(historyKey), before);
});
