// Boot: read ?seed= and ?shot=start|play|flip|fail|end, build one world and one renderer, then
// either run the play loop or stage a screenshot scene. A staged scene paints twice and only then
// sets window.__shotReady, so a capture never catches an untextured first frame.
//
// A browser without WebGL, or one that loses its graphics context, gets a readable card instead of
// a frozen sky. A ?seed= may be a number or any short word ("?seed=skyfall").

import { createGameParts } from './boot.js';
import { seedFromText } from './rng.js';

const params = new URLSearchParams(window.location.search);
const seed = seedFromText(params.get('seed')) ?? Math.floor(Math.random() * 4294967296);
const shot = params.get('shot');

const canvas = document.getElementById('game');

function fatal(message, detail) {
  const card = document.getElementById('fatal');
  if (!card) return;
  card.querySelector('p').textContent = message;
  card.querySelector('small').textContent = detail ?? '';
  card.classList.add('on');
  document.getElementById('title')?.classList.remove('on');
  document.getElementById('hud')?.classList.remove('on');
}

// A lost WebGL context arrives as an event rather than an exception; boot.js forwards it here.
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
  parts = createGameParts(canvas, seed);
} catch (error) {
  failToStart(error);
}

if (parts) {
  const { game, renderer } = parts;

  // Two paints after the HUD exists and fonts are ready: the first scene frame is sometimes empty
  // while the atlas texture uploads, and text metrics shift when a fallback font is swapped out.
  function runShot(name) {
    parts.stageShot(name);
    const fonts = document.fonts?.ready ?? Promise.resolve();
    fonts.then(() => {
      let painted = 0;
      const paint = () => {
        game.renderShotFrame();
        renderer.render();
        painted += 1;
        if (painted < 2) requestAnimationFrame(paint);
        else window.__shotReady = true;
      };
      requestAnimationFrame(paint);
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

  try {
    if (shot) runShot(shot);
    else runGame();
  } catch (error) {
    failToStart(error);
  }
}
