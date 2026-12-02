import { transition } from '../game/run.js';
import { isTrainingFinished } from '../game/training.js';

const setText = (id, text) => {
  const element = document.getElementById(id);
  if (element) element.textContent = text;
};

/** Fills the screen for the current training state: paused, or completed. @returns {void} */
export function paintTrainingPause() {
  const trainingFinished = isTrainingFinished();
  setText('tp-title', trainingFinished ? 'TRAINING COMPLETE' : 'TRAINING PAUSED');
  setText(
    'tp-sub',
    trainingFinished
      ? 'Training complete. You are now cleared to encounter these conditions without supervision.'
      : 'Training is a safe place to make mistakes. Please keep mistakes within the training area.'
  );
  const resume = document.getElementById('btn-tp-resume');
  if (resume) resume.hidden = trainingFinished;
}

/** Ends the shift at the door and shows the completion screen. Play stays frozen behind it. @returns {void} */
export function openTrainingComplete() {
  transition('pause');
}
