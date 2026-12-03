import { G } from '../../sim/state.js';
import { ENT } from '../entities.js';

/* How far the fixed-step simulation has got into the step it is partway
   through, from 0 to 1. The loop writes it through the setter and this pass only
   reads it, so it lives here beside its one reader. */
export let simAlpha = 0;
export function setSimAlpha(v) {
  simAlpha = v;
}

const draws = [];

function interpolateX(e, alpha) {
  return e.px === undefined ? e.x : e.px + (e.x - e.px) * alpha;
}

function interpolateY(e, alpha) {
  return e.py === undefined ? e.y : e.py + (e.y - e.py) * alpha;
}

export function actors(rc) {
  const { t, p } = rc;
  /* ---------- 5. The plumber and lifeforms, sorted by y ----------
     Each figure is drawn at its SMOOTHED position: lerp(previous step, current
     step, simAlpha). The simulation moves in steps of 1/60 s and the drawing does
     not, so this is what makes movement continuous. The sort key is the smoothed y
     as well, so a figure passes in front of a wall at the moment it visually does.
     Figures lower on the screen are drawn later, so they appear in front. */
  const al = simAlpha;
  let count = 0;
  for (const lf of G.lifeforms) {
    let d = draws[count];
    if (!d) d = draws[count] = { y: 0, x: 0, kind: 'lf', o: null };
    d.y = interpolateY(lf, al);
    d.x = interpolateX(lf, al);
    d.kind = 'lf';
    d.o = lf;
    count++;
  }
  let plumberDraw = draws[count];
  if (!plumberDraw) plumberDraw = draws[count] = { y: 0, x: 0, kind: 'p', o: null };
  plumberDraw.y = interpolateY(p, al);
  plumberDraw.x = interpolateX(p, al);
  plumberDraw.kind = 'p';
  plumberDraw.o = p;
  count++;

  for (let i = 1; i < count; i++) {
    const d = draws[i];
    let j = i - 1;
    while (j >= 0 && draws[j].y > d.y) {
      draws[j + 1] = draws[j];
      j--;
    }
    draws[j + 1] = d;
  }

  for (let i = 0; i < count; i++) {
    const d = draws[i];
    if (d.kind === 'lf') ENT.lifeform(d.o, t, d.x, d.y);
    else ENT.plumber(d.o, t, d.x, d.y);
  }
}
