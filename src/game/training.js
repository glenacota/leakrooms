/* The training shift controller. Training is a run mode: STATE stays 'play' and
   the normal loop runs. This file decides which lesson is active, when it is
   done, and what a catch does.

   Its state lives in module variables, not in G, so the pinned G key list does
   not change. It imports run.js and floor.js only: never ui/ or render/. */

import { BATTERY, LEAK, MOVEMENT } from '../config/constants.js';
import { DIFFICULTIES } from '../config/presets.js';
import { applyDifficulty, FLOOR_CLOCK } from '../config/tuning.js';
import { currentTerms } from '../settings/store.js';
import { TRAINING } from '../config/training.js';
import { TRAINING_STEPS } from '../config/training-steps.js';
import { buildFloor, buildTrainingFloor } from './floor.js';
import { isTraining, RUN_SEED, setRunStat, setTraining, transition } from './run.js';
import { sealLeak } from '../sim/leaks.js';
import { G } from '../sim/state.js';
import { emit, on, EVENT } from '../util/events.js';

let step = 0;
let checkpoint = null;
let sleeper = null;
let sleeperSpot = null;
let finished = false;
let walked = 0;
let sprintT = 0;
let radarT = 0;
let quietT = 0;
let shownT = 0;
let lastX = 0;
let lastY = 0;
// A held action counts only after it has been released once during this lesson,
// so a key already held when the card appears does not complete the lesson.
let sprintOffSeen = false;
let radarOffSeen = false;
// The water lesson needs the plumber to be outside the leak's reach, then inside it.
let waterOutSeen = false;
let inWaterReach = false;
let batteriesAtEntry = 0;

const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const takenBatteries = () => G.batteries.filter((b) => b.taken).length;
const inReach = () => {
  const leak = G.leaks[0];
  return dist(G.plumber.x, G.plumber.y, leak.sx + 0.5, leak.sy + 0.5) <= LEAK.REPAIR_REACH_TILES;
};

/** The id of the lesson now active, or null outside training or after the last lesson. @returns {string|null} */
export function currentStepId() {
  if (!isTraining()) return null;
  return TRAINING_STEPS[step] ? TRAINING_STEPS[step].id : null;
}

/** The 1-based number of the lesson now active, or 0 outside training or after the last lesson. @returns {number} */
export function currentStepNumber() {
  if (!isTraining() || !TRAINING_STEPS[step]) return 0;
  return step + 1;
}

/** Starts a training shift from the title. @returns {void} */
export function startTraining() {
  if (isTraining()) return;
  setTraining(true);
  // Training always plays on NORMAL terms, so its lesson timings hold whatever the saved terms are.
  applyDifficulty(DIFFICULTIES.normal);
  // A training shift never counts toward the run's totals.
  setRunStat({ noises: 0, deaths: 0, sealed: 0 });
  const level = buildTrainingFloor();
  sleeperSpot = level.sleeperSpot;
  sleeper = {
    x: sleeperSpot.x,
    y: sleeperSpot.y,
    state: 'DORMANT',
    t: 0,
    rise: 0,
    target: null,
    face: 0,
    born: 0,
    hold: 0,
    holdDone: false,
  };
  G.lifeforms.push(sleeper);
  finished = false;
  step = 0;
  enterStep();
  transition('play');
}

/** True after the door has ended the shift, until the shift is left. @returns {boolean} */
export function isTrainingFinished() {
  return finished;
}

/** Leaves training and rebuilds the title preview floor from the next run seed. @returns {void} */
export function exitTraining() {
  if (!isTraining()) return;
  setTraining(false);
  // Back to the terms the player saved.
  applyDifficulty(currentTerms());
  step = 0;
  checkpoint = null;
  sleeper = null;
  sleeperSpot = null;
  finished = false;
  buildFloor(0, RUN_SEED);
  transition('splash');
}

/**
 * Skips the active lesson, for a player who already did it before the card showed.
 * The last lesson cannot be skipped: it ends at the door.
 *
 * @returns {boolean} true if a lesson was skipped.
 */
export function skipTrainingStep() {
  if (!isTraining() || finished || step >= TRAINING_STEPS.length - 1) return false;
  // A skipped lesson still does its work, so the door opens once every leak is sealed.
  skipEffects(TRAINING_STEPS[step].id);
  step++;
  enterStep();
  return true;
}

// The leak a skipped lesson would have sealed. Sealing a sealed leak does nothing.
function skipEffects(id) {
  if (id === 'seal') sealLeak(G.leaks[0], G);
  else if (id === 'loud') sealLeak(G.leaks[1], G);
}

function enterStep() {
  // Each lesson starts with full resources, so an earlier lesson's cost cannot block this one.
  G.plumber.stamina = MOVEMENT.SPRINT_STAMINA_SECONDS;
  G.batt = BATTERY.MAX_CHARGE;
  G.clock = FLOOR_CLOCK;
  checkpoint = { x: G.plumber.x, y: G.plumber.y };
  walked = 0;
  sprintT = 0;
  radarT = 0;
  quietT = 0;
  shownT = 0;
  lastX = G.plumber.x;
  lastY = G.plumber.y;
  sprintOffSeen = !G.plumber.sprinting;
  radarOffSeen = !G.radar;
  inWaterReach = inReach();
  waterOutSeen = !inWaterReach;
  batteriesAtEntry = takenBatteries();
  if (TRAINING_STEPS[step].id === 'exit') sleeperSleep();
  emit(EVENT.trainingStep, TRAINING_STEPS[step].id);
}

// Puts the sleeper back to sleep and clears any hunt, so it cannot catch the plumber.
function sleeperSleep() {
  if (!sleeper) return;
  sleeper.state = 'DORMANT';
  sleeper.t = 0;
  sleeper.rise = 0;
  sleeper.target = null;
  sleeper.hold = 0;
  sleeper.holdDone = false;
}

/* The completion rule for each lesson, read from the simulation state. Each rule
   only counts what happened since the lesson started. */
const DONE = {
  move: () => walked >= TRAINING.WALK_TILES,
  sprint: () => sprintT >= TRAINING.SPRINT_SECONDS,
  radar: () => radarT >= TRAINING.RADAR_SECONDS && takenBatteries() > batteriesAtEntry,
  water: () => inWaterReach && waterOutSeen,
  seal: () => G.leaks[0].fixed,
  sleeper: () => quietT >= TRAINING.SLEEPER_QUIET_SECONDS,
  // Sealing wakes the sleeper, so the lesson completes only once it has been lost.
  loud: () => G.leaks[1].fixed && sleeper.state !== 'RISING' && sleeper.state !== 'HUNT',
  // The exit lesson ends on the door event, not on a poll: see bindTraining.
  exit: () => false,
};

/**
 * Advances the lesson. Called once per simulation step from the frame hook.
 *
 * @param {number} dt - seconds since the last step.
 */
export function tickTraining(dt) {
  if (!isTraining() || finished) return;
  // Air never runs out in training.
  G.clock = FLOOR_CLOCK;

  const p = G.plumber;
  const moved = dist(p.x, p.y, lastX, lastY);
  // Ignore teleports from a checkpoint reset; real steps are well under a tile per frame.
  if (moved < 1) walked += moved;
  lastX = p.x;
  lastY = p.y;
  shownT += dt;
  if (!p.sprinting) sprintOffSeen = true;
  if (!G.radar) radarOffSeen = true;
  if (p.sprinting && sprintOffSeen) sprintT += dt;
  if (G.radar && radarOffSeen) radarT += dt;
  if (
    sleeper &&
    sleeper.state === 'DORMANT' &&
    dist(p.x, p.y, sleeperSpot.x, sleeperSpot.y) <= TRAINING.SLEEPER_QUIET_RADIUS_TILES
  ) {
    quietT += dt;
  } else {
    quietT = 0;
  }
  inWaterReach = inReach();
  if (!inWaterReach) waterOutSeen = true;

  const id = TRAINING_STEPS[step].id;
  // The door lesson keeps the sleeper asleep, so a catch cannot break the door hold.
  if (id === 'exit') sleeperSleep();
  if (shownT >= TRAINING.MIN_SHOW_SECONDS && DONE[id]()) {
    emit(EVENT.trainingStepDone, id);
    step++;
    if (step < TRAINING_STEPS.length) enterStep();
  }
}

/* A catch in training sends the plumber back to the step checkpoint and puts the
   sleeper back to sleep. Leak progress is kept, so the lesson is not lost. */
function resetToCheckpoint() {
  if (!checkpoint || !sleeper) return;
  G.plumber.x = checkpoint.x;
  G.plumber.y = checkpoint.y;
  G.plumber.moving = false;
  G.plumber.sprinting = false;
  sleeperSleep();
  quietT = 0;
  lastX = checkpoint.x;
  lastY = checkpoint.y;
}

/** Wires the training events. Called once at boot. @returns {void} */
export function bindTraining() {
  on(EVENT.trainingCaught, resetToCheckpoint);
  on(EVENT.trainingDone, () => {
    finished = true;
  });
}
