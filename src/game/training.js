/* The training shift controller. Training is a run mode: STATE stays 'play' and
   the normal loop runs. This file decides which lesson is active, when it is
   done, and what a catch does.

   Its state lives in module variables, not in G, so the pinned G key list does
   not change. It imports run.js and floor.js only: never ui/ or render/. */

import { BATTERY, LEAK, MOVEMENT } from '../config/constants.js';
import { FLOOR_CLOCK } from '../config/tuning.js';
import { TRAINING } from '../config/training.js';
import { TRAINING_STEPS } from '../config/training-steps.js';
import { buildFloor, buildTrainingFloor } from './floor.js';
import { isTraining, RUN_SEED, setRunStat, setTraining, transition } from './run.js';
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
let lastX = 0;
let lastY = 0;

const dist = (ax, ay, bx, by)=> Math.hypot(ax - bx, ay - by);

/** The id of the lesson now active, or null outside training or after the last lesson. @returns {string|null} */
export function currentStepId(){
  if (!isTraining()) return null;
  return TRAINING_STEPS[step] ? TRAINING_STEPS[step].id : null;
}

/** The 1-based number of the lesson now active, or 0 outside training or after the last lesson. @returns {number} */
export function currentStepNumber(){
  if (!isTraining() || !TRAINING_STEPS[step]) return 0;
  return step + 1;
}

/** Starts a training shift from the title. @returns {void} */
export function startTraining(){
  if (isTraining()) return;
  setTraining(true);
  // A training shift never counts toward the run's totals.
  setRunStat({ noises:0, deaths:0, sealed:0 });
  const level = buildTrainingFloor();
  sleeperSpot = level.sleeperSpot;
  sleeper = {
    x: sleeperSpot.x, y: sleeperSpot.y,
    state:'DORMANT', t:0, rise:0, target:null, face:0,
    born:0, hold:0, holdDone:false,
  };
  G.lifeforms.push(sleeper);
  finished = false;
  step = 0;
  enterStep();
  transition('play');
}

/** Leaves training and rebuilds the title preview floor from the next run seed. @returns {void} */
export function exitTraining(){
  if (!isTraining()) return;
  setTraining(false);
  step = 0;
  checkpoint = null;
  sleeper = null;
  sleeperSpot = null;
  finished = false;
  buildFloor(0, RUN_SEED);
  transition('splash');
}

function enterStep(){
  // Each lesson starts with full resources, so an earlier lesson's cost cannot block this one.
  G.plumber.stamina = MOVEMENT.SPRINT_STAMINA_SECONDS;
  G.batt = BATTERY.MAX_CHARGE;
  G.clock = FLOOR_CLOCK;
  checkpoint = { x: G.plumber.x, y: G.plumber.y };
  walked = 0; sprintT = 0; radarT = 0; quietT = 0;
  lastX = G.plumber.x; lastY = G.plumber.y;
  emit(EVENT.trainingStep, TRAINING_STEPS[step].id);
}

/* The completion rule for each lesson, read from the simulation state. */
const DONE = {
  move: () => walked >= TRAINING.WALK_TILES,
  sprint: () => sprintT >= TRAINING.SPRINT_SECONDS,
  radar: () => radarT >= TRAINING.RADAR_SECONDS && G.batteries.some(b => b.taken),
  water: () => {
    const L = G.leaks[0];
    return dist(G.plumber.x, G.plumber.y, L.sx + 0.5, L.sy + 0.5) <= LEAK.REPAIR_REACH_TILES;
  },
  seal: () => G.leaks[0].fixed,
  sleeper: () => quietT >= TRAINING.SLEEPER_QUIET_SECONDS,
  loud: () => G.leaks[1].fixed,
  // The exit lesson ends on the door event, not on a poll: see bindTraining.
  exit: () => false,
};

/**
 * Advances the lesson. Called once per simulation step from the frame hook.
 *
 * @param {number} dt - seconds since the last step.
 */
export function tickTraining(dt){
  if (!isTraining() || finished) return;
  // Air never runs out in training.
  G.clock = FLOOR_CLOCK;

  const p = G.plumber;
  const moved = dist(p.x, p.y, lastX, lastY);
  // Ignore teleports from a checkpoint reset; real steps are well under a tile per frame.
  if (moved < 1) walked += moved;
  lastX = p.x; lastY = p.y;
  if (p.sprinting) sprintT += dt;
  if (G.radar) radarT += dt;
  if (sleeper && sleeper.state === 'DORMANT' &&
      dist(p.x, p.y, sleeperSpot.x, sleeperSpot.y) <= TRAINING.SLEEPER_QUIET_RADIUS_TILES){
    quietT += dt;
  } else {
    quietT = 0;
  }

  const id = TRAINING_STEPS[step].id;
  if (DONE[id]()){
    emit(EVENT.trainingStepDone, id);
    step++;
    if (step < TRAINING_STEPS.length) enterStep();
  }
}

/* A catch in training sends the plumber back to the step checkpoint and puts the
   sleeper back to sleep. Leak progress is kept, so the lesson is not lost. */
function resetToCheckpoint(){
  if (!checkpoint || !sleeper) return;
  G.plumber.x = checkpoint.x;
  G.plumber.y = checkpoint.y;
  G.plumber.moving = false;
  G.plumber.sprinting = false;
  sleeper.state = 'DORMANT';
  sleeper.t = 0; sleeper.rise = 0; sleeper.target = null;
  sleeper.hold = 0; sleeper.holdDone = false;
  quietT = 0;
  lastX = checkpoint.x; lastY = checkpoint.y;
}

/** Wires the training events. Called once at boot. @returns {void} */
export function bindTraining(){
  on(EVENT.trainingCaught, resetToCheckpoint);
  on(EVENT.trainingDone, () => { finished = true; });
}
