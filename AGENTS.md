# AGENTS.md

## What this is

LEAKROOMS is a 2D top-down stealth and puzzle game. A plumber repairs burst pipes across five Backrooms floors while avoiding lifeforms that hunt by sound at range — and by sight up close. It is vanilla JavaScript (ES modules), Canvas 2D and Web Audio. It has no runtime dependencies, build step or external assets. ESLint and Prettier are development-only tools.

## Read order

1. This file.
2. The core terms below. For any other term, read `docs/GLOSSARY.md`. For why the stack is the way it is, read the matching file in `docs/adr/` before changing it.
3. The files you are about to change. Use grep for symbols and read line ranges. Do not read whole large files unless you are editing them.

## Commands

- `npm run test:quick`: unit tests only. Use this while iterating.
- `npm test`: the full suite. Run it before every commit. It excludes the run tests.
- `npm run test:runs`: the run tests in `tests/runs/`. Slow, and they only report: they never fail the build. Run when the change touches search, stealth, water, the radar or lifeforms.
- `npm run lint`: lint changed `.js` and `.mjs` files.
- `npm run format:check`: check formatting of changed `.js` and `.mjs` files.
- `npm run serve`: local static server. The game uses ES modules and will not run from `file://`.

Never run the golden-trace update (`UPDATE_GOLDEN=1`) unless the user explicitly asks.

## Definition of done

- `npm test` passes. New logic has new tests.
- `npm run lint` and `npm run format:check` pass for changed JavaScript files.
- Layer rules hold (`tests/unit/layers.test.js`, `tests/unit/module-load.test.js`).
- No unused imports (`tests/unit/unused-imports.test.js`).
- No new runtime dependency, asset or build step. Lint and format tools are development-only.
- Frozen contracts are untouched (see below), unless the user asked for the change.
- No git commit or git push, but suggest a one-liner commit message.
- If the change is visible on screen, say so in the summary, so the user can play it or run `/qa`.

## Architecture

- `src/main.js`: entry point. Calls `boot()` and nothing else.
- `src/boot.js`: the composition root. The only file that wires layers together. Nothing imports it.
- `src/sim/`: pure simulation. Floor generation, water, noise, lifeforms, vision, clock, door. No DOM, no rendering.
- `src/game/`: run state (crew count in `lives`, floor index, terms), the fixed-step loop, and `floor.js` (builds a floor).
- `src/render/`: canvas drawing. `passes/` holds one file per visual layer. `pack.js` turns simulation arrays into images.
- `src/cast/`: drawing code for the plumber and the lifeform.
- `src/ui/`: DOM screens, HUD, input, touch controls, settings UI.
- `src/audio/`: Web Audio engine, one-shot voices and ambience.
- `src/config/`: constants, levels, difficulty presets, tuning, palette, notes.
- `src/settings/`: persisted settings schema and store.
- `src/util/`: seeded RNG, hash, grid and line helpers, event bus, dirty flags, stick maths.
- `tests/unit/`, `tests/integration/` (layout runs and the render golden trace), `tests/runs/` (run tests, `npm run test:runs`), `tests/helpers/` (DOM, canvas and audio stubs; the bots `bot.js`, `layout-run.js` and `player-bot.js`; the soft-assert collector).

## Layer rules

- `sim/`, `util/` and `config/` never import from `render/`, `ui/`, `game/` or `audio/`.
- `game/run.js` and `game/loop.js` never import from `render/` or `ui/`, and never touch `document`.
- Cross-layer signals go through `util/events.js`, not direct calls.
- Every new module must be imported from the `boot.js` tree in the same change.
- Floor state lives behind the `G` facade. A new floor field must be added to `sim/state-domains.js`, to the `OWNER` map and to `KEY_ORDER` in `sim/state.js`. `state.test.js` pins the key list.

## Frozen contracts

Do not change these without asking first.

- The noise table in `config/constants.js` (`NOISE`, `LOUD`, `NOISE_FS`, and the hearing and wall constants). Walking and wading stay below `LOUD`. Sprinting and the wrench stay above it. Walls are cover.
- Difficulty presets (`config/presets.js`) change pacing only: crew count (`lives`), air supply (`clock`), repair time and lifeform speed. They never change noise or the number of floors.
- The simulation step is a fixed 1/60 s. Variable time steps are for tests only.
- Simulation randomness comes from seeded streams. A floor is built from `mulberry32(seed + floorNum * 7919)`. Lifeforms use their own streams. Visual-only code may use `Math.random`; simulation code may not.
- `tests/fixtures/render-trace.json` is a golden file. Do not regenerate it.

## Conventions

- Files are kebab-case. Frozen constants are `SCREAMING_SNAKE_CASE`. Mutable module state is module-scoped `let`.
- Prefer named exports. Use JSDoc for public exports.
- Name functions by phase. The verb says when the function runs:
  - `build*` creates resources or state (`buildPatterns`, `buildFloor`).
  - `bind*` connects listeners to events, once at boot (`bindRun`, `bindInput`).
  - `init*` sets up a feature once (`initTouch`, `initPerf`).
  - `sync*` pushes current state to the screen (`syncSettingsUI`, `syncSurfaces`).
  - `tick*` advances state each simulation step or frame (`tickClock`, `tickDoor`).
  - `paint*` draws once (`paintSplashPlan`).
  - `apply*` sets values from settings or config (`applySettings`, `applyDifficulty`).
    Do not use `install*`, `setup*` or `make*` for these phases. Use a `make*` name only for a function that returns a new object and keeps no module state.
- Comments are plain English. Explain why, not what. Keep them short. Give every tuning number a reason. Avoid filler such as "seamlessly", "robust" or "leverage".
- Before renaming an export, grep for every import and every test that uses it.
- Define canonical constants for event names and other fixed identifiers to prevent typos and ensure consistent usage across the codebase.

## Core terms

Full definitions and the words to avoid are in `docs/GLOSSARY.md`.

- **Plumber**: one crew member controlled by the player. Say "plumber" in code and docs. Player-facing copy says "you" for direct guidance and "crew member", "crew" or "worker" for the operation and personnel.
- **Crew**: the available workers in a shift. Code stores the remaining count in `lives` and the starting count in `runLives`. Do not say "lives" in player-facing copy.
- **Lifeform**: the hostile creature. States: DORMANT, RISING, WALK, SEARCH, HUNT. Do not call them "agents", because in this repo "agent" means an AI agent. Do not call them "monsters". It hunts by sound at range and by sight up close.
- **Leak**: a burst pipe in a wall (`leaks`, `L` in code). Player copy says "leak".
- **Standing spot**: the floor tile beside a leak where the plumber repairs (`sx`, `sy`).
- **Repair and seal**: holding still at a standing spot fills `repair`. A full bar seals the leak (`fixed`). Do not say "fix" for this.
- **Water and waterline**: wetness spreading from open leaks along walkable floor (`wetArr`, `wetFront`). The water is the main clue to where the leaks are.
- **Stamina**: the plumber's sprint reserve (`plumber.stamina`). Sprinting drains it; it recovers when sprint is not requested. See `docs/GLOSSARY.md` for sprint and recovery behavior.
- **Noise**: sound events with a power. `selfNoise` is the plumber's own noise. `leakTotal` is the leaks' noise. `LOUD` is the threshold that wakes sleepers and starts hunts.
- **Lure**: an open leak's noise pulls SEARCHing lifeforms toward it.
- **Floor**: one generated level map. `floorIdx` runs 0 to 4 and is shown as 1 to 5.
- **Run**: from start until the win screen or the last crew member is lost. Has a seed (`RUN_SEED`). Player-facing copy calls a run a shift.
- **Door**: the exit (`exitTiles`). It opens after `DOOR_HOLD_SEC` seconds of standing at it, and only once every leak is sealed.
- **Door compass**: a green `DOOR` chevron pinned to the screen edge, pointing toward the exit. It appears only after every leak is sealed, while the plumber is standing still and away from the door. Moving or reaching the door hides it.
- **Air supply**: the per-floor reserve shown as AIR. Code names it `clock` (`FLOOR_CLOCK`). Do not call it "clock" in new player-facing copy.
- **Terms**: the difficulty chosen at the door before a run (RELAXED, NORMAL, HARD). Per run.
- **Leaderboard**: browser-local shift scores, separated by Terms; only completed shifts and final losses are recorded. See `docs/GLOSSARY.md`.
- **Settings**: persisted preferences such as volume, water tint and touch options. Not per run. Do not confuse with terms.
- **Tutorial card**: illustrated guidance shown without pausing play. Completed tutorials persist across runs; disabling Tutorial dialogs uses guidance flashnotes instead. See `docs/GLOSSARY.md`.
- **"Mode" is overloaded**: input mode (keyboard or touch), HUD visibility mode and so on. Always say which one you mean.

## Testing

Pick the smallest suite that covers your change. Three kinds of test exist: unit tests (`tests/unit/`, one module, `npm run test:quick`), integration tests (`tests/integration/`, the whole game, part of `npm test`, these gate the build), and run tests (`tests/runs/`, a bot that sees and hears only what a player can, `npm run test:runs`, these only report).

- Pure logic in `sim/`, `util/` or `config/`: `npm run test:quick`.
- UI wiring: `tests/unit/ui-wiring.test.js` and `ui-flow.test.js`.
- Tutorial lifecycle, timing and fallback guidance: `tests/unit/hints.test.js`, `tutorials-flow.test.js` and `tutorial-timing.test.js`.
- Drawing: `tests/integration/render.test.js`. The golden trace fails on any change to what is drawn. Report it. Do not regenerate it.
- Level generation, clock or tuning: the layout runs `tests/integration/layout-*.test.js` (one file per preset and seed). An omniscient bot with no lifeforms proves each floor fits the real clock. It does not prove a player can find the way. Run the file for the preset and seed you touched. `npm test` runs all nine.
- Search, stealth, water, radar or lifeform changes: `npm run test:runs`. The player bot finds leaks by water and sight, finds the door by sight, uses the radar only when stuck, and reacts to lifeforms it sees or hears. Every run is marked `todo`, so it reports as TODO and never fails the build. The bar is that every EASY (RELAXED) run clears. NORMAL and HARD are informational.
- New API accessors for tests go in `tests/helpers/api.js`. `loadGame()` in `harness.js` returns `A`, `G` and `els`.
- The harness keeps one window listener per event type. Do not add window listeners in tests.

## Cost and context budget

- Keep this file under about 150 lines. Put detail in `docs/` and link to it. Read the linked file only when the task needs it.
- Do not edit `AGENTS.md`, `CLAUDE.md` or `docs/GLOSSARY.md` in the middle of a task. The cached prefix depends on them staying the same. Edit them between tasks.
- Search before you read. Use grep for symbols and read only the relevant line ranges. Do not paste whole files into the conversation.
- Test output: run `npm run test:quick` while iterating. Read only failures. If a run is noisy, pipe it through `tail`.
- Model choice: use a cheaper model for renames, comments, test wording and docs. Use the strongest model, with a plan first, for `sim/`, stealth numbers and tuning.
- Subagents are for wide searches that would fill the main context. Each one costs its own context, so do not use them for a single lookup.
- Start a fresh session for each unrelated task. Use `/compact` only at a natural boundary within a task.
- Plan before editing when a change touches more than three files or any frozen contract.
- Stop rule: if the same test fails after two attempted fixes, stop. Report the failing assertion, your hypothesis and what you tried. Do not keep retrying.

## Never

- Import `render/`, `ui/`, `game/` or `audio/` from `sim/`, `util/` or `config/`.
- Change `NOISE`, `LOUD` or any other frozen contract without asking.
- Regenerate the golden trace, or run `UPDATE_GOLDEN=1`.
- Add a runtime dependency, asset or build step. Lint and format tools are development-only.
- Call `Math.random` in simulation or level generation.
- Carry per-floor state across a floor rebuild.
- Assume `AudioContext` exists. Guard it and unlock it on a user gesture.
- Retry a failing fix more than twice without reporting back.
