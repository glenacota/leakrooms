import test from 'node:test';
import { softAssert } from '../helpers/soft-assert.js';
import { readCss, readHtml, readSrc } from '../helpers/src-text.js';
import { loadGame } from '../helpers/harness.js';

const { A, els } = await loadGame();
const buildFloor = A.buildFloor;

/* ============ TEST 24: the HUD — one glass panel in the corner

   The HUD is the one part of this game that is pure presentation, which makes
   it the one part with nothing stopping a later pass from quietly undoing it.
   Style regressions are exactly the kind that survive: the game still runs, the
   numbers are still correct, and nobody notices until someone squints.
*/
test('[24] the HUD — one glass panel in the corner, and it reserves nothing', () => {
  const t = softAssert();
  console.log('[24] the HUD — one glass panel in the corner, and it reserves nothing');
  {
    const html = readHtml();
    const css = readCss();
    const src = readSrc();
    const hudHtml = html.slice(
      html.indexOf('<div id="hud">'),
      html.indexOf('<!-- ============ SCREENS')
    );

    /* --- one panel in one corner, and no column ----------------------- */
    t.assert(
      !/hud-side/.test(hudHtml) && !/\.hud-side/.test(css),
      'the sidebar column is back — it gave the window 180 pixels and the map a wall'
    );
    const panels = (hudHtml.match(/class="crt /g) || []).length;
    t.assert(panels === 1, `expected 1 instrument panel, found ${panels}`);
    t.assert(/class="crt crt-c"/.test(hudHtml), 'there is no top-center panel');
    t.assert(
      !/crt-tr/.test(hudHtml) && !/\.crt-tr/.test(css),
      'the top-right panel is back — every reading belongs in the one panel'
    );

    /* The panel is pinned to its corner. A panel that is only "somewhere
     at the top" drifts when the markup is edited, and a drifted panel is
     a panel that eventually sits on the player. */
    const tl = css.match(/\.crt-c\s*\{([^}]*)\}/);
    t.assert(
      tl && /\btop\s*:/.test(tl[1]) && /\bleft\s*:/.test(tl[1]),
      'the panel is not anchored to the top center'
    );

    /* --- and the panel takes NO width ----------------------------------
     The overlay spans the frame and the stage starts at the left edge, so
     the map is the whole window. The old --side-w variable is the thing that
     used to take the space, and it is gone from every sheet. */
    const hudRule = css.match(/#hud\s*\{([^}]*)\}/);
    t.assert(hudRule, 'no #hud rule');
    t.assert(
      /inset\s*:\s*0/.test(hudRule[1]),
      '#hud is not spread over the frame — the panel cannot reach the corner'
    );
    t.assert(
      /z-index/.test(hudRule[1]),
      '#hud has no stacking level — anything painted later covers it silently'
    );
    t.assert(
      /pointer-events\s*:\s*none/.test(hudRule[1]),
      '#hud swallows clicks — the game underneath must still be playable'
    );

    const stageRule = css.match(/#stage\s*\{([^}]*)\}/);
    t.assert(stageRule, 'no #stage rule — the canvas has no play area to live in');
    const stageLeft = ((stageRule[1].match(/left\s*:\s*([^;]+)/) || [])[1] || '').trim();
    t.assert(
      /^0$/.test(stageLeft),
      `#stage starts at ${stageLeft} — the panel is supposed to reserve no width at all`
    );
    t.assert(
      /position\s*:\s*absolute/.test(stageRule[1]),
      '#stage is not absolutely positioned — it would sit in flow and the canvas below it would still span the window'
    );
    t.assert(
      !/--side-w/.test(css),
      'a sidebar width variable is still in the stylesheets — the panel does not need one'
    );

    /* --- and the canvas is INSIDE the stage ----------------------------
     A stage that does not contain the canvas, or a canvas left on the window
     root, puts the map back under the frame one level up. */
    t.assert(
      /<div id="stage">[\s\S]*?<canvas id="game">/.test(html),
      'the canvas is not inside #stage'
    );
    t.assert(
      /#game\s*\{[^}]*inset\s*:\s*0/.test(css),
      '#game is not filling #stage — it is sized against the window instead'
    );

    /* --- and the map-relative text is centred on the MAP --------------
     #flashnote is positioned left:0; right:0. Outside #stage they
     centre on the window, which is a whole panel wider than the play area on
     the left — both would sit visibly off the player they are describing. */
    const stageEnd = html.indexOf('<!-- ============ SCREENS');
    const stage = html.slice(html.indexOf('<div id="stage">'), stageEnd);
    t.assert(
      stage.includes('id="flashnote"'),
      '#flashnote is not inside #stage — it centres on the window, not the map'
    );

    /* --- the readouts, and only the readouts ---------------------------
     The panel can only carry so much. So the set of labels is the contract:
     lives and leaks. Anything else has to be argued
     for.

     A label can be more than one word, so the parser takes a run of
     capitals and spaces. A class of capitals alone stops at the first
     space and then fails on the tag, which reads as a missing label
     rather than as a label with a space in it. */
    const labels = (hudHtml.match(/class="crt-lbl[^"]*">([A-Z][A-Z ]*)</g) || []).map((s) =>
      s.replace(/.*>/, '').replace(/<.*/, '')
    );
    t.assert(
      JSON.stringify(labels) === JSON.stringify(['CREW', 'LEAKS']),
      `the HUD shows ${JSON.stringify(labels)}, expected CREW/LEAKS`
    );

    t.assert(!/>FLOOD</.test(hudHtml), 'the HUD still shows a flood reading');
    t.assert(!/>DOOR</.test(hudHtml), 'the HUD still shows a door reading');
    t.assert(/class="crt-air-label">AIR</.test(hudHtml), 'the clock has no AIR label');
    t.assert(
      /id="air-bar"[^>]*aria-hidden="true"/.test(hudHtml),
      'the air segments are not marked decorative for assistive technology'
    );
    t.assert(
      /class="crt-air-caps">\s*<span class="crt-air-label-empty">E<\/span>\s*<div class="crt-air-bar"[^>]*><\/div>\s*<span class="crt-air-label-full">F<\/span>\s*<\/div>/.test(
        hudHtml
      ),
      'the empty and full labels do not flank the air bar in one row'
    );
    t.assert(
      /\.crt-air-caps\s*\{[^}]*display\s*:\s*flex[^}]*align-items\s*:\s*center/.test(css),
      'the air bar and its labels are not aligned in a row'
    );
    t.assert(
      /\.crt-air-bar\s*\{[^}]*repeat\(20,/.test(css),
      'the air bar does not have all columns'
    );
    t.assert(!/\.bar\.flood/.test(css), 'the flood bar is still in the stylesheet');
    t.assert(!/#val-leak/.test(css), 'the door readout is still in the stylesheet');

    /* The clock is the one number that can end a level on its own, so it has to
     come from the run's own formatter. Whether it carries a T- prefix is a
     look and not a contract, and the test does not pin one. */
    t.assert(
      /clockText\(G\.clock\)/.test(src),
      "the clock is not written from the run's own clockText"
    );

    /* The air segments represent the clock. Noise and radar remain diegetic
     rings above the plumber (see render/passes/diegetic.js). */
    const barRows = hudHtml
      .split('<div class="crt-row"')
      .slice(1)
      .filter((s) => s.includes('class="bar'));
    t.assert(barRows.length === 0, `the corner panel still carries ${barRows.length} bar(s)`);
    t.assert(
      (hudHtml.match(/class="bar/g) || []).length === 0,
      'the corner panel has an unrelated continuous bar'
    );

    /* --- the leak marks ----------------------------------------------
     One mark per leak, in the order the floor put them, so a mark never
     moves once it is on screen. It is a mark and not a bar: a bar under a
     count invites reading the gradient as the number. */
    t.assert(
      /class="crt-leaks"[^>]*id="val-leaks"/.test(hudHtml),
      'the leak row is not a .crt-leaks container'
    );
    t.assert(
      !/class="[^"]*\bbar\b[^"]*"[^>]*id="val-leaks"/.test(hudHtml),
      'the leak row is a bar — a bar under a count invites reading the gradient as the number'
    );

    /* Lives and leaks are stacked in the stats cell, split by a hairline. */
    t.assert(
      /class="crt-cell stats"[^>]*>[\s\S]*id="val-lives"[\s\S]*id="val-leaks"/.test(hudHtml),
      'lives and leaks are not both inside the stats cell'
    );

    /* The open mark is water and the loud thing on the row; the sealed one is
     hollow, so a filled mark can never be mistaken for an open one. */
    const openPip = css.match(/\.crt-leaks span\.open\s*\{([^}]*)\}/);
    t.assert(
      openPip && /#8fc4cc|#3c5a60/i.test(openPip[1]),
      "the open leak mark is not water blue — blue is the water's colour, full stop"
    );
    const donePip = css.match(/\.crt-leaks span\.done\s*\{([^}]*)\}/);
    t.assert(
      donePip && /background\s*:\s*transparent/.test(donePip[1]),
      'the sealed leak mark is not hollow — a filled mark reads as still open'
    );
    t.assert(
      donePip && /border\s*:/.test(donePip[1]),
      'the sealed leak mark has no outline — a hole with no edge is nothing'
    );

    /* The row DRAINS: the open leaks pack to the left and the sealed ones sit
     hollow on the right, so the lit run is the number still open. */
    buildFloor(3, 1234); // a four-leak floor
    const airCells = els['air-bar'].childNodes;
    t.assert(airCells.length === 20, `the air bar has ${airCells.length} segments, expected 20`);
    for (const duration of [150, 180, 240]) {
      for (const remaining of [duration, duration / 2, 0.01]) {
        A.G.time = duration - remaining;
        A.G.clock = remaining;
        A.updateHUD();
        const expected = Math.ceil((remaining / duration) * 20);
        t.assert(
          airCells.filter((cell) => cell.classList.contains('on')).length === expected,
          `air bar does not show ${expected} segments at ${remaining}/${duration} seconds`
        );
      }
    }
    A.G.time = 150;
    A.G.clock = 30;
    A.updateHUD();
    t.assert(
      airCells.filter((cell) => cell.classList.contains('on')).length === 4,
      'the air bar does not scale to remaining time'
    );
    t.assert(
      airCells[0].classList.contains('on') &&
        airCells[1].classList.contains('on') &&
        airCells.slice(4).every((cell) => !cell.classList.contains('on')),
      'the lit air segments do not extend from the empty end'
    );
    t.assert(
      airCells[3].classList.contains('edge'),
      'the last lit segment does not warn in the final 30 seconds'
    );
    A.G.clock = 0;
    A.updateHUD();
    t.assert(
      airCells.every((cell) => !cell.classList.contains('on') && !cell.classList.contains('edge')),
      'the air bar is not empty when the clock reaches zero'
    );
    buildFloor(3, 1234); // restore the four-leak floor for the marks below
    A.sealLeak(A.G.leaks[0]);
    A.updateHUD();
    const marks = els['val-leaks'].innerHTML.match(/class="(open|done)"/g) || [];
    t.assert(
      marks.length === A.G.totalLeaks,
      `the leak row has ${marks.length} marks for ${A.G.totalLeaks} leaks`
    );
    t.assert(
      marks[0] === 'class="open"',
      'the first mark is not an open leak — the row has to drain from the left'
    );
    t.assert(
      marks[marks.length - 1] === 'class="done"',
      'the last mark is not a sealed leak — the row has to drain from the left'
    );
    t.assert(
      marks.filter((m) => m === 'class="open"').length === A.G.openLeaks,
      'the row does not show one open mark for every open leak'
    );

    /* --- type floors ---------------------------------------------------
     The parser has to be a little more forgiving than `font-size:NNpx`.
     rem/em are resolved against a 16px root, which is the browser default and
     nothing in this sheet overrides html's font-size. */
    const px = (sel) => {
      const m = css.match(
        new RegExp('(^|\\})\\s*' + sel.replace(/[.#]/g, '\\$&') + '\\s*\\{([^}]*)\\}', 'm')
      );
      if (!m) return NaN;
      const s = m[2].match(/font-size\s*:\s*([\d.]+)\s*(px|rem|em)/);
      if (!s) return NaN;
      return s[2] === 'px' ? Number(s[1]) : Number(s[1]) * 16;
    };
    t.assert(px('.crt-lbl') >= 10, `labels are ${px('.crt-lbl')}px — the floor is 10`);
    t.assert(px('.crt-val') >= 12, `values are ${px('.crt-val')}px — the floor is 12`);
    t.assert(
      px('#val-clock') >= 26,
      `the clock is ${px('#val-clock')}px — it can end a level by itself, it should be the biggest thing`
    );
    t.assert(
      px('#val-clock') > px('.crt-val'),
      'the clock is not larger than an ordinary value — the hierarchy is inverted'
    );

    /* --- label contrast: not the floor of the palette ------------------ */
    t.assert(
      !/color\s*:\s*var\(--yellow-deep\)/.test(css.match(/\.crt-lbl\s*\{([^}]*)\}/)[1]),
      'labels are back to --yellow-deep, the darkest yellow in the palette'
    );

    /* --- the panel is GLASS, and the type carries itself */
    const crtRule = css.match(/\.crt\s*\{([^}]*)\}/);
    t.assert(crtRule, 'no .crt rule — the panel has no type treatment');

    /* The glass is nearly clear. */
    const bg = (crtRule[1].match(/background\s*:\s*([^;]+)/) || [])[1] || '';
    const alphaOf = (v) => {
      const m = v.match(/rgba\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1].split(',').map((s) => s.trim());
      if (p.length < 4) return 1;
      return p[3].startsWith('.') ? parseFloat('0' + p[3]) : parseFloat(p[3]);
    };
    const alpha = alphaOf(bg);
    t.assert(
      alpha !== null,
      'the panel background is not an rgba with an alpha — a solid panel hides the map'
    );
    t.assert(alpha < 0.7, `the panel is ${alpha} opaque — that is a plate, not glass`);

    /* The scanlines are the tube tell, and they sit BEHIND the type: a stripe
     across a number is a number you cannot read. */
    const before = css.match(/\.crt::before\s*\{([^}]*)\}/);
    t.assert(
      before && /repeating-linear-gradient/.test(before[1]),
      'the panel has no scanlines — it is a box, not a tube'
    );
    const above = css.match(/\.crt\s*>\s*\*\s*\{([^}]*)\}/);
    t.assert(
      above && /z-index\s*:\s*1/.test(above[1]),
      'the content is not lifted above the scanlines — the type would be striped'
    );

    /* --- the clock changes colour, never size -------------------------- */
    const clockRule = css.match(/#val-clock\s*\{([^}]*)\}/);
    t.assert(
      clockRule && !/animation/.test(clockRule[1]),
      'the clock itself animates — a resizing number reflows its own box once a second'
    );
    t.assert(
      /#clock\.low #val-clock\s*\{[^}]*color/.test(css),
      'the clock does not change colour when it is low'
    );

    /* The low and critical flags are set on the WRAPPER — src/ui/hud.js puts
     them on #clock, not on the number inside it — so both selectors have to
     descend from the wrapper. */
    t.assert(
      /#clock\.critical #val-clock\s*\{[^}]*animation/.test(css),
      'the clock does not blink in its last ten seconds — the critical rule does not match the wrapper it is set on'
    );
    t.assert(
      /#clock\.low \.crt-air-segment\.on\s*\{[^}]*background/.test(css) &&
        /#clock\.critical \.crt-air-segment\.on\s*\{[^}]*background/.test(css),
      'the air segments do not share the clock warning colors'
    );
    t.assert(
      /\.crt-air-segment\.edge\s*\{[^}]*animation/.test(css) &&
        /prefers-reduced-motion\s*:\s*reduce[\s\S]*?\.crt-air-segment\.edge\s*\{\s*animation\s*:\s*none/.test(
          css
        ),
      'the last segment does not blink or respect reduced motion'
    );

    /* --- narrow windows: the panel still has to fit -------------------- */
    t.assert(
      /max-width\s*:\s*900px/.test(css) && /max-width\s*:\s*680px/.test(css),
      'the panel does not respond to narrow windows — it would grow off the screen'
    );

    console.log(
      `  ${panels} glass panel, labels ${JSON.stringify(labels)}, ` +
        `no corner bars; ` +
        `labels ${px('.crt-lbl')}px, values ${px('.crt-val')}px, clock ${px('#val-clock')}px, over a full-window canvas`
    );
  }
  t.done();
});
