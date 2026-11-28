// The HUD and screens: hearts, crystal pips, altitude, the gravity badge, the block satchel, the
// objective line, toasts, and the title, pause, win and fail overlays. All of it is DOM laid over the
// canvas and updated from live game state each frame.

import { BLOCKS, HOTBAR } from './blocks.js';
import { MAX_HEARTS, TOTAL_CRYSTALS } from './player.js';

const SWATCH = {
  1: 'linear-gradient(160deg, #7fe6b3 0 34%, #a9c4e8 34% 100%)',
  2: 'linear-gradient(150deg, #dceaff, #93b4de)',
  3: 'linear-gradient(90deg, #6b452f, #b07a52 45%, #6b452f)',
  4: 'linear-gradient(150deg, #8fdc8a, #2f8b54)',
  5: 'linear-gradient(150deg, #ffe6ae, #dcb473)',
  6: 'linear-gradient(150deg, #d3aef5, #7d5aa8)',
};

const HEART_SVG = `
  <svg viewBox="0 0 24 22" aria-hidden="true">
    <path d="M12 20.5C9.8 19 3 14.4 3 8.6 3 5.5 5.3 3 8.3 3c1.7 0 3 .9 3.7 2.1C12.7 3.9 14 3 15.7 3 18.7 3 21 5.5 21 8.6c0 5.8-6.8 10.4-9 11.9z"/>
    <path class="shine" d="M7.2 6.2c.6-.9 1.5-1.3 2.4-1.2"/>
  </svg>`;

export function formatTime(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export class Hud {
  constructor(handlers, seed) {
    this.handlers = handlers;
    this.mode = 'title';
    this.el = {
      hud: document.getElementById('hud'),
      hearts: document.getElementById('hearts'),
      pips: document.getElementById('gempips'),
      crystalCount: document.getElementById('crystalcount'),
      objective: document.getElementById('objective'),
      alt: document.getElementById('altvalue'),
      grav: document.getElementById('gravbadge'),
      hotbar: document.getElementById('hotbar'),
      depth: document.getElementById('depthvalue'),
      toast: document.getElementById('toast'),
      crosshair: document.getElementById('crosshair'),
      danger: document.getElementById('danger'),
      title: document.getElementById('title'),
      pause: document.getElementById('pause'),
      win: document.getElementById('win'),
      fail: document.getElementById('fail'),
      winTime: document.getElementById('win-time'),
      winFlips: document.getElementById('win-flips'),
      failReason: document.getElementById('fail-reason'),
      failCrystals: document.getElementById('fail-crystals'),
      failFlips: document.getElementById('fail-flips'),
      seedline: document.getElementById('seedline'),
      mute: document.getElementById('mute'),
    };
    this.seed = seed;
    // The HUD repaints every frame, so remember what is already on screen and only touch the DOM
    // when a value actually changes.
    this.shown = { crystals: -1, hearts: -1, alt: null, depth: null, flipped: null, objective: null };
    this.buildHearts();
    this.buildPips();
    this.buildHotbar();
    this.wire();
    this.el.seedline.textContent = String(seed);
    this.setMode('title');
  }

  setSeed(seed) {
    this.seed = seed;
    this.el.seedline.textContent = String(seed);
  }

  buildHearts() {
    this.el.hearts.innerHTML = '';
    this.hearts = [];
    for (let i = 0; i < MAX_HEARTS; i += 1) {
      const heart = document.createElement('span');
      heart.className = 'heart';
      heart.innerHTML = HEART_SVG;
      this.el.hearts.appendChild(heart);
      this.hearts.push(heart);
    }
  }

  buildPips() {
    this.el.pips.innerHTML = '';
    this.pips = [];
    for (let i = 0; i < TOTAL_CRYSTALS; i += 1) {
      const pip = document.createElement('i');
      pip.className = 'pip';
      this.el.pips.appendChild(pip);
      this.pips.push(pip);
    }
  }

  buildHotbar() {
    this.el.hotbar.innerHTML = '';
    this.slots = [];
    HOTBAR.forEach((id, index) => {
      const slot = document.createElement('div');
      slot.className = 'slot';
      slot.innerHTML = `
        <span class="key">${index + 1}</span>
        <span class="count">0</span>
        <span class="swatch" style="background:${SWATCH[id] ?? '#aaa'}"></span>
        <span class="name">${BLOCKS[id].name}</span>`;
      this.el.hotbar.appendChild(slot);
      this.slots.push({ element: slot, count: slot.querySelector('.count') });
    });
  }

  wire() {
    document.getElementById('start').addEventListener('click', () => this.handlers.start?.());
    document.getElementById('resume').addEventListener('click', () => this.handlers.resume?.());
    document.getElementById('again-win').addEventListener('click', () => this.handlers.restart?.());
    document.getElementById('again-fail').addEventListener('click', () => this.handlers.restart?.());
    this.el.mute?.addEventListener('click', () => this.handlers.mute?.());
  }

  /** Reflect the synth's mute state on the pause card. */
  setMuted(muted) {
    if (!this.el.mute) return;
    this.el.mute.textContent = muted ? 'Sound off' : 'Sound on';
    this.el.mute.setAttribute('aria-pressed', String(Boolean(muted)));
  }

  setMode(mode) {
    this.mode = mode;
    this.el.title.classList.toggle('on', mode === 'title');
    this.el.pause.classList.toggle('on', mode === 'paused');
    this.el.win.classList.toggle('on', mode === 'won');
    this.el.fail.classList.toggle('on', mode === 'lost');
    this.el.hud.classList.toggle('on', mode !== 'title' && mode !== 'won' && mode !== 'lost');
  }

  update(player, world, elapsed) {
    const shown = this.shown;
    if (shown.hearts !== player.hearts) {
      shown.hearts = player.hearts;
      for (let i = 0; i < this.hearts.length; i += 1) {
        this.hearts[i].classList.toggle('empty', i >= player.hearts);
      }
      this.el.danger.classList.toggle('on', player.hearts === 1 && !player.dead);
    }
    if (shown.crystals !== player.crystals) {
      shown.crystals = player.crystals;
      this.el.crystalCount.innerHTML = `${player.crystals}<small>/${TOTAL_CRYSTALS}</small>`;
      for (let i = 0; i < this.pips.length; i += 1) {
        this.pips[i].classList.toggle('on', i < player.crystals);
      }
    }

    const alt = Math.round(player.pos.y - (world.spawn.y - 1));
    if (shown.alt !== alt) {
      shown.alt = alt;
      this.el.alt.textContent = `${alt >= 0 ? '+' : ''}${alt}`;
    }
    const depth = Math.max(0, Math.round((world.spawn.y - 1) - player.pos.y));
    if (shown.depth !== depth) {
      shown.depth = depth;
      this.el.depth.textContent = String(depth);
    }
    if (shown.flipped !== player.flipped) {
      const flipped = player.flipped;
      shown.flipped = flipped;
      this.el.alt.style.color = flipped ? '#c9b3ff' : '#ffd68a';
      this.el.grav.classList.toggle('up', flipped);
      this.el.grav.innerHTML = flipped
        ? '<b>▲</b> GRAVITY UP · <kbd>F</kbd>'
        : '<b>▼</b> GRAVITY DOWN · <kbd>F</kbd>';
    }

    HOTBAR.forEach((id, index) => {
      const slot = this.slots[index];
      const count = player.inventory[id] ?? 0;
      slot.element.classList.toggle('sel', player.selected === index);
      slot.element.classList.toggle('empty', count <= 0);
      if (slot.shownCount !== count) {
        slot.shownCount = count;
        slot.count.textContent = String(count);
      }
    });

    const done = player.crystals >= TOTAL_CRYSTALS;
    const objective = done
      ? 'The <b>Sky Gate</b> is open · step through the arch on Home Isle'
      : player.crystals > 0
        ? `<b>${player.crystals}/${TOTAL_CRYSTALS} sky crystals</b> · ${TOTAL_CRYSTALS - player.crystals} still adrift · <b>F</b> flips the sky`
        : 'Gather <b>12 sky crystals</b> · gems rest on isles, hang beneath them and drift in the sky';
    if (shown.objective !== objective) {
      shown.objective = objective;
      this.el.objective.innerHTML = objective;
      this.el.objective.classList.toggle('done', done);
    }

    if (this.mode === 'won') this.el.winTime.textContent = formatTime(elapsed);
    if (this.mode === 'lost') this.el.failCrystals.textContent = String(player.crystals);
  }

  /** A quick crosshair kick when a block breaks or lands. */
  flashHit() {
    const crosshair = this.el.crosshair;
    crosshair.classList.remove('hit');
    // Read offsetWidth so the animation restarts even when two hits share a frame.
    void crosshair.offsetWidth;
    crosshair.classList.add('hit');
    clearTimeout(this.hitTimer);
    this.hitTimer = setTimeout(() => crosshair.classList.remove('hit'), 160);
  }

  showWin(elapsed, flips) {
    this.el.winTime.textContent = formatTime(elapsed);
    this.el.winFlips.textContent = String(flips);
    this.setMode('won');
  }

  showFail(reason, player, flips = 0) {
    this.el.failReason.textContent = reason;
    this.el.failCrystals.textContent = String(player.crystals);
    if (this.el.failFlips) this.el.failFlips.textContent = String(flips);
    this.setMode('lost');
  }

  toast(text, sub = '') {
    this.el.toast.innerHTML = sub ? `${text}<small>${sub}</small>` : text;
    this.el.toast.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.el.toast.classList.remove('on'), 2200);
  }

  /** Forget the cached values, so the next update repaints everything after a new run. */
  refresh() {
    this.shown = { crystals: -1, hearts: -1, alt: null, depth: null, flipped: null, objective: null };
    for (const slot of this.slots) slot.shownCount = -1;
  }

  /** Drop any lingering line at once, for a staged frame or a fresh run. */
  clearToast() {
    clearTimeout(this.toastTimer);
    this.el.toast.classList.remove('on');
    this.el.toast.textContent = '';
  }
}
