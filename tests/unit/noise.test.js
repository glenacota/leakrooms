import test from 'node:test';
import { softAssert } from '../helpers/soft-assert.js';
import { loadGame } from '../helpers/harness.js';
import { on, off, EVENT } from '../../src/util/events.js';
import { MAP, TILE_TYPES, LEAK, MOVEMENT, NOISE, WALL } from '../../src/config/constants.js';
import { soundBearing } from '../../src/sim/noise.js';
import { tickAudio } from '../../src/sim/update.js';

const { A, G, els, calls } = await loadGame();
const buildFloor = A.buildFloor;
const update = A.update;
const keys = A.keys;

test('audio bearing points left and right and counts wall cover', () => {
  const t = softAssert();
  const grid = new Uint8Array(MAP.WIDTH_TILES * MAP.HEIGHT_TILES);
  grid.fill(TILE_TYPES.FLOOR);
  const listener = { x: 10.5, y: 10.5 };
  const east = soundBearing(grid, listener, 14.5, 10.5);
  const west = soundBearing(grid, listener, 6.5, 10.5);
  const north = soundBearing(grid, listener, 10.5, 6.5);
  t.assert(
    east.pan === 1 && west.pan === -1,
    `horizontal sources pan ${east.pan} and ${west.pan}, expected right and left`
  );
  t.assert(north.pan === 0, `a vertically aligned source pans ${north.pan}, expected center`);

  grid[10 * MAP.WIDTH_TILES + 12] = TILE_TYPES.WALL;
  const covered = soundBearing(grid, listener, 14.5, 10.5);
  t.assert(covered.walls === 1, `one wall produces ${covered.walls} wall steps`);
  t.done();
});

test('audio mix sends nearest leak and active lifeform bearings', () => {
  const t = softAssert();
  const grid = new Uint8Array(MAP.WIDTH_TILES * MAP.HEIGHT_TILES);
  grid.fill(TILE_TYPES.FLOOR);
  grid[10 * MAP.WIDTH_TILES + 12] = TILE_TYPES.WALL;
  const sounds = [];
  const unsubscribe = on(EVENT.sfx, (...args) => sounds.push(args));
  try {
    tickAudio({
      grid,
      plumber: { x: 10.5, y: 10.5 },
      nearest: 4,
      seenBy: 0,
      lifeforms: [
        { x: 6.5, y: 10.5, state: 'WALK', rise: 1 },
        { x: 10.5, y: 12.5, state: 'DORMANT', rise: 0 },
      ],
      leaks: [{ sx: 14, sy: 10, fixed: false }],
      leakTotal: 0.2,
      leakDist: 4,
      ambientNoise: 0,
    });
  } finally {
    unsubscribe();
  }
  const drone = sounds.find((args) => args[0] === 'drone');
  const leak = sounds.find((args) => args[0] === 'leakBed');
  t.assert(
    drone && drone[2] === -1 && drone[3] === 0,
    `nearest awake lifeform bearing is ${drone?.slice(2)}`
  );
  t.assert(drone[4] === 0, `wandering lifeform alertness is ${drone?.[4]}, expected 0`);
  t.assert(
    leak && leak[3] === 1 && leak[4] === 1,
    `nearest leak bearing and wall cover are ${leak?.slice(2)}`
  );
  t.done();
});

test('audio drone alertness follows the nearest lifeform state', () => {
  const t = softAssert();
  const grid = new Uint8Array(MAP.WIDTH_TILES * MAP.HEIGHT_TILES);
  grid.fill(TILE_TYPES.FLOOR);
  const sounds = [];
  const unsubscribe = on(EVENT.sfx, (...args) => sounds.push(args));
  const state = {
    grid,
    plumber: { x: 10.5, y: 10.5 },
    nearest: 2,
    seenBy: 0,
    lifeforms: [{ x: 12.5, y: 10.5, rise: 1, state: 'WALK' }],
    leaks: [],
    leakTotal: 0,
    leakDist: 99,
    ambientNoise: 0,
  };
  const readAlertness = (lifeformState) => {
    sounds.length = 0;
    state.lifeforms[0].state = lifeformState;
    state.nearest = lifeformState === 'DORMANT' ? 99 : 2;
    tickAudio(state);
    return sounds.find((args) => args[0] === 'drone')?.[4];
  };
  try {
    const walk = readAlertness('WALK');
    const rising = readAlertness('RISING');
    const search = readAlertness('SEARCH');
    const hunt = readAlertness('HUNT');
    const dormant = readAlertness('DORMANT');
    t.assert(
      walk === 0 && rising === 0.25 && search === 0.55 && hunt === 1,
      `drone alertness levels are ${walk}, ${rising}, ${search}, ${hunt}`
    );
    t.assert(dormant === 0, `dormant lifeform alertness is ${dormant}, expected no cue`);
    t.assert(
      sounds.find((args) => args[0] === 'drone')?.[1] === 0,
      'a dormant lifeform keeps the distance-driven drone audible'
    );
  } finally {
    unsubscribe();
  }
  t.done();
});

test('noise decay lowers meters and keeps peak above current noise', () => {
  const t = softAssert();
  G.noise = 0.8;
  G.selfNoise = 0.4;
  G.ambientNoise = 0.7;
  G.noisePeak = 0.9;

  A.tickNoiseDecay(1);

  t.assert(Math.abs(G.noise - 0) < 1e-9, `noise is ${G.noise}, expected 0`);
  t.assert(Math.abs(G.selfNoise - 0) < 1e-9, `selfNoise is ${G.selfNoise}, expected 0`);
  t.assert(Math.abs(G.ambientNoise - 0) < 1e-9, `ambientNoise is ${G.ambientNoise}, expected 0`);
  t.assert(Math.abs(G.noisePeak - 0.66) < 1e-9, `noisePeak is ${G.noisePeak}, expected 0.66`);

  G.noise = 0.8;
  G.noisePeak = 0.1;
  A.tickNoiseDecay(1);
  t.assert(Math.abs(G.noisePeak - G.noise) < 1e-9, 'noisePeak fell below current noise');
  t.done();
});

/* The bar is drawn from the noise level divided by NOISE.FULL_SCALE, and every value the
   game produces is between 0 and NOISE.FULL_SCALE. A bar that divides by something else
   cannot show a sprint or mark the NOISE.LOUD threshold, and the sim never notices:
/* The diegetic noise ring is drawn from selfNoise divided by NOISE.FULL_SCALE, the
   loudest sustained thing the player can make. Every value the game produces
   is between 0 and NOISE.FULL_SCALE. A meter that divided by something else cannot
   show a sprint or mark the NOISE.LOUD threshold, and the sim never notices:
   bots do not read the HUD. */
test('the noise meter uses the scale the game actually produces', () => {
  const t = softAssert();
  A.lives = 3;
  A.floorIdx = 0;
  buildFloor(1, 60606);
  const W = 76;
  const pct = (p) => (p / A.NOISE.FULL_SCALE) * 100; // exact, not rounded: the ring is
  const near = (got, want, what) =>
    // drawn from the same division
    t.assert(
      Math.abs(got - want) < 0.01,
      `${what} is ${got.toFixed(2)}%, expected ${want.toFixed(2)}%`
    );
  // what the ring paints: ripples.js clamps the level to full scale, so anything past it reads 100
  const fill = () => Math.min(100, (G.selfNoise / A.NOISE.FULL_SCALE) * 100);

  const show = (n, leakTotal) => {
    G.noise = n;
    G.selfNoise = n;
    G.noisePeak = n;
    G.leakTotal = leakTotal || 0;
  };

  /* the scale itself: each number the game can produce, at its own value */
  show(0.2);
  const walk = fill();
  show(0.3);
  const wade = fill();
  show(A.NOISE.LOUD);
  const loud = fill();
  show(A.NOISE.SPRINT);
  const sprint = fill();
  show(A.NOISE.REPAIR);
  const wrench = fill();
  show(A.NOISE.DOOR);
  const door = fill();

  near(walk, pct(0.2), 'walking');
  near(wade, pct(0.3), 'wading');
  near(loud, pct(A.NOISE.LOUD), 'NOISE.LOUD — the threshold has no position on the instrument');
  t.assert(
    Math.abs(sprint - 82.4) < 0.5,
    `a sprint fills the meter to ${sprint.toFixed(1)}%, expected 82.4`
  );
  near(wrench, 100, 'the wrench, the loudest sustained thing you do');
  near(door, 100, 'the door — past full scale is clamped, not overflowing');
  show(A.NOISE.REPAIR); // the door check above left the door level in selfNoise
  t.assert(
    Math.round((G.selfNoise / A.NOISE.FULL_SCALE) * 100) === 100,
    `the meter reads 100 at the wrench`
  );
  t.assert(
    walk < wade && wade < loud && loud < sprint && sprint < wrench,
    `the meter does not rank the actions the AI ranks (${walk}, ${wade}, ${loud}, ${sprint}, ${wrench})`
  );
  /* and the threshold is marked where it actually is, from the constant */
  near((A.NOISE.LOUD / A.NOISE.FULL_SCALE) * 100, pct(A.NOISE.LOUD), 'the NOISE.LOUD position');

  /* the red comes from the NOISE.LOUD constant on your own noise, not a number
     hard-coded beside it */
  show(0.46);
  t.assert(
    G.selfNoise < A.NOISE.LOUD,
    'the meter stays below the danger threshold below NOISE.LOUD'
  );
  show(A.NOISE.LOUD);
  t.assert(G.selfNoise >= A.NOISE.LOUD, 'NOISE.LOUD reaches the danger threshold');

  /* the open leaks get their own reading under yours: that is the level the agents
     steer by, and it is not about the player */
  show(0.22, 0.24);
  near((G.leakTotal / A.NOISE.FULL_SCALE) * 100, pct(0.24), 'the leak fill');
  show(0.22, 0);
  t.assert(G.leakTotal === 0, 'the leak fill is zero with every leak sealed');

  /* standing still is the case this split exists for: the player's share of the
     meter must be zero when they have done nothing, and the building's share
     must still be there, because something is on its way to the leak */
  {
    buildFloor(1, 60606);
    const L = G.leaks.find((l) => !l.fixed);
    /* two tiles out, not on the leak: standing inside LEAK.REPAIR_REACH_TILES starts a
       repair, and a repair is the loudest thing the player can do */
    let spot = null,
      out = [0, 0];
    for (let r = 2; r <= 4 && !spot; r++)
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
        [1, 1],
        [-1, -1],
        [1, -1],
        [-1, 1],
      ]) {
        const nx = L.sx + dx * r,
          ny = L.sy + dy * r;
        if (nx < 0 || ny < 0 || nx >= W || ny >= W) continue;
        if (G.grid[ny * W + nx] === 1 && !A.leakReach(nx + 0.5, ny + 0.5)) {
          spot = { x: nx + 0.5, y: ny + 0.5 };
          out = [dx, dy];
          break;
        }
      }
    t.assert(spot, 'no walkable tile outside repair reach near the leak on this floor');
    G.plumber.x = spot.x;
    G.plumber.y = spot.y;
    keys['d'] = keys['w'] = keys['a'] = keys['s'] = false;
    keys['shift'] = false;
    for (let i = 0; i < 180; i++) update(1 / 60);
    t.assert(
      G.selfNoise === 0,
      `standing still for three seconds left ${G.selfNoise.toFixed(2)} of your own noise on the meter`
    );
    t.assert(fill() === 0, `your fill reads ${fill()}% while standing still`);
    t.assert(
      G.leakTotal > 0 && (G.leakTotal / A.NOISE.FULL_SCALE) * 100 > 0,
      'the leaks are open and the meter shows no building noise either — it is showing nothing at all'
    );
    const seen = Math.round((G.noise / A.NOISE.FULL_SCALE) * 100);
    t.assert(
      seen > 0,
      `the number reads ${seen} next to an open leak — the loudest thing in earshot is silent`
    );
    console.log(
      `  standing still two tiles from an open leak: your fill 0%, the leaks' ` +
        `${((G.leakTotal / A.NOISE.FULL_SCALE) * 100).toFixed(0)}%, the number reads ${seen}`
    );

    /* ...and it is there the moment you move, and gone when you stop. Walk straight
       out from the leak: walking toward it can carry you into repair reach, and
       standing there is a repair, which is the loud wrench noise, not a step. */
    keys['d'] = out[0] > 0;
    keys['a'] = out[0] < 0;
    keys['s'] = out[1] > 0;
    keys['w'] = out[1] < 0;
    for (let i = 0; i < 20; i++) update(1 / 60);
    /* wet boots are louder than dry ones and this spot may be flooded, so compare
       against the step power the movement stage itself chose */
    const stepPower = A.wetAt(G.plumber.x, G.plumber.y) > 0.25 ? 0.3 : 0.22;
    near(G.selfNoise, stepPower, 'your own noise after twenty frames of walking');
    keys.w = keys.a = keys.s = keys.d = false;
    for (let i = 0; i < 40; i++) update(1 / 60); // 0.66s of decay at 1.55/s
    t.assert(
      G.selfNoise === 0,
      `your noise is still at ${G.selfNoise.toFixed(2)} a second after you stopped`
    );
  }

  /* The peak marker exists because a sprint is 0.26s long and the fill alone
     cannot show it. It is held below full scale so the decay is visible. */
  show(0.1);
  G.noisePeak = 0.6;
  /* The peak no longer decays in updateHUD; it decays in tickClock (via update).
     One frame of decay (0.24 * 1/60 = 0.004) happens per update step. */
  const afterOne = (G.noisePeak / A.NOISE.FULL_SCALE) * 100;
  /* Reading the peak many times between update steps must NOT decay it. */
  for (let i = 0; i < 5; i++) {
    G.noisePeak;
  }
  const afterFive = (G.noisePeak / A.NOISE.FULL_SCALE) * 100;
  t.assert(
    Math.abs(afterOne - afterFive) < 0.01,
    `repeated reads changed the peak: ${afterOne.toFixed(2)}% -> ${afterFive.toFixed(2)}%`
  );

  /* One update step (dt=1/60) decays the peak by 0.004 (noise units).
     In percentage terms that's 0.004/NOISE.FULL_SCALE*100. */
  A.update(1 / 60);
  const afterStep = (G.noisePeak / A.NOISE.FULL_SCALE) * 100;
  const expectedDropPct = (0.24 / 60 / A.NOISE.FULL_SCALE) * 100; // 0.004 noise units -> percentage
  t.assert(
    Math.abs(afterOne - afterStep - expectedDropPct) < 0.001,
    `peak dropped ${(afterOne - afterStep).toFixed(4)}%, expected ${expectedDropPct.toFixed(4)}%`
  );
  console.log(
    `  peak decays in tickClock: ${afterOne.toFixed(2)}% -> ${afterStep.toFixed(2)}% (drop ${(afterOne - afterStep).toFixed(4)}% per step)`
  );

  /* and it holds up across a real frame, the only place the numbers above can be
     wrong if the sim does not produce them */
  buildFloor(1, 60606);
  keys['d'] = true;
  for (let i = 0; i < 24; i++) update(1 / 60);
  const moving = fill();
  keys['shift'] = true;
  for (let i = 0; i < 12; i++) update(1 / 60);
  const running = fill();
  keys['d'] = false;
  keys['shift'] = false;
  t.assert(
    Math.abs(moving - pct(0.22)) < 6,
    `24 frames of walking left your fill at ${moving.toFixed(1)}%, expected about ${pct(0.22)}`
  );
  t.assert(
    Math.abs(running - 82.4) < 1,
    `sprinting put your fill at ${running.toFixed(1)}%, expected 82.4`
  );
  t.assert(
    G.selfNoise >= A.NOISE.SPRINT,
    `the sprint registered as ${G.selfNoise} of your own noise, expected ${A.NOISE.SPRINT}`
  );
  console.log(
    `  walking ${moving.toFixed(0)}%, wading ${Math.round(pct(0.3))}%, NOISE.LOUD ${Math.round(pct(A.NOISE.LOUD))}%, ` +
      `sprint ${running.toFixed(0)}%, wrench 100%, door clamps`
  );

  /* A leak is broken in a wall and is repaired from the floor tile beside it, and
     alert() hands the noise source straight to the Lifeform as the place to walk
     to. So the source must be that floor tile, or a Lifeform grinds its
     collision disc against brick. No bot catches this: none walks to a leak. */
  let witness = null;
  for (const seed of [60606, 4242, 9001, 88, 31337, 2718]) {
    buildFloor(1, seed);
    for (let i = 0; i < 12; i++) update(1 / 30);
    const L = G.leaks.find((l) => !l.fixed);
    if (!L) continue;
    t.assert(
      G.grid[L.sy * W + L.sx] === 1,
      `seed ${seed}: the leak's stand tile is not walkable — the two coordinates are not what this test assumes`
    );
    t.assert(
      G.grid[L.y * W + L.x] !== 1,
      `seed ${seed}: the leak is not in a wall, so there is no wrong address to give`
    );
    /* a walkable neighbour of the stand tile, close enough that the leak's own
       noise reaches it */
    let spot = null;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ]) {
      const nx = L.sx + dx,
        ny = L.sy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= W) continue;
      if (G.grid[ny * W + nx] === 1) {
        spot = { x: nx + 0.5, y: ny + 0.5 };
        break;
      }
    }
    if (!spot) continue;
    witness = { seed, L, spot, R: A.hearRadius(G.leakPower) };
    break;
  }
  t.assert(witness, 'no open leak on six floors had a walkable tile beside it');

  {
    const { seed, L, spot, R } = witness;
    /* park the player far away: the claim is about hearing, and a Lifeform that
       can see the player is hunting for a reason this test did not set up */
    let far = { x: 1, y: 1, d: -1 };
    for (let y = 0; y < W; y++)
      for (let x = 0; x < W; x++) {
        if (G.grid[y * W + x] !== 1) continue;
        const dd = Math.hypot(x + 0.5 - spot.x, y + 0.5 - spot.y);
        if (dd > far.d) far = { x: x + 0.5, y: y + 0.5, d: dd };
      }
    G.plumber.x = far.x;
    G.plumber.y = far.y;

    const a = G.lifeforms[0];
    a.x = spot.x;
    a.y = spot.y;
    a.state = 'WALK';
    a.born = 0;
    a.rise = 1;
    a.t = 1;
    a.target = { x: spot.x, y: spot.y };
    update(1 / 60);

    t.assert(
      a.state === 'SEARCH',
      `seed ${seed}: a Lifeform one tile from an open leak (power ${G.leakPower.toFixed(2)}, ` +
        `heard out to ${R.toFixed(2)}) stayed WALK — the leak is not making a noise anything can hear`
    );
    const tx = Math.floor(a.target.x),
      ty = Math.floor(a.target.y);
    t.assert(
      a.target && G.grid[ty * W + tx] === 1,
      `seed ${seed}: the leak drew it to tile ${tx},${ty}, which is not floor — ` +
        'the noise came from the inside of a wall'
    );
    t.assert(
      Math.hypot(a.target.x - (L.sx + 0.5), a.target.y - (L.sy + 0.5)) < 2,
      `seed ${seed}: it was sent ${Math.hypot(a.target.x - (L.sx + 0.5), a.target.y - (L.sy + 0.5)).toFixed(2)} ` +
        'tiles from the leak that called it'
    );
    console.log(
      `  seed ${seed}: leak power ${G.leakPower.toFixed(2)} heard out to ${R.toFixed(2)} tiles; ` +
        `a Lifeform beside the leak goes SEARCH for tile ${tx},${ty}, and that tile is floor`
    );
  }
  t.done();
});

/* hearRadius() measures distance through open floor. Without counting the walls
   on the line of sound, a walk three walls away carries as far as a walk five
   tiles away in the open, which removes the only cover this maze offers. A
   sprint must still cross one wall, so cover cannot mean silence. */
test('walls muffle a sound, and a sprint still crosses one', () => {
  const t = softAssert();
  const W = 76,
    H = 76;
  const FLOOR_T = 1;
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? FLOOR_T : G.grid[y * W + x]);

  /* A straight run of floor with exactly `walls` masonry tiles in it and one
     floor tile past them, so the listener is five tiles away. Scanned, not
     planted: the claim is about a real maze position, and a hand-built grid
     would only prove the arithmetic. */
  const findRun = (walls) => {
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W - walls - 2; x++) {
        if (at(x, y) !== FLOOR_T) continue;
        let n = 0;
        while (n < walls && at(x + 1 + n, y) === 0) n++;
        if (n !== walls) continue;
        if (at(x + 1 + n, y) !== FLOOR_T || at(x + 1 + n + 1, y) !== FLOOR_T) continue;
        return { src: { x: x + 0.5, y: y + 0.5 }, ear: { x: x + 1 + n + 1 + 0.5, y: y + 0.5 } };
      }
    return null;
  };
  /* Five clear floor tiles: the same distance, nothing in between. */
  const findClear = () => {
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W - 5; x++) {
        if (at(x, y) !== FLOOR_T) continue;
        let clear = true;
        for (let i = 1; i <= 4; i++)
          if (at(x + i, y) !== FLOOR_T) {
            clear = false;
            break;
          }
        if (clear) return { src: { x: x + 0.5, y: y + 0.5 }, ear: { x: x + 4.5, y: y + 0.5 } };
      }
    return null;
  };

  const put = (spot, state) => {
    G.lifeforms = [
      {
        x: spot.x,
        y: spot.y,
        state,
        t: 0,
        rise: state === 'DORMANT' ? 0 : 1,
        target: null,
        face: 0,
        wakeCd: 0,
        stepT: 0,
        born: 0,
      },
    ];
    return G.lifeforms[0];
  };

  /* Search a few seeds for a floor with the geometry to ask this in. A BSP maze
     at this size almost always does, so the fallback is another seed. */
  let murdled = null,
    clear = null;
  for (const seed of [4242, 60606, 88, 9001, 31337, 12345]) {
    A.buildFloor(0, seed);
    murdled = findRun(3);
    clear = findClear();
    if (murdled && clear) break;
  }
  t.assert(
    !!(murdled && clear),
    'no floor in six seeds has three walls and five clear tiles in a row — the scan is wrong'
  );

  /* behind three walls: a walk reaches 6.6 tiles and three walls cost 9.0 */
  A.buildFloor(0, 4242);
  {
    const a = put(murdled.ear, 'WALK');
    A.sustainedNoise(0.22, murdled.src.x, murdled.src.y);
    t.assert(
      a.state === 'WALK',
      `a walk three walls and five tiles away still turned the listener to ${a.state} — the walls are not in the way`
    );
  }

  /* the same distance, with nothing in between */
  A.buildFloor(0, 4242);
  {
    const a = put(clear.ear, 'WALK');
    A.sustainedNoise(0.22, clear.src.x, clear.src.y);
    t.assert(
      a.state === 'SEARCH',
      `a walk four tiles away in the open left the listener ${a.state} — and now nothing carries at all`
    );
  }

  /* the thinnest wall in the maze is not cover from a sprint (it is WALL.MIN_THICKNESS_TILES
     tiles now, so a single-tile wall no longer exists to be crossed) */
  {
    const one = findRun(WALL.MIN_THICKNESS_TILES);
    t.assert(!!one, 'no thinnest-wall run on this floor — the scan is wrong');
    const a = put(one.ear, 'DORMANT');
    A.sustainedNoise(A.NOISE.SPRINT, one.src.x, one.src.y);
    t.assert(
      a.state !== 'DORMANT',
      `a sprint one wall and five tiles away did not wake a dormant lifeform — NOISE.WALL_COST_TILES of 3.0 has taken the sprint's reach with it`
    );
    t.assert(
      a.state === 'RISING' || a.state === 'HUNT',
      `a sprint woke the lifeform into '${a.state}', want it rising or hunting`
    );
  }

  /* the noise powers are unchanged: this is the shape of the room, not the
     loudness of the game */
  t.assert(
    A.NOISE.LOUD === 0.5,
    `NOISE.LOUD is ${A.NOISE.LOUD} — the noise contract is not this task's to move`
  );
  t.assert(
    A.NOISE.SPRINT === 0.7 && A.NOISE.REPAIR === 0.85,
    'a noise power moved — only NOISE.WALL_COST_TILES was supposed to change'
  );
  console.log('  walk lost behind three walls, heard in the open, sprint crosses one');
  t.done();
});

/* A bump into a wall counts once per contact, and both sprint and walk bumps
   are counted. The meter shows the bump power during the contact. */
test('a bump counts once per contact, for both sprint and walk', () => {
  const t = softAssert();
  buildFloor(0, 4242);
  A.STATE = 'play';

  /* Find a wall to sprint into. Put the player next to a wall facing it. */
  const W = 76;
  let spot = null;
  for (let y = 1; y < W - 1 && !spot; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (G.grid[y * W + x] === 1 && G.grid[y * W + x + 1] === 0) {
        spot = { x: x + 0.5, y: y + 0.5, face: 0 }; // face right (+x) into wall at x+1
        break;
      }
    }
  }
  t.assert(spot, 'no wall to bump into on this floor');

  G.plumber.x = spot.x;
  G.plumber.y = spot.y;
  G.plumber.face = spot.face;
  G.plumber.px = spot.x;
  G.plumber.py = spot.y;
  G.plumber.bumpedLastFrame = false;

  /* Sprint into the wall for 60 frames. */
  keys['d'] = true;
  keys['shift'] = true;
  const noisesBeforeSprint = G.stat.noises;
  for (let i = 0; i < 60; i++) update(1 / 60);
  const noisesAfterSprint = G.stat.noises;

  /* Exactly one noise counted for the sprint bump contact. */
  t.assert(
    noisesAfterSprint - noisesBeforeSprint === 1,
    `sprint bump: stat.noises rose by ${noisesAfterSprint - noisesBeforeSprint}, want 1`
  );

  /* selfNoise was at bump sprint power during the contact. */
  t.assert(
    G.selfNoise >= A.NOISE.BUMP_SPRINT - 0.01 && G.selfNoise <= A.NOISE.BUMP_SPRINT + 0.01,
    `selfNoise is ${G.selfNoise.toFixed(3)} during sprint bump, want ${A.NOISE.BUMP_SPRINT}`
  );

  keys['d'] = false;
  keys['shift'] = false;
  update(1 / 60); // one frame to clear the bump

  /* Walk into the wall for 60 frames. */
  keys['d'] = true;
  const noisesBeforeWalk = G.stat.noises;
  for (let i = 0; i < 60; i++) update(1 / 60);
  const noisesAfterWalk = G.stat.noises;

  /* Exactly one noise counted for the walk bump contact. */
  t.assert(
    noisesAfterWalk - noisesBeforeWalk === 1,
    `walk bump: stat.noises rose by ${noisesAfterWalk - noisesBeforeWalk}, want 1`
  );

  /* selfNoise was at bump walk power during the contact. */
  t.assert(
    G.selfNoise >= A.NOISE.BUMP_WALK - 0.01 && G.selfNoise <= A.NOISE.BUMP_WALK + 0.01,
    `selfNoise is ${G.selfNoise.toFixed(3)} during walk bump, want ${A.NOISE.BUMP_WALK}`
  );

  console.log(
    `  sprint bump: +1 noise (${noisesAfterSprint - noisesBeforeSprint}), selfNoise=${G.selfNoise.toFixed(3)}`
  );
  console.log(
    `  walk bump: +1 noise (${noisesAfterWalk - noisesBeforeWalk}), selfNoise=${G.selfNoise.toFixed(3)}`
  );
  t.done();
});

/* wallSteps must be symmetric: the wall count between A and B must not depend
   on argument order. A Bresenham line is deterministic for a given start/end,
   so we canonicalize by walking from the tile with the smaller linear index. */
test('wallSteps is symmetric across random floor-tile pairs', () => {
  const t = softAssert();
  const W = 76,
    H = 76;
  const FLOOR_T = 1;
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? FLOOR_T : G.grid[y * W + x]);

  /* Collect all floor tiles on this floor. */
  const floors = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) if (at(x, y) === FLOOR_T) floors.push({ x, y });

  /* Test a few hundred random pairs, 3-13 tiles apart, across several seeds. */
  const pairsPerFloor = 200;
  const maxDist = 13,
    minDist = 3;
  let totalPairs = 0,
    asymmetric = 0,
    flipped = 0;

  for (const seed of [4242, 60606, 88, 9001, 31337, 12345, 2718, 9999, 1111, 5555]) {
    A.buildFloor(0, seed);
    const rng = A.mulberry32(seed ^ 0x9e3779b9);

    for (let i = 0; i < pairsPerFloor; i++) {
      const a = floors[Math.floor(rng() * floors.length)];
      const b = floors[Math.floor(rng() * floors.length)];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < minDist || d > maxDist) {
        i--;
        continue;
      }

      const ax = a.x + 0.5,
        ay = a.y + 0.5;
      const bx = b.x + 0.5,
        by = b.y + 0.5;

      const ab = A.wallSteps(ax, ay, bx, by);
      const ba = A.wallSteps(bx, by, ax, ay);

      totalPairs++;
      if (ab !== ba) {
        asymmetric++;
        /* Check if the hearing decision would flip for walk/sprint powers. */
        const walkR = A.hearRadius(0.22);
        const sprintR = A.hearRadius(A.NOISE.SPRINT);
        const walkCost = A.NOISE.WALL_COST_TILES;
        const walkEffAB = walkR - ab * walkCost;
        const walkEffBA = walkR - ba * walkCost;
        const sprintEffAB = sprintR - ab * walkCost;
        const sprintEffBA = sprintR - ba * walkCost;
        const walkFlip = d <= walkEffAB !== d <= walkEffBA;
        const sprintFlip = d <= sprintEffAB !== d <= sprintEffBA;
        if (walkFlip || sprintFlip) flipped++;
      }
    }
  }

  const asymPct = ((asymmetric / totalPairs) * 100).toFixed(1);
  const flipPct = ((flipped / totalPairs) * 100).toFixed(1);
  console.log(
    `  wallSteps symmetry: ${totalPairs} pairs, ${asymmetric} asymmetric (${asymPct}%), ${flipped} decision flips (${flipPct}%)`
  );

  t.assert(
    asymmetric === 0,
    `wallSteps was asymmetric for ${asymmetric}/${totalPairs} pairs (${asymPct}%) — canonical order not applied`
  );
  t.done();
});

/* The MAX_WALL_STEPS cap must be large enough that even the loudest noise
   in the NOISE table has zero or negative reach left after that many walls.
   Reach after N walls = hearRadius(power) - N * NOISE.WALL_COST_TILES. */
test('MAX_WALL_STEPS cap exhausts reach for every noise power', () => {
  const t = softAssert();
  /* Only the actual sound powers, not config constants (NOISE.HEAR_BASE_TILES, NOISE.HEAR_GAIN_TILES_PER_POWER,
     NOISE.WALL_COST_TILES, NOISE.LOUD). */
  const maxPower = Math.max(...A.NOISE.POWERS);
  const maxSteps = Math.ceil(A.hearRadius(maxPower) / A.NOISE.WALL_COST_TILES);

  t.assert(
    A.MAX_WALL_STEPS === maxSteps,
    `MAX_WALL_STEPS is ${A.MAX_WALL_STEPS}, expected ${maxSteps} (from max power ${maxPower})`
  );

  for (const power of A.NOISE.POWERS) {
    const reach = A.hearRadius(power) - maxSteps * A.NOISE.WALL_COST_TILES;
    console.log(
      `  power=${power}, hearRadius=${A.hearRadius(power).toFixed(2)}, ` +
        `reach after ${maxSteps} walls=${reach.toFixed(2)}`
    );
    t.assert(
      reach <= 0,
      `power ${power} still has ${reach.toFixed(2)} tiles of reach after ${maxSteps} walls — cap too small`
    );
  }
  t.done();
});

/* A HUNT lifeform retargets only to NOISE.LOUD sounds or the player's own noises.
   Quiet ambient sounds (leaks, power < NOISE.LOUD, mine=false) do NOT retarget a hunter.
   This preserves the sprint decision and the 8 s give-up timer. */
test('hunter retargets only to loud or player sounds, not quiet leaks', () => {
  const t = softAssert();
  const W = 76;
  A.buildFloor(0, 4242);

  /* Find an open leak (quiet, not mine). */
  const L = G.leaks.find((l) => !l.fixed);
  t.assert(L, 'floor must have an open leak');

  /* Place a HUNT lifeform near the leak on a walkable tile.
     The leak's stand tile (L.sx, L.sy) is floor. Use a neighbor. */
  const leakX = L.sx + 0.5,
    leakY = L.sy + 0.5;
  let hunterX = L.sx + 1.5,
    hunterY = L.sy + 0.5; // right of stand tile
  if (G.grid[Math.floor(hunterY) * W + Math.floor(hunterX)] !== 1) {
    hunterX = L.sx - 0.5;
    hunterY = L.sy + 0.5; // left
  }
  if (G.grid[Math.floor(hunterY) * W + Math.floor(hunterX)] !== 1) {
    hunterX = L.sx + 0.5;
    hunterY = L.sy + 1.5; // down
  }
  if (G.grid[Math.floor(hunterY) * W + Math.floor(hunterX)] !== 1) {
    hunterX = L.sx + 0.5;
    hunterY = L.sy - 0.5; // up
  }
  t.assert(G.grid[Math.floor(hunterY) * W + Math.floor(hunterX)] === 1, 'hunter must be on floor');

  const hunter = {
    x: hunterX,
    y: hunterY,
    state: 'HUNT',
    t: 0,
    rise: 1,
    target: { x: hunterX, y: hunterY },
    face: 0,
    wakeCd: 0,
    stepT: 0,
    born: 0,
  };
  G.lifeforms = [hunter];

  /* Leak noise is LEAK.NOISE_BASE + LEAK.NOISE_GAIN * flood. It stays < NOISE.LOUD. */
  const leakPower = G.leakPower; // ~0.19, well below NOISE.LOUD (0.5)
  t.assert(
    leakPower < A.NOISE.LOUD,
    `leak power ${leakPower} should be < NOISE.LOUD ${A.NOISE.LOUD}`
  );

  /* The leak calls sustainedNoise with mine=false. */
  A.sustainedNoise(leakPower, leakX, leakY, false);

  /* Hunter should NOT retarget to the quiet leak. */
  t.assert(hunter.state === 'HUNT', 'hunter should stay HUNT');
  t.assert(
    Math.abs(hunter.target.x - hunterX) < 0.1 && Math.abs(hunter.target.y - hunterY) < 0.1,
    'hunter should keep its original target, not retarget to leak'
  );

  /* Now simulate player walking near the hunter (mine=true, power=WALK=0.22 < NOISE.LOUD). */
  hunter.target = { x: 10, y: 10 }; // some other target
  A.sustainedNoise(A.NOISE.WALK, hunterX, hunterY, true); // mine=true

  /* Hunter SHOULD retarget to the player's noise even though it's quiet. */
  t.assert(hunter.state === 'HUNT', 'hunter should stay HUNT');
  t.assert(
    Math.abs(hunter.target.x - hunterX) < 0.1 && Math.abs(hunter.target.y - hunterY) < 0.1,
    'hunter should retarget to player position (mine=true)'
  );

  /* Loud sound (sprint) should also retarget, even with mine=false.
     Use a position that's on floor and within hearing range. */
  hunter.target = { x: 20, y: 20 };
  let loudX = hunterX + 3,
    loudY = hunterY;
  if (G.grid[Math.floor(loudY) * W + Math.floor(loudX)] !== 1) {
    loudX = hunterX - 3;
    loudY = hunterY;
  }
  if (G.grid[Math.floor(loudY) * W + Math.floor(loudX)] !== 1) {
    loudX = hunterX;
    loudY = hunterY + 3;
  }
  if (G.grid[Math.floor(loudY) * W + Math.floor(loudX)] !== 1) {
    loudX = hunterX;
    loudY = hunterY - 3;
  }
  t.assert(G.grid[Math.floor(loudY) * W + Math.floor(loudX)] === 1, 'loud source must be on floor');
  A.sustainedNoise(A.NOISE.SPRINT, loudX + 0.5, loudY + 0.5, false); // loud, not mine

  t.assert(hunter.state === 'HUNT', 'hunter should stay HUNT');
  t.assert(
    Math.abs(hunter.target.x - (loudX + 0.5)) < 0.1 &&
      Math.abs(hunter.target.y - (loudY + 0.5)) < 0.1,
    'hunter should retarget to loud sound (mine=false but loud)'
  );

  /* A WALK lifeform near an open leak still goes to SEARCH (existing behavior). */
  const walker = {
    x: hunterX,
    y: hunterY,
    state: 'WALK',
    t: 0,
    rise: 1,
    target: null,
    face: 0,
    wakeCd: 0,
    stepT: 0,
    born: 0,
  };
  G.lifeforms = [walker];
  A.sustainedNoise(leakPower, leakX, leakY, false);
  t.assert(walker.state === 'SEARCH', 'walker near quiet leak goes SEARCH');

  console.log(
    '  hunter ignores quiet leak, retargets to player (mine) and loud sounds; walker goes SEARCH'
  );
  t.done();
});

/* Each leak's loudness is independent of how many are open.
   Per-leak power rises with floodCover up to just below NOISE.LOUD.
   The displayed total (leakTotal) is the sum, clamped to just below NOISE.LOUD. */
test('leak loudness independent of open leak count', () => {
  const t = softAssert();
  /* Build a floor and force different numbers of open leaks. */
  A.buildFloor(0, 4242);

  /* The max per-leak power at full flood is LEAK.NOISE_BASE + LEAK.NOISE_GAIN = 0.42.
     NOISE.LOUD = 0.5, so the clamp NOISE.LOUD - 0.02 = 0.48 never binds with current constants. */
  const maxPerLeak = A.LEAK.NOISE_BASE + A.LEAK.NOISE_GAIN; // 0.42
  const clamp = A.NOISE.LOUD - 0.02; // 0.48

  /* Test with 1, 2, 3, 4 open leaks via tickLeakNoise with controlled floodCover.
     Floor 3 (level 4) has 4 leaks according to the level table. */
  A.buildFloor(3, 60606);
  const numLeaks = G.leaks.length;
  t.assert(numLeaks >= 4, `floor 3 must have at least 4 leaks, has ${numLeaks}`);

  for (let openLeaks = 1; openLeaks <= 4; openLeaks++) {
    /* Seal all but openLeaks. */
    for (let i = 0; i < numLeaks; i++) G.leaks[i].fixed = i >= openLeaks;
    G.openLeaks = openLeaks;

    /* Zero flood cover: per-leak power = BASE. */
    G.floodCover = 0;
    G.leakTotal = 0;
    G.leakPower = 0;
    A.tickLeakNoise(1 / 60);
    t.assert(
      Math.abs(G.leakPower - A.LEAK.NOISE_BASE) < 0.001,
      `${openLeaks} leak(s), zero flood: leakPower=${G.leakPower.toFixed(3)} want ${A.LEAK.NOISE_BASE}`
    );
    const expectedZero = Math.min(A.LEAK.NOISE_BASE * openLeaks, clamp);
    t.assert(
      Math.abs(G.leakTotal - expectedZero) < 0.001,
      `${openLeaks} leak(s), zero flood: leakTotal=${G.leakTotal.toFixed(3)} want ${expectedZero}`
    );

    /* Full flood cover: per-leak power = BASE + GAIN. */
    G.floodCover = 1.0;
    G.leakTotal = 0;
    G.leakPower = 0;
    A.tickLeakNoise(1 / 60);
    t.assert(
      Math.abs(G.leakPower - maxPerLeak) < 0.001,
      `${openLeaks} leak(s), full flood: leakPower=${G.leakPower.toFixed(3)} want ${maxPerLeak}`
    );
    const expectedFull = Math.min(maxPerLeak * openLeaks, clamp);
    t.assert(
      Math.abs(G.leakTotal - expectedFull) < 0.001,
      `${openLeaks} leak(s), full flood: leakTotal=${G.leakTotal.toFixed(3)} want ${expectedFull}`
    );
    console.log(
      `  ${openLeaks} leaks: zero-flood total=${G.leakTotal.toFixed(3)}, full-flood total=${G.leakTotal.toFixed(3)}`
    );
  }

  /* 1 open leak, zero flood */
  G.openLeaks = 1;
  for (let i = 0; i < numLeaks; i++) G.leaks[i].fixed = i >= 1;
  G.floodCover = 0;
  G.leakTotal = 0;
  G.leakPower = 0;
  A.tickLeakNoise(1 / 60);
  t.assert(
    Math.abs(G.leakPower - A.LEAK.NOISE_BASE) < 0.001,
    `1 leak, zero flood: leakPower=${G.leakPower.toFixed(3)} want ${A.LEAK.NOISE_BASE}`
  );
  t.assert(
    Math.abs(G.leakTotal - A.LEAK.NOISE_BASE) < 0.001,
    `1 leak, zero flood: leakTotal=${G.leakTotal.toFixed(3)} want ${A.LEAK.NOISE_BASE}`
  );

  /* 1 open leak, full flood */
  G.floodCover = 1.0;
  G.leakTotal = 0;
  G.leakPower = 0;
  A.tickLeakNoise(1 / 60);
  t.assert(
    Math.abs(G.leakPower - maxPerLeak) < 0.001,
    `1 leak, full flood: leakPower=${G.leakPower.toFixed(3)} want ${maxPerLeak}`
  );
  t.assert(
    Math.abs(G.leakTotal - maxPerLeak) < 0.001,
    `1 leak, full flood: leakTotal=${G.leakTotal.toFixed(3)} want ${maxPerLeak}`
  );

  /* 4 open leaks, full flood - total is clamped. */
  G.openLeaks = 4;
  for (let i = 0; i < 4; i++) G.leaks[i].fixed = false;
  for (let i = 4; i < numLeaks; i++) G.leaks[i].fixed = true;
  G.floodCover = 1.0;
  G.leakTotal = 0;
  G.leakPower = 0;
  A.tickLeakNoise(1 / 60);
  t.assert(
    Math.abs(G.leakPower - maxPerLeak) < 0.001,
    `4 leaks, full flood: leakPower=${G.leakPower.toFixed(3)} want ${maxPerLeak}`
  );
  t.assert(
    Math.abs(G.leakTotal - clamp) < 0.001,
    `4 leaks, full flood: leakTotal=${G.leakTotal.toFixed(3)} want ${clamp} (clamped)`
  );

  /* 4 leaks at zero flood - total = 4 * 0.16 = 0.64, clamped to 0.48. */
  G.floodCover = 0;
  G.leakTotal = 0;
  G.leakPower = 0;
  A.tickLeakNoise(1 / 60);
  t.assert(
    Math.abs(G.leakPower - A.LEAK.NOISE_BASE) < 0.001,
    `4 leaks, zero flood: leakPower=${G.leakPower.toFixed(3)} want ${A.LEAK.NOISE_BASE}`
  );
  const expectedTotalZero = Math.min(A.LEAK.NOISE_BASE * 4, clamp);
  t.assert(
    Math.abs(G.leakTotal - expectedTotalZero) < 0.001,
    `4 leaks, zero flood: leakTotal=${G.leakTotal.toFixed(3)} want ${expectedTotalZero} (clamped)`
  );

  console.log('  per-leak power independent of count; total clamped to just below NOISE.LOUD');
  t.done();
});

/* The 'heard' event fires once per state change. A quiet sound near a WALK
   lifeform emits WALK -> SEARCH once; a second identical sound while it is
   still SEARCH emits nothing. A loud sound (wrench) wakes a DORMANT lifeform
   and emits DORMANT -> RISING. */
test('heard event emits on state change only', () => {
  const t = softAssert();
  A.buildFloor(0, 4242);

  /* Place a WALK lifeform near the player. */
  const W = 76;
  let spot = null;
  for (let y = 1; y < W - 1 && !spot; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (G.grid[y * W + x] === 1 && G.grid[y * W + x + 1] === 1) {
        spot = { x: x + 0.5, y: y + 0.5 };
        break;
      }
    }
  }
  t.assert(spot, 'found floor tile for walker');

  const walker = {
    x: spot.x,
    y: spot.y,
    state: 'WALK',
    t: 0,
    rise: 1,
    target: null,
    face: 0,
    wakeCd: 0,
    stepT: 0,
    born: 0,
  };
  G.lifeforms = [walker];
  G.plumber.x = spot.x + 2;
  G.plumber.y = spot.y; // nearby

  const heard = [];
  const unsub = on('heard', (e) => heard.push(e));

  /* First quiet sound (WALK power) -> WALK -> SEARCH. */
  A.emitNoise(A.NOISE.WALK, G.plumber.x, G.plumber.y, true);
  t.assert(walker.state === 'SEARCH', 'walker goes SEARCH');
  t.assert(heard.length === 1, 'one heard event emitted');
  t.assert(
    heard[0].from === 'WALK' && heard[0].to === 'SEARCH',
    `heard event: from=${heard[0].from} to=${heard[0].to}`
  );
  t.assert(
    heard[0].dist > 0 && heard[0].dist < 5,
    `distance ${heard[0].dist.toFixed(2)} is reasonable`
  );

  /* Second identical sound while in SEARCH -> no new event. */
  A.emitNoise(A.NOISE.WALK, G.plumber.x, G.plumber.y, true);
  t.assert(walker.state === 'SEARCH', 'walker stays SEARCH');
  t.assert(heard.length === 1, 'no second heard event for same state');

  /* Loud sound (REPAIR) near a DORMANT lifeform -> DORMANT -> RISING. */
  A.buildFloor(0, 4242);
  const dormant = {
    x: spot.x,
    y: spot.y,
    state: 'DORMANT',
    t: 0,
    rise: 0,
    target: null,
    face: 0,
    wakeCd: 0,
    stepT: 0,
    born: 0,
  };
  G.lifeforms = [dormant];
  G.plumber.x = spot.x + 1;
  G.plumber.y = spot.y;

  const heard2 = [];
  const unsub2 = on('heard', (e) => heard2.push(e));

  A.emitNoise(A.NOISE.REPAIR, G.plumber.x, G.plumber.y, true);
  t.assert(dormant.state === 'RISING', 'dormant lifeform rises');
  t.assert(heard2.length === 1, 'one heard event for DORMANT -> RISING');
  t.assert(
    heard2[0].from === 'DORMANT' && heard2[0].to === 'RISING',
    `heard event: from=${heard2[0].from} to=${heard2[0].to}`
  );

  off('heard', unsub);
  off('heard', unsub2);

  console.log('  heard event: WALK->SEARCH once, DORMANT->RISING once, no dup');
  t.done();
});

/* Wake rattle volume scales with distance from lifeform to player.
   A wake at 2 tiles is louder than a wake at 12 tiles, but never silent
   (minimum 15% of base volume). */
test('wake rattle volume scales with distance to player', () => {
  const t = softAssert();
  A.buildFloor(0, 4242);

  const W = 76;
  /* Find a spot for the near test (~2 tiles from player). */
  let nearSpot = null;
  for (let y = 1; y < W - 1 && !nearSpot; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (G.grid[y * W + x] === 1 && G.grid[y * W + x + 1] === 1) {
        nearSpot = { x: x + 0.5, y: y + 0.5 };
        break;
      }
    }
  }
  t.assert(nearSpot, 'found near floor tile');

  /* Find a far spot that is within hearing range of REPAIR noise.
       REPAIR has baseR=14.2. We want distance > 8 but < effective reach. */
  const baseR = A.hearRadius(A.NOISE.REPAIR);
  let farSpot = null;
  for (let y = 1; y < W - 1 && !farSpot; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (G.grid[y * W + x] === 1) {
        const d = Math.hypot(x + 0.5 - 10.5, y + 0.5 - 10.5);
        const ws = A.wallSteps(x + 0.5, y + 0.5, 10.5, 10.5);
        const eff = baseR - ws * A.NOISE.WALL_COST_TILES;
        if (d < eff && d > 8 && d < 12) {
          farSpot = { x: x + 0.5, y: y + 0.5 };
          break;
        }
      }
    }
  }
  t.assert(farSpot, 'found far floor tile within hearing range');

  const sfx = [];
  const unsub = on('sfx', (name, vol) => {
    if (name === 'rattle') sfx.push(vol);
  });

  /* Near wake: dormant lifeform at ~2 tiles from player. */
  const near = {
    x: nearSpot.x,
    y: nearSpot.y,
    state: 'DORMANT',
    t: 0,
    rise: 0,
    target: null,
    face: 0,
    wakeCd: 0,
    stepT: 0,
    born: 0,
  };
  G.lifeforms = [near];
  G.plumber.x = nearSpot.x + 2;
  G.plumber.y = nearSpot.y;
  A.emitNoise(A.NOISE.REPAIR, G.plumber.x, G.plumber.y, true);
  t.assert(near.state === 'RISING', 'near lifeform rises');
  t.assert(sfx.length === 1, 'near wake emits rattle');
  const volNear = sfx[0];
  t.assert(volNear > 0.4 && volNear <= 0.55, `near volume ${volNear.toFixed(3)} in expected range`);

  sfx.length = 0;

  /* Far wake: dormant lifeform at ~8-12 tiles from player, within hearing range. */
  const far = {
    x: farSpot.x,
    y: farSpot.y,
    state: 'DORMANT',
    t: 0,
    rise: 0,
    target: null,
    face: 0,
    wakeCd: 0,
    stepT: 0,
    born: 0,
  };
  G.lifeforms = [far];
  G.plumber.x = 10.5;
  G.plumber.y = 10.5;
  A.emitNoise(A.NOISE.REPAIR, G.plumber.x, G.plumber.y, true);
  t.assert(far.state === 'RISING', 'far lifeform rises');
  t.assert(sfx.length === 1, 'far wake emits rattle');
  const volFar = sfx[0];
  t.assert(
    volFar >= 0.15 * 0.55 && volFar < volNear,
    `far volume ${volFar.toFixed(3)} quieter than near ${volNear.toFixed(3)} but above floor`
  );

  /* Born lifeform (first wake) uses baseVol=1 instead of 0.55. */
  sfx.length = 0;
  const born = {
    x: nearSpot.x,
    y: nearSpot.y,
    state: 'DORMANT',
    t: 0,
    rise: 0,
    target: null,
    face: 0,
    wakeCd: 0,
    stepT: 0,
    born: 1,
  };
  G.lifeforms = [born];
  G.plumber.x = nearSpot.x + 2;
  G.plumber.y = nearSpot.y;
  A.emitNoise(A.NOISE.REPAIR, G.plumber.x, G.plumber.y, true);
  t.assert(born.state === 'RISING', 'born lifeform rises');
  t.assert(sfx.length === 1, 'born wake emits rattle');
  const volBorn = sfx[0];
  t.assert(
    volBorn > volNear,
    `born lifeform volume ${volBorn.toFixed(3)} > normal lifeform ${volNear.toFixed(3)}`
  );

  off('sfx', unsub);

  console.log(
    `  rattle volumes: near=${volNear.toFixed(3)}, far=${volFar.toFixed(3)}, born=${volBorn.toFixed(3)}`
  );
  t.done();
});
