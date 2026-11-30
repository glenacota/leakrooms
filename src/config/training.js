/* Fixed numbers for the training shift. They live apart from tuning.js and
   the difficulty presets, so a training change cannot move normal pacing. */
export const TRAINING = Object.freeze({
  // Fixed, so the training floor is the same every time and tests can assert positions.
  SEED: 0x5a1f,
  // Shorter than the normal 42 s head start, so the first leak shows a short trail, not a flooded room.
  HEADSTART_SECONDS: 12,
  ROOM: Object.freeze({
    width: 24,
    height: 12,
    // The partition sits 10 tiles into the room and is 2 tiles thick, like the maze walls.
    partitionX: 10,
    partitionWidth: 2,
    // Rows (from the top of the room) left open in the partition, so the two rooms connect.
    gapRows: Object.freeze([5, 6]),
  }),
  // Positions are relative to the room's top-left tile.
  SPAWN: Object.freeze({ x: 2.5, y: 8.5 }),
  SLEEPER: Object.freeze({ x: 21.5, y: 10.5 }),
  LEAK_A_X: 3,
  LEAK_B_X: 13,
  DOOR_X: 22,
  // Lesson thresholds. Each one has a reason in the design doc.
  WALK_TILES: 6,
  SPRINT_SECONDS: 1,
  RADAR_SECONDS: 2,
  // Hold this long within the wake radius without waking the sleeper.
  SLEEPER_QUIET_SECONDS: 1.5,
  SLEEPER_QUIET_RADIUS_TILES: 6.5,
  // A lesson cannot complete before its card has been up this long, so a step can never pass unseen.
  MIN_SHOW_SECONDS: 1.5,
});
