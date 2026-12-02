/* ============================================================
   THE PAUSE SCREEN
   Pausing opens the binder in pause mode: a RUN page with the live numbers of
   the shift, then the same FIELD MANUAL and SETTINGS pages as before the
   shift. A pause lands on RUN.

   Settings take effect immediately. There is no apply button, because the
   values are cheap and reversible and a delayed apply makes people wonder
   whether the change was saved.

   STATE stays 'pause' the whole time. Only the binder tab changes, so the
   clock stays frozen and there is no second state machine to keep in step.
   ============================================================ */

import { FLOORS } from '../config/tuning.js';
import { currentTerms } from '../settings/store.js';
import { G } from '../sim/state.js';
import { clockText, disarmReset, isTraining, STATE, transition, runHistory } from '../game/run.js';
import { livesHTML } from './hud.js';
import { openBinder } from './binder.js';
import { exitTraining, isTrainingFinished } from '../game/training.js';

function setPauseText(id, text) {
  const element = document.getElementById(id);
  if (element) element.textContent = text;
}

function setPauseMarkup(id, markup) {
  const element = document.getElementById(id);
  if (element) element.innerHTML = markup;
}

// ESC or ENTER: pauses a running game, or resumes a paused one.
export function togglePause() {
  if (STATE === 'play') {
    /* transition() handles everything a state change needs: the screen, the
       HUD, held keys, and (through the 'state' event) the audio beds and the
       audio context. */
    transition('pause');
    // A training pause is painted by the screen listener, so the run pages stay out of it.
    if (isTraining()) return;
    openBinder('pause', 'run');
    /* The run's numbers on the RUN page, so pausing does not cost the player
       their bearings. Every id below is in index.html. */
    const sealed = G.totalLeaks - G.openLeaks;

    setPauseText('pause-floor', `${G.floor + 1}/${FLOORS}`);
    setPauseText('pause-clock', clockText(G.clock));
    setPauseText('pause-leaks', `${sealed}/${G.totalLeaks}`);
    setPauseMarkup('pause-lives', livesHTML());
    // The terms are shown as a fact. They cannot be changed from here.
    setPauseText('pause-terms', currentTerms().label);
    /* The timeline: how each floor of this run went, plus the floor in
       progress. runHistory is run-wide and cleared when a new run starts. */
    const timeline = document.getElementById('pause-timeline');
    if (timeline) timeline.innerHTML = renderTimeline();
    return;
  }
  if (STATE !== 'pause') return;
  if (isTraining() && isTrainingFinished()) {
    exitTraining();
    return;
  }
  disarmReset();
  transition('play');
}

/* Builds the timeline rows: every finished floor attempt from runHistory,
   then the floor currently in progress. Each row shows floor, result,
   leaks sealed this floor, and air left. */
function renderTimeline() {
  const rows = [];
  for (const floorAttempt of runHistory) {
    rows.push(
      renderTimelineRow({
        floorNumber: floorAttempt.floor + 1,
        wasSealed: !floorAttempt.died,
        sealedLeaks: floorAttempt.sealed,
        totalLeaks: floorAttempt.total,
        secondsLeft: floorAttempt.clockLeft,
        isCurrentFloor: false,
      })
    );
  }
  /* The floor in progress is not in runHistory yet, so show it from G. */
  if (G) {
    const sealed = G.totalLeaks - G.openLeaks;
    rows.push(
      renderTimelineRow({
        floorNumber: G.floor + 1,
        wasSealed: false,
        sealedLeaks: sealed,
        totalLeaks: G.totalLeaks,
        secondsLeft: G.clock,
        isCurrentFloor: true,
      })
    );
  }
  return rows.join('');
}

function renderTimelineRow({
  floorNumber,
  wasSealed,
  sealedLeaks,
  totalLeaks,
  secondsLeft,
  isCurrentFloor,
}) {
  let statusLabel = 'crew loss';
  let statusClass = 'bad';
  if (isCurrentFloor) {
    statusLabel = 'now';
    statusClass = 'now';
  } else if (wasSealed) {
    statusLabel = 'sealed';
    statusClass = 'ok';
  }

  return `
<tr${isCurrentFloor ? ' class="now"' : ''}>
  <td class="run-timeline-floor">${floorNumber}</td>
  <td class="binder-status binder-status--${statusClass}">${statusLabel}</td>
  <td class="run-timeline-leaks">${sealedLeaks}/${totalLeaks}</td>
  <td class="run-timeline-clock">${clockText(secondsLeft)} left</td>
</tr>`;
}
