/* Delivery uses a listener snapshot so (un)sub calls during an emit cannot skip
   or repeat listeners. Cache snapshots and discard them when the listener set changes;
   emit runs often enough to make copying costly. */

export const EVENT = Object.freeze({
  sfx: 'sfx',
  heard: 'heard',
  stat: 'stat',
  caught: 'caught',
  flash: 'flash',
  doorCycled: 'door:cycled',
  waterChanged: 'waterChanged',
  tileChanged: 'tileChanged',
  clockOut: 'clock:out',
  sprint: 'sprint',
  maskChanged: 'maskChanged',
  splashRepaint: 'splash:repaint',
  clearShow: 'clear:show',
  screen: 'screen',
  hud: 'hud',
  state: 'state',
  win: 'win',
  lives: 'lives',
  dead: 'dead',
  reset: 'reset',
  runStart: 'run:start',
  floorPreparing: 'floorPreparing',
  floorBuilt: 'floorBuilt',
  resize: 'resize',
  settingsChanged: 'settings:changed',
  particle: 'particle',
  sealBurst: 'seal:burst',
  repairSpark: 'repair:spark',
  repairSparksClear: 'repair:sparks-clear',
  cameraShake: 'camera:shake',
  contextrestored: 'contextrestored',
  inputMode: 'input:mode',
  inputLost: 'input:lost',
  tutorialsReset: 'tutorials:reset',
  tutorialsResetResult: 'tutorials:reset-result',
  tutorialsReplayStarted: 'tutorials:replay-started',
  tutorialsReplayCardOpened: 'tutorials:replay-card-opened',
  trainingStep: 'training:step',
  trainingStepDone: 'training:step-done',
  trainingCaught: 'training:caught',
  trainingDone: 'training:done',
});

/* Event contracts stay beside their names so producers and consumers can
   inspect the shared protocol without changing the bus or its timing. */
export const EVENT_CONTRACTS = Object.freeze({
  [EVENT.sfx]: {
    purpose: 'Play a named audio voice.',
    args: '[name: string, ...voiceArgs: number[]]; voice arguments depend on name. `drone` adds pan, wall count, and alertness after level; `leakBed` adds pan and wall count after total and distance; `drip` adds pan and wall count after volume.',
    producers: [
      'src/sim/update.js',
      'src/sim/plumber.js',
      'src/sim/leaks.js',
      'src/sim/door.js',
      'src/sim/noise.js',
      'src/sim/clock.js',
      'src/game/run.js',
      'src/ui/input.js',
      'src/ui/cards.js',
    ],
    consumers: ['src/ui/bind.js', 'src/ui/haptics.js'],
  },
  [EVENT.heard]: {
    purpose: 'Report a lifeform hearing or noticing a sound-driven state change.',
    args: '[{from: state, to: state, dist: number}]; state: "DORMANT" | "RISING" | "WALK" | "SEARCH" | "HUNT".',
    producers: ['src/sim/noise.js'],
    consumers: ['src/ui/guidance.js', 'src/ui/haptics.js'],
  },
  [EVENT.stat]: {
    purpose: 'Report a run statistic increment.',
    args: '[key: "noises" | "sealed"]',
  },
  [EVENT.caught]: {
    purpose: 'Report that a lifeform caught the plumber.',
    args: '[]',
  },
  [EVENT.flash]: {
    purpose: 'Show a categorized message to the player.',
    args: '[{cat: "danger" | "alert" | "guide" | "info" | "lore", text: string}]',
    producers: [
      'src/sim/lifeforms.js',
      'src/sim/leaks.js',
      'src/sim/plumber.js',
      'src/sim/clock.js',
      'src/sim/lore.js',
      'src/ui/input.js',
      'src/ui/guidance.js',
    ],
    consumers: ['src/ui/bind.js', 'src/ui/hud.js'],
  },
  [EVENT.doorCycled]: {
    purpose: 'Report that the plumber held the exit long enough to cycle it.',
    args: '[]',
  },
  [EVENT.waterChanged]: {
    purpose: 'Mark the full water surface dirty.',
    args: '[]',
    producers: ['src/sim/flood.js', 'src/sim/leaks.js'],
    consumers: ['src/render/floor-surfaces.js'],
  },
  [EVENT.tileChanged]: {
    purpose: 'Mark one water tile dirty.',
    args: '[tileIndex: integer]',
    producers: ['src/sim/flood.js'],
    consumers: ['src/render/floor-surfaces.js'],
  },
  [EVENT.clockOut]: {
    purpose: 'Report that the floor clock reached zero.',
    args: '[]',
  },
  [EVENT.sprint]: {
    purpose: 'Report that the plumber sprinted during this floor.',
    args: '[floorIndex: integer]',
    consumers: ['src/ui/guidance.js'],
  },
  [EVENT.maskChanged]: {
    purpose: 'Mark the visibility-mask surface dirty.',
    args: '[]',
    producers: ['src/sim/vision.js'],
    consumers: ['src/render/floor-surfaces.js'],
  },
  [EVENT.splashRepaint]: {
    purpose: 'Request a repaint of the title-screen floor plan.',
    args: '[]',
  },
  [EVENT.clearShow]: {
    purpose: 'Request that the floor-clear screen be shown.',
    args: '[]',
  },
  [EVENT.screen]: {
    purpose: 'Show the screen for the current run state.',
    args: '[screen: string | null]; null hides all screens.',
    producers: ['src/game/run.js'],
    consumers: ['src/ui/bind.js'],
  },
  [EVENT.hud]: {
    purpose: 'Set HUD visibility for the current run state.',
    args: '[showing: boolean]',
    producers: ['src/game/run.js'],
    consumers: ['src/ui/bind.js'],
  },
  [EVENT.state]: {
    purpose: 'Announce the current run state after screen and HUD events.',
    args: '[state: string]',
    producers: ['src/game/run.js'],
    consumers: ['src/ui/bind.js', 'src/ui/guidance.js', 'src/ui/touch.js'],
  },
  [EVENT.win]: {
    purpose: 'Provide run results to the win screen.',
    args: '[{sealed: number, deaths: number, noises: number, floors: number, time: number, parTime: number, terms: string, runHistory: object[]}]',
    producers: ['src/game/run.js'],
    consumers: ['src/ui/cards.js'],
  },
  [EVENT.lives]: {
    purpose: 'Request a refresh of the lives display.',
    args: '[]',
  },
  [EVENT.dead]: {
    purpose: 'Provide remaining lives and death cause to the death card.',
    args: '[{lives: number, cause: string, report: object}]',
    producers: ['src/game/run.js'],
    consumers: ['src/ui/cards.js', 'src/ui/haptics.js'],
  },
  [EVENT.reset]: {
    purpose: 'Announce whether the run reset action is armed.',
    args: '[armed: boolean]',
  },
  [EVENT.runStart]: {
    purpose: 'Report that a new run has started.',
    args: '[]',
  },
  [EVENT.floorPreparing]: {
    purpose: 'Provide the static level so render surfaces can prepare before floor state changes.',
    args: '[key: string, level: static level from getStaticLevel()]',
    producers: ['src/game/floor.js'],
    consumers: ['src/boot.js', 'src/render/floor-surfaces.js'],
  },
  [EVENT.floorBuilt]: {
    purpose: 'Report that floor state and render-only floor state are ready.',
    args: '[]',
    producers: ['src/game/floor.js'],
    consumers: ['src/render/passes/ripples.js', 'src/ui/guidance.js'],
  },
  [EVENT.resize]: {
    purpose: 'Report that the game canvas dimensions changed.',
    args: '[]',
  },
  [EVENT.settingsChanged]: {
    purpose: 'Report a settings update; "*" means all settings changed.',
    args: '[key: string | "*"]',
  },
  [EVENT.particle]: {
    purpose: 'Request a visual particle at a world position.',
    args: '[x: number, y: number]',
  },
  [EVENT.sealBurst]: {
    purpose: 'Request the visual burst when a leak seals.',
    args: '[x: number, y: number] in world tiles.',
    producers: ['src/sim/leaks.js'],
    consumers: ['src/render/passes/particles.js'],
  },
  [EVENT.repairSpark]: {
    purpose: 'Request repair sparks for a pipe on a wall tile.',
    args: '[pipeTileX: number, pipeTileY: number] in world tiles.',
    producers: ['src/sim/leaks.js'],
    consumers: ['src/render/passes/particles.js'],
  },
  [EVENT.repairSparksClear]: {
    purpose: 'Clear repair sparks when repair progress stops.',
    args: '[]',
    producers: ['src/sim/leaks.js'],
    consumers: ['src/render/passes/particles.js'],
  },
  [EVENT.cameraShake]: {
    purpose: 'Request a named camera shake cue.',
    args: '[cue: "loud" | "seal" | "door"].',
    producers: ['src/sim/plumber.js', 'src/sim/leaks.js', 'src/sim/door.js'],
    consumers: ['src/render/frame.js'],
  },
  [EVENT.contextrestored]: {
    purpose: 'Report that the game canvas graphics context was restored.',
    args: '[]',
  },
  [EVENT.inputMode]: {
    purpose: 'Set the active input mode.',
    args: '[mode: "kbm" | "touch"]',
  },
  [EVENT.inputLost]: {
    purpose: 'Report loss of window focus so active input can be released.',
    args: '[]',
  },
  [EVENT.tutorialsReset]: {
    purpose: 'Request that tutorial history be reset.',
    args: '[]',
  },
  [EVENT.tutorialsResetResult]: {
    purpose: 'Report whether tutorial history was reset.',
    args: '[success: boolean]',
  },
  [EVENT.tutorialsReplayStarted]: {
    purpose: 'Report that tutorial replay became pending.',
    args: '[]',
  },
  [EVENT.tutorialsReplayCardOpened]: {
    purpose: 'Report that the first replayed tutorial card opened.',
    args: '[]',
  },
  [EVENT.trainingStep]: {
    purpose: 'A training lesson became active. The coach card shows its copy and progress.',
    args: '[stepId: string]',
    consumers: ['src/ui/guidance.js'],
  },
  [EVENT.trainingStepDone]: {
    purpose:
      'A training lesson was completed. Guidance flashes a confirmation before the next one starts.',
    args: '[stepId: string]',
    consumers: ['src/ui/guidance.js'],
  },
  [EVENT.trainingCaught]: {
    purpose:
      'A lifeform caught the plumber in a training shift. The plumber returns to the checkpoint; no crew is lost.',
    args: '[]',
    consumers: ['src/game/training.js', 'src/ui/guidance.js'],
  },
  [EVENT.trainingDone]: {
    purpose:
      'The training shift is complete after every lesson and the door cycle. No shift result or score is recorded.',
    args: '[]',
    consumers: ['src/ui/guidance.js'],
  },
});

const listeners = new Map();
const delivery = new Map();

export function on(type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(fn);
  delivery.delete(type);
  return () => off(type, fn);
}

export function off(type, fn) {
  const set = listeners.get(type);
  if (!set) return;
  set.delete(fn);
  delivery.delete(type);
  if (set.size === 0) listeners.delete(type);
}

export function emit(type, ...args) {
  const set = listeners.get(type);
  if (!set || set.size === 0) return;
  let list = delivery.get(type);
  if (!list) {
    list = [...set];
    delivery.set(type, list);
  }
  for (const fn of list) fn(...args);
}

export function clearAll() {
  listeners.clear();
  delivery.clear();
}
