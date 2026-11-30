import { transition } from '../game/run.js';
import { isTrainingFinished } from '../game/training.js';

const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };

/** Fills the screen for the current training state: paused, or completed. @returns {void} */
export function paintTrainingPause(){
  const done = isTrainingFinished();
  set('tp-title', done ? 'TRAINING COMPLETE' : 'TRAINING PAUSED');
  set('tp-sub', done
    ? 'Management is pleased. Nobody was lost. Please do not make this a habit.'
    : 'Your progress in training is kept.');
  const resume = document.getElementById('btn-tp-resume');
  if (resume) resume.hidden = done;
}

/** Ends the shift at the door and shows the completion screen. Play stays frozen behind it. @returns {void} */
export function openTrainingComplete(){
  transition('pause');
}
