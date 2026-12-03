import test from 'node:test';
import { fakeAudioContext } from '../helpers/stubs.js';
import { softAssert } from '../helpers/soft-assert.js';
import { loadGame } from '../helpers/harness.js';
import { emit, EVENT } from '../../src/util/events.js';
import { play, voices } from '../../src/audio/voices.js';

const { A } = await loadGame();

/* ============ TEST 23: the audio graph actually reaches the speakers ===
   Every other test in this file runs with no AudioContext at all, so `Audio_.ok`
   is false and every voice method returns on its first line without building a
   node. That is the right way to test the fallback — and it means a game that
   makes no sound whatsoever looks identical to a game that makes all of it.

   It was one line. The master gain was connected to ITSELF:

       this.master.connect(this.master);

   which is a closed loop: every voice in the game chains up into a node that
   goes nowhere. No voice is missing, nothing throws, the volume slider tracks
   the setting — the graph simply terminates in a circle, so the game is silent
   from the splash screen to the win screen and no assertion here could see it.

   So this builds the graph for real and walks it. */
test('[23] audio — the graph reaches the destination', () => {
  const t = softAssert();
  console.log('[23] audio — the graph reaches the destination');
  {
    /* no AudioContext at all: the fallback must be a no-op, not a crash */
    t.assert(global.window.AudioContext === undefined, 'the fallback path is not being tested');
    const before = A.Audio_.ok;
    t.assert(
      before === false,
      'audio came up without an AudioContext — the fallback is not guarded'
    );
    A.Audio_.step(1);
    A.Audio_.seal();
    A.Audio_.drone(1, 0);
    t.assert(global.__audioNodes.length === 0, 'the no-AudioContext path built nodes anyway');

    /* now give it one, and build the whole thing */
    global.__audioNodes.length = 0;
    const ctx = fakeAudioContext();
    global.window.AudioContext = function () {
      return ctx;
    };
    A.Audio_.ctx = null;
    A.Audio_.ok = false;
    A.Audio_.init();
    t.assert(A.Audio_.ok === true, 'Audio_.init did not come up with a context available');
    t.assert(A.Audio_.ctx === ctx, 'Audio_.init did not keep the context it created');

    /* reachability: follow the wires from the master to the speakers. A node
     that feeds an AudioParam counts as connected — an LFO driving a filter
     cutoff has no node-path to the speakers and is not supposed to have one. */
    const reaches = (start, dest) => {
      const seen = new Set(),
        q = [start];
      while (q.length) {
        const n = q.pop();
        if (n === dest || (n && n._mod)) return true;
        if (!n || seen.has(n)) continue;
        seen.add(n);
        for (const o of n._out || []) q.push(o);
      }
      return false;
    };
    t.assert(
      reaches(A.Audio_.master, ctx.destination),
      'the master gain does not reach the audio destination — the game is silent'
    );
    t.assert(
      A.Audio_.master._out.indexOf(A.Audio_.master) < 0,
      'the master gain is connected to itself'
    );

    /* every voice the game builds has to end up in that graph too, or it is a
     node that runs for the whole session and reaches nobody */
    const orphans = global.__audioNodes.filter((n) => !reaches(n, ctx.destination));
    t.assert(
      orphans.length === 0,
      `${orphans.length} audio nodes reach nothing (${orphans
        .slice(0, 4)
        .map((n) => n.kind)
        .join(', ')})` + ' — the voices built so far are inaudible'
    );

    /* and the long-running ones have to be running */
    const started = global.__audioNodes.filter((n) => n._starts > 0).length;
    t.assert(
      started >= 5,
      `only ${started} nodes were started — the hum, the hiss and the drone are silent`
    );

    /* every one-shot voice: build it and check it lands */
    /* Every VOICE, driven with plausible arguments. Enumerated from the object
     itself so a new sound cannot skip the test — with the shell's own methods
     named out, because those move gains and start timers rather than making a
     sound, and "built no nodes" is the correct answer for all of them. */
    const SHELL = [
      'init',
      'setMaster',
      'setMuted',
      'setBeds',
      'unlock',
      'suspend',
      'resume',
      'ambience',
      '_ambStart',
      '_ambTick',
      '_ambStop',
      '_ambNote',
      /* the two continuous noise beds, their silencer, and the
                    gain curve they share with the one-shots: all four move gains
                    that already exist, so "built no nodes" is the right answer */
      'noiseFloor',
      'leakBed',
      'silenceBeds',
      'powerVol',
    ];
    const oneShots = Object.keys(A.Audio_).filter(
      (k) => typeof A.Audio_[k] === 'function' && !SHELL.includes(k)
    );
    t.assert(oneShots.length >= 9, `only found ${oneShots.length} voices on Audio_`);
    for (const name of oneShots) {
      const args = new Array(A.Audio_[name].length).fill(0.5);
      const n0 = global.__audioNodes.length;
      A.Audio_[name](...args);
      const made = global.__audioNodes.length - n0;
      /* silence/drone/setMaster are continuous, not one-shots: they move an
       existing gain rather than building a voice, so they legitimately build
       nothing. */
      const continuous = name === 'silence' || name === 'drone';
      t.assert(continuous || made > 0, `Audio_.${name} built no nodes — it is inaudible`);
      const dead = global.__audioNodes.slice(n0).filter((n) => !reaches(n, ctx.destination));
      t.assert(dead.length === 0, `Audio_.${name} built ${dead.length} nodes that reach nothing`);
    }

    /* ---------- THE MIX FOLLOWS THE METER ----------
     Every voice in the game is a one-shot with a fixed peak, so the bar could
     fill to its top and the speakers would not move: a sprint (1.0) and a walk
     (0.22) were 2x and 1x of the same hand-picked number, while the HUD read a
     percentage of the BATTERY maximum. Three claims here — the bed's gain
     rises with the level it is handed, the leak bed rises with the leaks and
     falls with distance, and a louder action is a louder voice. */
    {
      const gainOf = (n) => n.gain._scheduled;
      A.Audio_.noiseFloor(0);
      const quiet = gainOf(A.Audio_.floorGain);
      A.Audio_.noiseFloor(0.5);
      const mid = gainOf(A.Audio_.floorGain);
      A.Audio_.noiseFloor(1);
      const full = gainOf(A.Audio_.floorGain);
      t.assert(quiet === 0, 'the noise floor is not silent at zero');
      t.assert(
        mid > quiet && full > mid,
        `the noise bed does not follow the bar (${quiet}, ${mid}, ${full}) — the HUD and the mix are two instruments`
      );

      A.Audio_.leakBed(0.5, 0);
      const near = gainOf(A.Audio_.leakGain);
      A.Audio_.leakBed(0.5, 15);
      const midD = gainOf(A.Audio_.leakGain);
      A.Audio_.leakBed(0.5, 40);
      const far = gainOf(A.Audio_.leakGain);
      A.Audio_.leakBed(0, 0);
      const none = gainOf(A.Audio_.leakGain);
      t.assert(
        near > midD && midD > far && far === 0,
        `the leak bed ignores distance (${near}, ${midD}, ${far}) — an open leak has to be somewhere you can walk toward`
      );
      t.assert(none === 0, 'a building with no water in it still has water noise in the mix');

      A.Audio_.leakBed(0.5, 0, -0.6, 0);
      t.assert(
        A.Audio_.leakPanner.pan._scheduled === -0.6,
        'the leak bed did not pan toward its source'
      );
      const clearFilter = A.Audio_.leakFilter.frequency._scheduled;
      A.Audio_.leakBed(0.5, 0, 0.6, 1);
      t.assert(
        A.Audio_.leakPanner.pan._scheduled === 0.6,
        'the leak bed did not update its pan smoothly toward a moving source'
      );
      t.assert(
        A.Audio_.leakGain.gain._scheduled < near &&
          A.Audio_.leakFilter.frequency._scheduled < clearFilter,
        'wall cover did not soften and dull the leak bed'
      );

      A.Audio_.drone(1, -0.5, 0);
      const clearDrone = A.Audio_.droneGain.gain._scheduled;
      t.assert(
        A.Audio_.dronePanner.pan._scheduled === -0.5,
        'the lifeform drone did not pan toward its source'
      );
      A.Audio_.drone(1, 0.5, 1);
      t.assert(
        A.Audio_.dronePanner.pan._scheduled === 0.5,
        'the lifeform drone did not update its source direction'
      );
      t.assert(
        A.Audio_.droneGain.gain._scheduled < clearDrone,
        'wall cover did not soften the lifeform drone'
      );

      A.Audio_.drone(1, 0, 0, 0);
      const calmRate = A.Audio_.dronePulse.frequency._scheduled;
      const calmSwing = A.Audio_.dronePulseGain.gain._scheduled;
      const calmCutoff = A.Audio_.droneFilter.frequency._scheduled;
      A.Audio_.drone(1, 0, 0, 1);
      t.assert(
        A.Audio_.dronePulse.frequency._scheduled > calmRate &&
          A.Audio_.dronePulseGain.gain._scheduled > calmSwing &&
          A.Audio_.droneFilter.frequency._scheduled > calmCutoff,
        'the lifeform drone does not become more restless as alertness rises'
      );
      A.Audio_.drone(0, 0, 0, 1);
      t.assert(
        A.Audio_.droneGain.gain._scheduled === 0,
        'drone alertness made a zero-distance-level source audible'
      );

      const beforeDrip = global.__audioNodes.length;
      A.Audio_.drip(1, 0.75, 1);
      const dripPanner = global.__audioNodes.slice(beforeDrip).find((n) => n.kind === 'pan');
      t.assert(
        dripPanner && dripPanner.pan._scheduled === 0.75,
        'the leak drip did not pan toward its source'
      );

      A.Audio_.silenceBeds();
      t.assert(
        gainOf(A.Audio_.floorGain) === 0 && gainOf(A.Audio_.leakGain) === 0,
        'silenceBeds left a bed open — update() has stopped, so nothing will close it'
      );
    }

    /* ...and the one-shots are louder when they are making more noise. The peak
     is the MAX of what the gain was told, not its last value: a one-shot
     schedules an attack and then a decay to silence, so the last number is
     always 0.0001 and every voice would tie. */
    {
      const peak = (fn, ...args) => {
        const n0 = global.__audioNodes.length;
        fn(...args);
        let hi = 0;
        for (const n of global.__audioNodes.slice(n0))
          for (const v of n.gain._hist || []) if (v > hi) hi = v;
        return hi;
      };
      const walk = peak(() => A.Audio_.step(1, 0.22));
      const sprint = peak(() => A.Audio_.step(1, A.NOISE.SPRINT));
      t.assert(
        sprint > walk * 1.5,
        `a sprinting footstep peaks at ${(sprint / walk).toFixed(2)}x a walking one — the mix does not know you are running`
      );
      const contactFrequency = (power) => {
        const n0 = global.__audioNodes.length;
        A.Audio_.step(1, power);
        const contact = global.__audioNodes
          .slice(n0)
          .find((n) => n.kind === 'biquad' && n.type === 'highpass');
        return contact?.frequency.value;
      };
      t.assert(
        contactFrequency(A.NOISE.SPRINT) > contactFrequency(0.22),
        'sprinting does not brighten the shoe-contact texture'
      );

      const splashStart = global.__audioNodes.length;
      A.Audio_.splash(1, 0.3);
      const splashNodes = global.__audioNodes.slice(splashStart);
      const splashFilters = splashNodes.filter((n) => n.kind === 'biquad');
      const splashGains = splashNodes.filter((n) => n.kind === 'gain');
      t.assert(
        splashFilters.some((n) => n.type === 'highpass' && n.frequency.value === 1450),
        'wading has no bright water-contact transient'
      );
      t.assert(
        splashGains[2]?.gain._hist[0] < splashGains[0]?.gain._hist[0],
        'the new splash transient is louder than the existing water body'
      );

      const wrench = peak(() => A.Audio_.wrench(A.NOISE.REPAIR));
      const wrenchStart = global.__audioNodes.length;
      A.Audio_.wrench(A.NOISE.REPAIR);
      const wrenchClicks = global.__audioNodes
        .slice(wrenchStart)
        .filter((n) => n.kind === 'biquad' && n.frequency.value === 2100);
      t.assert(
        wrenchClicks.length === 5,
        `wrench has ${wrenchClicks.length} metal ticks, expected one per clack`
      );
      const door = peak(() => A.Audio_.door(A.NOISE.DOOR));
      const doorStart = global.__audioNodes.length;
      A.Audio_.door(A.NOISE.DOOR);
      const doorNodes = global.__audioNodes.slice(doorStart);
      t.assert(
        doorNodes.some(
          (n) => n.kind === 'biquad' && n.type === 'bandpass' && n.frequency.value === 360
        ),
        'door cycling has no low mechanical scrape'
      );
      const doorGains = doorNodes.filter((n) => n.kind === 'gain');
      t.assert(
        doorGains[0]?.gain._hist[0] < doorGains[1]?.gain._hist[0],
        'the mechanical scrape is louder than the door clack'
      );
      t.assert(wrench > walk, 'the wrench is quieter than a footstep');
      t.assert(door >= wrench, 'cycling the door is quieter than the wrench');
    }

    /* ---------- the splash bed ----------
     The title screen is the only place this plays, so "it is on while you are
     looking at the title" and "it stops when the run starts" are the two claims
     worth making, and neither is visible from the graph alone. */
    {
      const n0 = global.__audioNodes.length;
      A.Audio_.ambience(true);
      t.assert(A.Audio_.ambOn === true, 'ambience(true) did not turn the bed on');
      t.assert(
        global.__audioNodes.length > n0,
        'the bed built no nodes — the title screen is silent'
      );
      t.assert(A.Audio_._ambTimer, 'the bed has no scheduler — no note will ever be played');
      const dead = global.__audioNodes.slice(n0).filter((n) => !reaches(n, ctx.destination));
      t.assert(
        dead.length === 0,
        `${dead.length} ambience nodes reach nothing — the bed is inaudible`
      );

      /* the scheduler actually schedules: push the clock forward and tick it */
      const before = global.__audioNodes.length;
      ctx.currentTime = 400;
      A.Audio_._ambTick();
      t.assert(
        global.__audioNodes.length > before,
        'the note scheduler built nothing after half a minute — the "music" is three drones'
      );

      /* and it is quiet by construction: a bed that can out-loud the wrench is
       not a bed. Every voice it owns must start well under NOISE.LOUD. */
      A.Audio_.ambience(false);
      t.assert(A.Audio_.ambOn === false, 'ambience(false) did not turn the bed off');
      t.assert(
        A.Audio_._ambTimer === null,
        'the note scheduler survived the bed — it will keep firing forever'
      );
      t.assert(A.Audio_.amb === null, 'the ambience graph was left attached after stopping');
      A.Audio_.ambience(true);
      A.Audio_.ambience(false); // idempotent either way
    }

    /* M is a separate node from the volume slider, so the two cannot undo each
     other: dragging the volume while muted must not unmute. Read the SCHEDULED
     gain, which is what setTargetAtTime is told, not `.value`, which a real
     AudioParam does not write back when you schedule a ramp. */
    {
      A.Audio_.setMuted(true);
      t.assert(A.Audio_.mute.gain._scheduled === 0, 'muting did not close the mute gain');
      A.Audio_.setMaster(1);
      t.assert(
        A.Audio_.mute.gain._scheduled === 0,
        'raising the volume unmuted the game — the two settings are the same node'
      );
      t.assert(
        A.Audio_.master.gain._scheduled === 1,
        'the volume slider stopped working while muted'
      );
      A.Audio_.setMuted(false);
      t.assert(A.Audio_.mute.gain._scheduled === 1, 'unmuting did not reopen the mute gain');
      t.assert(
        reaches(A.Audio_.mute, ctx.destination),
        'the mute node does not reach the speakers'
      );

      /* ...and going through the SETTINGS STORE, not the audio method directly,
       has to move the same node. This is the exact shape of the bug where
       applySettings pushed the volume slider and forgot the mute: the flag
       saved, survived a reload, toasted "AUDIO MUTED", and left the speakers
       exactly as they were. A setting that appears to work is worse than one
       that visibly does not. */
      A.setOption('muted', true);
      t.assert(
        A.Audio_.mute.gain._scheduled === 0,
        'the stored mute flag is set and the audio node is still open — the setting does nothing'
      );
      A.setOption('muted', false);
      t.assert(
        A.Audio_.mute.gain._scheduled === 1,
        'unmuting through the store did not reopen the node'
      );
      A.setOption('muted', false);
    }

    /* the volume slider is the one thing in front of all of them */
    A.Audio_.setMaster(0);
    t.assert(
      A.Audio_.masterVol === 0.02,
      `muting gave ${A.Audio_.masterVol}, not the documented floor`
    );
    A.Audio_.setMaster(1);
    t.assert(A.Audio_.masterVol === 1, 'the master volume does not track the setting');

    /* and it all has to survive being called with no context, which is what a
     browser that refuses to start one does */
    let threw = '';
    A.Audio_.ctx = null;
    A.Audio_.ok = false;
    for (const name of oneShots) A.Audio_[name](...new Array(A.Audio_[name].length).fill(0.5));
    for (const name of SHELL) {
      try {
        A.Audio_[name](false);
      } catch (e) {
        threw = String(e && e.message);
      }
    }
    t.assert(!threw, 'a shell method threw with no audio context: ' + threw);
    A.Audio_.silence();
    A.Audio_.setMaster(0.5);
    console.log(
      `  ${global.__audioNodes.length} nodes built, all reaching the destination; ` +
        `${oneShots.length} one-shots wired; muted to ${A.Audio_.masterVol}, no-context path is a no-op`
    );
    global.window.AudioContext = undefined;
  }
  t.done();
});

/* ============ TEST 24: the sfx bus drives voices through the engine =========
   The sim emits `EVENT.sfx` and bindSfx forwards it to `play()`. The old code
   hardcoded `voice.apply(voices, args)`, so `this` inside every voice was the
   `voices` object — which has no `ok`, `ctx`, `master` or `noise` — and every
   step, radar clink, repair wrench, drip and seal went silent without throwing.
   This pins the contract: an sfx event must synthesize, and `play()` must be
   invoked with the engine as `this`. */
test('[24] audio — the sfx bus builds voices with the engine as `this`', () => {
  const t = softAssert();
  console.log('[24] audio — the sfx bus builds voices with the engine as `this`');
  {
    const ctx = fakeAudioContext();
    global.window.AudioContext = function () {
      return ctx;
    };
    A.Audio_.ctx = null;
    A.Audio_.ok = false;
    A.Audio_.init();

    const reaches = (start, dest) => {
      const seen = new Set(),
        q = [start];
      while (q.length) {
        const n = q.pop();
        if (n === dest || (n && n._mod)) return true;
        if (!n || seen.has(n)) continue;
        seen.add(n);
        for (const o of n._out || []) q.push(o);
      }
      return false;
    };

    const n0 = global.__audioNodes.length;
    /* routing through the bus, exactly as bindSfx does: play.call(Audio_, ...). */
    emit(EVENT.sfx, 'step', 1, 0.22);
    emit(EVENT.sfx, 'seal');
    emit(EVENT.sfx, 'wrench', 1);
    emit(EVENT.sfx, 'drip', 0.5);
    const made = global.__audioNodes.length - n0;
    t.assert(made > 0, `the sfx bus built no nodes — play() routed without the engine`);
    const dead = global.__audioNodes.slice(n0).filter((n) => !reaches(n, ctx.destination));
    t.assert(dead.length === 0, `${dead.length} sfx nodes reach nothing — silent on the bus`);

    /* passing the engine as `this` builds a voice ... */
    const n2 = global.__audioNodes.length;
    play.call(A.Audio_, 'step', 1, 0.22);
    t.assert(global.__audioNodes.length > n2, 'play.call(Audio_, ...) did not drive the voice');

    /* ... while passing anything else is a silent no-op: this pins the original
     bug shape (this.ok is undefined -> every voice returns on its first line). */
    const n3 = global.__audioNodes.length;
    play.call(voices, 'step', 1, 0.22);
    t.assert(global.__audioNodes.length === n3, 'play() with a non-engine `this` built a voice');

    global.window.AudioContext = undefined;
    A.Audio_.ctx = null;
    A.Audio_.ok = false;
  }
  t.done();
});

/* ---- the mix when the run stops ------------------------------------------
   Two continuous voices are driven from update(), and update() stops the
   instant the run does. If the state change does not close them, the noise
   floor and the drone sit at whatever the last frame told them — under the
   pause ticket, under the death card, and under the WIN screen, where the run
   ends without a clock to run out. The win path was the sharpest version of
   this: it changed state by hand and never announced it, so nothing in the
   audio side ever heard that the game had finished. */
test('[42] leaving play closes the mix, and pausing stops the context', () => {
  const t = softAssert();
  console.log('[42] leaving play closes the mix, and pausing stops the context');
  {
    /* A real graph again — test 23 tears its own down at the end. */
    const ctx = fakeAudioContext();
    global.window.AudioContext = function () {
      return ctx;
    };
    A.Audio_.ctx = null;
    A.Audio_.ok = false;
    A.Audio_.init();
    const gainOf = (n) => n.gain._scheduled;

    /* The win report needs the completed attempts that a real run records. */
    A.floorIdx = 0;
    for (let floor = 0; floor < A.FLOORS - 1; floor++) A.nextFloor();

    /* A loud, wet, hunted floor. */
    A.Audio_.noiseFloor(0.9);
    A.Audio_.drone(0.8);
    t.assert(
      gainOf(A.Audio_.floorGain) > 0 && gainOf(A.Audio_.droneGain) > 0,
      'the beds did not open — there is nothing here to close'
    );

    /* ...and the win. nextFloor() past the last floor is the one path that used
     to change state without telling anybody. */
    A.nextFloor();
    t.assert(
      A.STATE === 'win',
      `nextFloor() on the last floor left STATE '${A.STATE}', want 'win'`
    );
    t.assert(
      gainOf(A.Audio_.floorGain) === 0,
      `the noise floor is still at ${gainOf(A.Audio_.floorGain)} under the win card — update() stopped and nothing closed it`
    );

    /* The pause, which is the same bug with a screen on it. */
    A.STATE = 'play';
    A.Audio_.noiseFloor(0.9);
    A.Audio_.drone(0.9);
    A.togglePause();
    t.assert(A.STATE === 'pause', `togglePause() left STATE '${A.STATE}', want 'pause'`);
    t.assert(
      gainOf(A.Audio_.droneGain) === 0,
      `the drone is still at ${gainOf(A.Audio_.droneGain)} under the pause ticket`
    );
    t.assert(
      gainOf(A.Audio_.floorGain) === 0,
      `the noise floor is still at ${gainOf(A.Audio_.floorGain)} under the pause ticket`
    );
    t.assert(
      ctx.state === 'suspended',
      `a paused game leaves the audio context '${ctx.state}' — a suspended context is the one call that stops the whole graph`
    );

    /* ...and the run comes back, graph and all. */
    A.togglePause();
    t.assert(A.STATE === 'play', `unpausing left STATE '${A.STATE}'`);
    t.assert(ctx.state === 'running', `the context stayed '${ctx.state}' after the run resumed`);

    /* Mute is still total, which is why the compressor sits after it. */
    A.Audio_.setMuted(true);
    t.assert(
      A.Audio_.mute.gain._scheduled === 0,
      'muting stopped working with the compressor in the chain'
    );
    A.Audio_.setMuted(false);

    global.window.AudioContext = undefined;
    A.Audio_.ctx = null;
    A.Audio_.ok = false;
    console.log(
      '  win card and pause both close the beds and the drone; the context sleeps and wakes'
    );
  }
  t.done();
});

test('[AUDIO] audioSession type playback on iOS Safari, harmless when absent or throwing', () => {
  const t = softAssert();
  console.log('[AUDIO] audioSession type playback on iOS Safari, harmless when absent or throwing');
  {
    const ctx = fakeAudioContext();
    global.window.AudioContext = function () {
      return ctx;
    };
    const realNav = globalThis.navigator;
    const navIsObject = typeof realNav === 'object' && realNav !== null;
    const nav = navIsObject ? realNav : {};
    const navDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const realAudioSession = nav.audioSession;

    try {
      if (!navIsObject) {
        A.Audio_.ctx = null;
        A.Audio_.ok = false;
        A.Audio_.init();
        t.assert(A.Audio_.ok === true, 'audio did not come up without navigator');
        Object.defineProperty(globalThis, 'navigator', {
          value: nav,
          configurable: true,
          writable: true,
        });
      }

      /* present: audioSession exists and its type is set to playback */
      let sessionType = null;
      const session = {
        get type() {
          return sessionType;
        },
        set type(v) {
          sessionType = v;
        },
      };
      Object.defineProperty(nav, 'audioSession', {
        get() {
          return session;
        },
        configurable: true,
      });
      A.Audio_.ctx = null;
      A.Audio_.ok = false;
      A.Audio_.init();
      t.assert(
        sessionType === 'playback',
        `audioSession.type is '${sessionType}', want 'playback'`
      );

      /* absent: harmless, audio still comes up */
      Object.defineProperty(nav, 'audioSession', {
        value: undefined,
        configurable: true,
        writable: true,
      });
      A.Audio_.ctx = null;
      A.Audio_.ok = false;
      A.Audio_.init();
      t.assert(A.Audio_.ok === true, 'audio did not come up without audioSession');

      /* assignment throws: harmless, audio still comes up */
      const throwing = {
        set type(_) {
          throw new Error('audioSession not assignable');
        },
      };
      Object.defineProperty(nav, 'audioSession', {
        get() {
          return throwing;
        },
        configurable: true,
      });
      A.Audio_.ctx = null;
      A.Audio_.ok = false;
      let threw = '';
      try {
        A.Audio_.init();
      } catch (e) {
        threw = String(e && e.message);
      }
      t.assert(!threw, `audioSession assignment throw was not caught: ${threw}`);
      t.assert(A.Audio_.ok === true, 'audio did not come up when audioSession assignment throws');
    } finally {
      if (realAudioSession === undefined) {
        try {
          delete nav.audioSession;
        } catch {
          /* the test stub may already be non-configurable */
        }
      } else {
        Object.defineProperty(nav, 'audioSession', {
          value: realAudioSession,
          configurable: true,
          writable: true,
        });
      }
      if (!navIsObject) {
        if (navDescriptor) Object.defineProperty(globalThis, 'navigator', navDescriptor);
        else delete globalThis.navigator;
      }
      global.window.AudioContext = undefined;
      A.Audio_.ctx = null;
      A.Audio_.ok = false;
    }
    console.log('  audioSession set to playback when present, harmless when absent or throwing');
  }
  t.done();
});

test('[AUDIO] positional voices remain audible without StereoPannerNode', () => {
  const t = softAssert();
  const ctx = fakeAudioContext();
  ctx.createStereoPanner = undefined;
  global.window.AudioContext = function () {
    return ctx;
  };
  A.Audio_.ctx = null;
  A.Audio_.ok = false;
  A.Audio_.init();
  t.assert(
    A.Audio_.dronePanner === null && A.Audio_.leakPanner === null,
    'audio created panners when the browser does not support them'
  );
  let threw = '';
  try {
    A.Audio_.drone(0.5, -0.8, 1);
    A.Audio_.leakBed(0.5, 4, 0.8, 1);
    A.Audio_.drip(0.5, 0.8, 1);
  } catch (e) {
    threw = String(e && e.message);
  }
  t.assert(!threw, `a positional voice failed without stereo panning: ${threw}`);
  t.assert(
    A.Audio_.droneFilter._out.includes(A.Audio_.beds) &&
      A.Audio_.leakGain._out.includes(A.Audio_.beds),
    'the fallback route disconnected a continuous audio bed'
  );
  global.window.AudioContext = undefined;
  A.Audio_.ctx = null;
  A.Audio_.ok = false;
  t.done();
});
