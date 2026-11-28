// Builds the game once and hands its parts to main.js. Keeping the wiring here means the screenshot
// harness and the play loop get exactly the same world, HUD, synth and input.
//
// Losing the graphics context is reported as `skyflip:fatal` rather than thrown: the title card then
// tells the player what happened instead of leaving a frozen frame and a dead mouse.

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

  // Esc pauses; losing focus pauses too, so a stray click cannot walk the player off an isle.
  input.onPause = () => game.pause();
  input.onBlur = () => game.pause();
  input.onLockChange = (locked) => {
    if (!locked && game.mode === 'playing') game.pause();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) game.pause();
  });

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    game.pause();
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
