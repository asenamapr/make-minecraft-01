// Build one game and hand its parts to main.js. Keeping the wiring here means the play loop and the
// screenshot scenes get exactly the same world, HUD, synth and input.
//
// Losing the graphics context is reported as a `skyflip:fatal` event rather than thrown, so the page
// can explain what happened instead of leaving a frozen frame and a dead mouse.

import { Audio } from './audio.js';
import { Game } from './game.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { Renderer } from './renderer.js';
import { makeRandom } from './rng.js';
import { stageShot } from './shots.js';
import { World } from './world.js';

export function createGameParts(canvas, seed) {
  const world = new World(seed, makeRandom(seed));
  const renderer = new Renderer(canvas, world);
  const audio = new Audio();
  const input = new Input(canvas);
  const hud = new Hud(
    {
      start: () => game.start(),
      resume: () => game.resume(),
      restart: () => game.restart(),
      mute: () => game.toggleMute(),
    },
    seed,
  );
  const game = new Game({ seed, world, renderer, hud, audio, input });

  // Escape pauses, and so does losing the window: a stray click must not walk off an isle.
  const pause = () => {
    input.clearHeld();
    game.pause();
  };
  input.onPause = pause;
  input.onBlur = pause;
  input.onLockChange = (locked) => {
    if (!locked && game.mode === 'playing') pause();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });

  // A browser can refuse pointer lock (a second quick lock, a permission prompt); say so instead of
  // leaving the walker unable to look around with no explanation.
  document.addEventListener('pointerlockerror', () => {
    hud.toast('The mouse stayed free', 'click the sky to take the view again');
  });

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    pause();
    globalThis.dispatchEvent(new CustomEvent('skyflip:fatal', {
      detail: {
        message: 'The sky lost its light.',
        detail: 'The graphics context was lost. Reload the page to climb again.',
      },
    }));
  });

  globalThis.__skyflip = { game, renderer, audio, hud };
  return {
    game,
    renderer,
    input,
    stageShot: (name) => stageShot(name, game),
  };
}
