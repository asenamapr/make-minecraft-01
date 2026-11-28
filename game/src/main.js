// Entry point: read ?seed= and ?shot=start|play|flip|fail|end, build one world and renderer, then
// either run the play loop or stage a screenshot scene. A staged scene paints twice and only then
// sets window.__shotReady, so a capture never catches an untextured first frame.
//
// A browser without WebGL, or one that loses its context, gets a readable card instead of a frozen
// sky. ?seed= accepts a number or any short word ("?seed=skyfall").

import { createGameParts } from './boot.js';
import { seedFromText } from './rng.js';

const params = new URLSearchParams(window.location.search);
const seed = seedFromText(params.get('seed')) ?? Math.floor(Math.random() * 4294967296);
const shot = params.get('shot');
// A mistyped scene must not silently stage some other screen: play the game instead.
const SCENES = new Set(['start', 'play', 'flip', 'fail', 'end', 'title', 'cover', 'win']);
const scene = shot && SCENES.has(shot) ? shot : null;

function fatal(message, detail) {
  const card = document.getElementById('fatal');
  if (!card) return;
  card.querySelector('p').textContent = message;
  card.querySelector('small').textContent = detail ?? '';
  card.classList.add('on');
  document.getElementById('title')?.classList.remove('on');
  document.getElementById('hud')?.classList.remove('on');
}

// A lost WebGL context arrives as an event, not an exception; boot.js forwards it here.
window.addEventListener('skyflip:fatal', (event) => {
  fatal(event.detail?.message ?? 'The sky went dark.', event.detail?.detail ?? '');
});

function failToStart(error) {
  console.error(error);
  fatal('This browser could not start the sky.', 'Skyflip Isles needs WebGL 2. Try a current desktop Chrome.');
}

let parts = null;
try {
  if (!globalThis.THREE) throw new Error('the vendored three.js build did not load');
  parts = createGameParts(document.getElementById('game'), seed);
} catch (error) {
  failToStart(error);
}

if (parts) {
  const { game, renderer } = parts;

  /** Paint a staged scene on the next two frames, then announce that a capture can be taken. */
  function runShot(name) {
    parts.stageShot(name);
    const fonts = document.fonts?.ready ?? Promise.resolve();
    fonts.then(() => {
      let painted = 0;
      const paint = () => {
        game.renderShotFrame();
        renderer.render();
        painted += 1;
        if (painted < 2) {
          requestAnimationFrame(paint);
        } else {
          window.__shotReady = true;
        }
      };
      requestAnimationFrame(paint);
    }).catch((error) => {
      console.error(error);
      window.__shotReady = true;
    });
  }

  function runGame() {
    let last = performance.now();
    const frame = (now) => {
      requestAnimationFrame(frame);
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      game.update(dt);
      renderer.render();
    };
    requestAnimationFrame(frame);
  }

  if (shot && !scene) console.warn(`unknown ?shot=${shot}; playing normally`);
  try {
    if (scene) runShot(scene);
    else runGame();
  } catch (error) {
    failToStart(error);
  }
}
