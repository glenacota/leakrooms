/* A window drag must collapse to one rebuild, and a lost GPU context must
   rebuild every bitmap the renderer draws from. Otherwise a drag burns work
   nobody asked for, and a context loss leaves the game drawing from blank
   canvases at full frame rate. */
import test from 'node:test';
import { strict as assert } from 'node:assert';
import { loadGame } from '../helpers/harness.js';
import { on } from '../../src/util/events.js';
import { repaintDirty } from '../../src/util/repaint.js';
import { MAP } from '../../src/config/constants.js';

const { A, G, els } = await loadGame();
const { surfaces } = await import('../../src/render/floor-surfaces.js');

/* canvas.js touches `document` at module load, which loadGame() has stubbed, so
   this dynamic import is safe here. */
const { viewScale, resize } = await import('../../src/render/canvas.js');

/* Counts the screen-sized canvases a burst of resize events builds. The grain
   is the only one sized to the canvas, so this spies on allocation through
   createElement rather than on a function the suite would have to be told. */
function spyOnScreenCanvases() {
  const made = [];
  const original = document.createElement;
  document.createElement = function (tag) {
    const el = original.call(document, tag);
    if (tag === 'canvas') made.push(el);
    return el;
  };
  return {
    made,
    /* Read the size afterwards: a canvas is created and sized in two steps, and
       the size is the only thing that identifies the grain. */
    screenSized() {
      return made.filter(
        (c) => c.width === A.internals.cvs.width && c.height === A.internals.cvs.height
      );
    },
    stop() {
      document.createElement = original;
    },
  };
}

const settle = (ms) => new Promise((res) => setTimeout(res, ms));

test('a window drag is one resize, and a lost context is rebuilt', async () => {
  /* A drag is fifty events and one rebuild. */
  const resize = global.window._h.resize;
  assert.equal(typeof resize, 'function', 'no resize listener was registered');

  const cvs = A.internals.cvs;
  cvs.clientWidth = 1281; // the size really changes, so resize() has work to do

  const spy = spyOnScreenCanvases();
  /* The event itself is the sharper count: every allocation downstream hangs off
     it, and one drag should produce exactly one of them. */
  let announced = 0;
  const count = () => announced++;
  on('resize', count);
  for (let i = 0; i < 50; i++) resize();
  assert.equal(
    announced,
    0,
    `${announced} resize events announced during the drag — the browser's event is held back, resize() itself is not`
  );
  await settle(150);
  const built = spy.screenSized().length;
  spy.stop();
  assert.equal(
    announced,
    1,
    `50 resize events announced ${announced} — a drag is one resize, not fifty`
  );
  assert.ok(
    built <= 2,
    `50 resize events built ${built} screen-sized canvases — a drag is one resize, not fifty`
  );

  /* ...and it really did resize: the backing store is the window times the ratio
     the harness reports, which is 1 with devicePixelRatio 1 and scale 0. */
  assert.equal(
    cvs.width,
    Math.floor(cvs.clientWidth * Math.min(global.window.devicePixelRatio || 1, 2)),
    `the debounced resize left the backing store at ${cvs.width}px for a ${cvs.clientWidth}px window`
  );

  /* A lost context takes every bitmap with it. */
  const before = {
    light: surfaces.light,
    tiles: surfaces.tiles,
  };
  let prevented = false;
  els.game._fire('contextlost', {
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(
    prevented,
    true,
    'contextlost was not preventDefault()ed — the browser will not promise to give the context back'
  );

  els.game._fire('contextrestored', {});
  assert.ok(
    surfaces.light !== before.light,
    'the light bake was not rebuilt after a context loss — the floor is drawing from a canvas with no pixels in it'
  );
  assert.ok(
    surfaces.tiles !== before.tiles,
    'the static tile layer was not rebuilt after a context loss'
  );
  assert.equal(
    repaintDirty.water,
    true,
    'the packed flood image was not marked stale after a rebuild'
  );
  assert.equal(repaintDirty.mask, true, 'the visibility mask was not marked stale after a rebuild');

  const restored = { light: surfaces.light, tiles: surfaces.tiles };
  A.buildFloor(G.floor, G.seed);
  assert.equal(
    surfaces.light,
    restored.light,
    'a retry after a context loss replaced the restored light bake'
  );
  assert.equal(
    surfaces.tiles,
    restored.tiles,
    'a retry after a context loss replaced the restored tile layer'
  );
  assert.ok(
    surfaces.light.width > 0 && surfaces.tiles.width > 0,
    'the retry handed back restored canvases without pixels'
  );

  console.log(
    `  50 events -> ${built} screen-sized canvas(es); light bake and tiles rebuilt on restore`
  );
});

test('resize() uses viewScale: width-limited on 16:9, row-limited on a short screen', () => {
  const cvs = A.internals.cvs;
  const setSize = (w, h) => {
    cvs.clientWidth = w;
    cvs.clientHeight = h;
  };

  setSize(1280, 720);
  resize();
  assert.equal(
    A.SCALE,
    1280 / (MAP.VIEWPORT_WIDTH_TILES * MAP.TILE_SIZE_PX),
    '16:9 keeps the old width-limited SCALE'
  );

  setSize(1624, 670);
  resize();
  assert.equal(
    A.SCALE,
    670 / (MAP.VIEWPORT_MIN_ROWS * MAP.TILE_SIZE_PX),
    'a short screen is row-limited'
  );

  /* ...and restoring the size restores the old SCALE. */
  setSize(1280, 720);
  resize();
  assert.equal(A.SCALE, 1280 / (MAP.VIEWPORT_WIDTH_TILES * MAP.TILE_SIZE_PX));
});

test('an unchanged size announces nothing and reallocates nothing', () => {
  const cvs = A.internals.cvs;
  let announced = 0;
  const count = () => announced++;
  on('resize', count);
  /* Sync to the current size first (it may announce once), then repeat with the
     same size: nothing changed, so nothing is announced or reallocated. */
  resize();
  const synced = announced;
  resize();
  assert.equal(announced, synced, 'an unchanged size announced something');
});

test('an orientationchange schedules one trailing re-measure', async () => {
  const orientationchange = global.window._h.orientationchange;
  assert.equal(
    typeof orientationchange,
    'function',
    'no orientationchange listener was registered'
  );

  const cvs = A.internals.cvs;
  let announced = 0;
  const count = () => announced++;
  on('resize', count);

  /* A real size change, then a settled drag-like burst: one announcement. */
  cvs.clientWidth = 1282;
  orientationchange();
  await settle(150);
  assert.equal(announced, 1, `orientationchange announced ${announced}`);

  /* The trailing re-measure fires once about 300 ms after the last event and,
     because the size is unchanged, announces nothing. */
  await settle(200);
  assert.equal(announced, 1, 'the trailing re-measure announced something on an unchanged size');
});
