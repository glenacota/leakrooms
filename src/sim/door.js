import { DOOR, NOISE } from '../config/constants.js';
import { emit, EVENT } from '../util/events.js';
import { hasOpenLeaks } from './leaks.js';
import { sustainedNoise } from './noise.js';

/**
 * Door state bundle passed by reference.
 * @typedef {{
 *   plumber: {x:number,y:number},
 *   openLeaks: number,
 *   exitTiles: Array<{x:number,y:number,open:number,facing:string}>,
 *   descend: number,
 * }} DoorState
 */

/**
 * The exit door. Once every leak is sealed, standing at the door for DOOR.HOLD_SECONDS
 * cycles it open and moves to the next floor. Stepping away drains the
 * progress quickly, so committing to the door is a real decision. With the clock
 * running it is also the last decision of the level.
 *
 * It also animates the door leaf (`e.open`) from the same two facts the HUD
 * shows, so the door in the world matches what the plumber is doing.
 *
 * @param {DoorState} doorState
 * @param {number} dt - seconds since the last step.
 * @returns {boolean} false when the door cycled. nextFloor() has already
 *   rebuilt the floor, so the frame must stop there.
 */
export function tickDoor(doorState, dt) {
  const p = doorState.plumber;
  const leakDone = !hasOpenLeaks(doorState);
  let onExit = false;
  if (leakDone) {
    for (const e of doorState.exitTiles) {
      // 1.25 tiles: a door in a one-tile alcove is still reachable with the plumber's 0.33 collision radius, without needing pixel precision.
      if (Math.hypot(e.x + 0.5 - p.x, e.y + 0.5 - p.y) < 1.25) {
        onExit = true;
        break;
      }
    }
    if (onExit) {
      if (doorState.descend === 0) {
        emit(EVENT.sfx, 'door', NOISE.DOOR);
        emit(EVENT.cameraShake, 'loud');
      }
      doorState.descend += dt;
      sustainedNoise(doorState, NOISE.DOOR, p.x, p.y, true);
      if (doorState.descend >= DOOR.HOLD_SECONDS) {
        emit(EVENT.cameraShake, 'door');
        emit(EVENT.doorCycled);
        return false;
      }
    } else {
      doorState.descend = Math.max(0, doorState.descend - dt * 2.5);
    }
  } else if (doorState.descend > 0) {
    /* Leaks still open: any cycle progress drains instead of holding, so you
       cannot sit in the doorway with the bar frozen waiting for something that
       has not happened. */
    doorState.descend = Math.max(0, doorState.descend - dt * 2.5);
  }

  /* The door leaf. Where it swings to depends on the state:
       leaks open      shut (0)
       all sealed      ajar (DOOR.AJAR_FRACTION), so READY reads from across the room
       at the door     follows the hold progress up to fully open
     It eases toward that target, because a leaf that jumps between positions is
     an animation, and this is a door. This runs even on the frame that cycles
     the door only if the code above did not return first, which is correct: the
     floor is being torn down, not drawn once more. */
  const swing = leakDone
    ? onExit
      ? DOOR.AJAR_FRACTION + (1 - DOOR.AJAR_FRACTION) * (doorState.descend / DOOR.HOLD_SECONDS)
      : DOOR.AJAR_FRACTION
    : 0;
  for (const e of doorState.exitTiles)
    e.open += (swing - e.open) * Math.min(1, dt * DOOR.SWING_EASE_PER_SECOND);
  return true;
}
