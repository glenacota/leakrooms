/* The eight lessons of the training shift, in the order they are gated. Each lesson has a
   keyboard and a touch version of its copy, and the coach picks one by input mode. */
export const TRAINING_STEPS = Object.freeze([
  Object.freeze({
    id: 'move',
    title: 'MOVE',
    art: 'move',
    kbm: 'Walk to the marked tile with WASD or the arrow keys. You only see what is in front of you.',
    touch: 'Drag on the left half of the screen to walk to the marked tile.',
  }),
  Object.freeze({
    id: 'sprint',
    title: 'SPRINT',
    art: 'sprint',
    kbm: 'Hold SHIFT while moving to sprint. It is fast and loud, and it drains stamina. Stop to recover.',
    touch: 'Push the stick all the way to the edge to sprint. Let go to recover.',
  }),
  Object.freeze({
    id: 'radar',
    title: 'RADAR',
    art: 'radar',
    kbm: 'Press R to switch the radar on. It lights the floor, but it is loud and drains the battery. Pick up the battery on the carpet.',
    touch: 'Tap RADAR in the corner. Pick up the battery on the carpet.',
  }),
  Object.freeze({
    id: 'water',
    title: 'FOLLOW THE WATER',
    art: 'water',
    kbm: 'Water spreads from broken pipes. Follow the wet carpet to the leak. Walking on wet floor is slower than on dry one.',
    touch: 'Water spreads from broken pipes. Follow the wet carpet to the leak.',
  }),
  Object.freeze({
    id: 'seal',
    title: 'SEAL THE LEAK',
    art: 'repair',
    kbm: 'Stand still next to the leak to seal it. The wrench is the loudest thing you do. Moving pauses the work, but progress is kept.',
    touch: 'Stop moving next to the leak. Moving pauses the work, but progress is kept.',
  }),
  Object.freeze({
    id: 'sleeper',
    title: 'THE SLEEPER',
    art: 'lifeform',
    kbm: 'Something sleeps in the east room, until it hears loud noises. Walk to the marked tile. Walking is too quiet to wake it.',
    touch: 'Something sleeps in the east room. Walk gently to the marked tile.',
  }),
  Object.freeze({
    id: 'loud',
    title: 'WAKE IT, LOSE IT',
    art: 'lifeform',
    kbm: 'Seal the last leak. The wrench will wake the sleeper. If it hunts you, try to sprint out of sight. Seal progress is kept.',
    touch: 'Seal the last leak. If it hunts you, push to sprint out of sight, then walk gently.',
  }),
  Object.freeze({
    id: 'exit',
    title: 'EXIT',
    art: 'doorCompass',
    kbm: 'Every leak is sealed. Stand still and the compass shows the door. Hold at the door to open it. In a real shift your air runs the whole time.',
    touch: 'Every leak is sealed. Stand still for the compass. Stay at the door to cycle it.',
  }),
]);
