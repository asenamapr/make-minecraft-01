// The game object ties the world, the walker, the renderer, the HUD and the synth together: it
// runs the title scene, reads intent, mines and places along the crosshair ray, watches the run's
// endings and builds a fresh set of isles when the player restarts.

import { BLOCK, BLOCKS, HOTBAR, blockInfo } from './blocks.js';
import { raycastVoxels } from './physics.js';
import { makeRandom } from './rng.js';
import { Player } from './player.js';
import { World } from './world.js';

export const MODE_TITLE = 'title';
export const MODE_PLAY = 'playing';
export const MODE_PAUSED = 'paused';
export const MODE_WON = 'won';
export const MODE_LOST = 'lost';

const REACH = 6.5;

export class Game {
  constructor({ seed, world, renderer, hud, audio, input }) {
    this.seed = seed;
    this.world = world;
    this.renderer = renderer;
    this.hud = hud;
    this.audio = audio;
    this.input = input;
    this.mode = MODE_TITLE;
    this.elapsed = 0;
    this.flips = 0;
    this.mineTarget = null;
    this.mineProgress = 0;
    this.mineTick = 0;
    this.placeCooldown = 0;
    this.lastHit = null;
    this.gateHintAt = 0;
    this.gatePromptAt = 0;
    this.startHintShown = false;
    this.player = this.makePlayer();
    this.gateOpened = false;
  }

  makePlayer() {
    return new Player(this.world, (event, data) => this.onEvent(event, data));
  }

  onEvent(event, data) {
    switch (event) {
      case 'crystal':
        this.audio.play('crystal');
        if (data.crystal) {
          this.renderer.burst(data.crystal.x, data.crystal.y, data.crystal.z, 0x7ff6ff, 24, 0, 2.3);
          this.renderer.burst(data.crystal.x, data.crystal.y, data.crystal.z, 0xffffff, 8, 0, 1.4);
        }
        this.hud.flashHit();
        this.hud.toast(`Sky crystal ${data.count} of 12`, data.count === 12 ? 'the Sky Gate stirs' : `${12 - data.count} still adrift`);
        if (data.count === 12 && !this.gateOpened) {
          this.gateOpened = true;
          this.audio.play('gate');
          this.hud.toast('THE SKY GATE IS OPEN', 'step into the arch on Home Isle');
        }
        break;
      case 'flip':
        this.flips += 1;
        this.audio.play('flip');
        this.renderer.burst(this.player.pos.x, this.player.pos.y + 0.9, this.player.pos.z, 0x9fe8ff, 14, this.player.flipped ? 1 : -1, 2.6);
        break;
      case 'hurt':
        this.audio.play('hurt');
        this.hud.toast(data.kind === 'sky' ? 'Lost in the open sky — one heart gone' : 'The void took a heart', `${data.hearts} left — keep building`);
        break;
      case 'respawn':
        this.hud.toast('Back on solid cloud', 'the run goes on');
        break;
      case 'win':
        this.finishWin();
        break;
      case 'fail':
        this.finishFail(data.kind);
        break;
      case 'jump':
        this.audio.play('jump');
        break;
    }
  }

  start() {
    this.audio.ensure();
    this.audio.play('ui');
    this.mode = MODE_PLAY;
    this.hud.setMode('playing');
    this.input.requestLock();
    if (!this.startHintShown) {
      this.startHintShown = true;
      this.hud.toast('Press F to fall up', 'gravity flips to the isle above');
    }
  }

  /** M silences the synth and the wind without giving up the run. */
  toggleMute() {
    const muted = this.audio.toggleMute?.() ?? false;
    this.hud.setMuted?.(muted);
    this.hud.toast(muted ? 'Sound off' : 'Sound on', muted ? 'press M to bring the wind back' : '');
  }

  resume() {
    if (this.mode !== MODE_PAUSED) return;
    this.mode = MODE_PLAY;
    this.hud.setMode('playing');
    this.input.requestLock();
  }

  pause() {
    if (this.mode !== MODE_PLAY) return;
    this.mode = MODE_PAUSED;
    this.hud.setMode('paused');
  }

  restart() {
    this.audio.ensure();
    this.audio.play('ui');
    const seed = (this.seed * 1664525 + 1013904223) >>> 0;
    this.loadWorld(seed);
    this.mode = MODE_PLAY;
    this.hud.setMode('playing');
    this.input.requestLock();
  }

  loadWorld(seed) {
    this.seed = seed;
    this.world = new World(seed, makeRandom(seed));
    this.renderer.setWorld(this.world);
    this.player = this.makePlayer();
    this.elapsed = 0;
    this.flips = 0;
    this.gateOpened = false;
    this.mineTarget = null;
    this.mineProgress = 0;
    this.mineTick = 0;
    this.lastHit = null;
    this.gateHintAt = 0;
    this.gatePromptAt = 0;
    this.startHintShown = false;
    this.hud.setSeed?.(seed);
    this.hud.setMuted?.(this.audio.muted);
    this.hud.clearToast?.();
  }

  finishWin() {
    this.mode = MODE_WON;
    this.audio.play('win');
    this.hud.showWin(this.elapsed, this.flips);
    document.exitPointerLock?.();
  }

  finishFail(kind) {
    this.mode = MODE_LOST;
    this.audio.play('fail');
    const reason = kind === 'sky'
      ? 'You drifted past the last island into the open sky.'
      : 'You stepped off the isles and the void took every heart.';
    this.hud.showFail(reason, this.player);
    document.exitPointerLock?.();
  }

  /** One frame of the staged screenshot scene: no simulation, just the camera, glows and HUD. */
  renderShotFrame() {
    const options = this.mode === MODE_TITLE ? { orbit: true } : { frozen: this.mode !== MODE_PLAY };
    this.renderer.update(1 / 60, this.player, this.lastHit, this.player.crystals, { ...options, mining: 0 });
    this.hud.update(this.player, this.world, this.elapsed);
  }

  look() {
    const pitch = this.player.pitch;
    const yaw = this.player.yaw;
    return {
      x: -Math.cos(pitch) * Math.sin(yaw),
      y: Math.sin(pitch),
      z: -Math.cos(pitch) * Math.cos(yaw),
    };
  }

  hit() {
    return raycastVoxels(this.world, this.player.eye(), this.look(), REACH);
  }

  update(dt) {
    if (this.mode === MODE_TITLE) {
      this.elapsed += dt;
      this.renderer.update(dt, this.player, null, 0, { orbit: true });
      this.hud.update(this.player, this.world, this.elapsed);
      return;
    }
    if (this.mode === MODE_PAUSED || this.mode === MODE_WON || this.mode === MODE_LOST) {
      const intent = this.input.frame();
      if (intent.mute) this.toggleMute();
      this.renderer.update(dt, this.player, null, this.player.crystals, { frozen: true });
      if (this.mode !== MODE_PAUSED && intent.restart) this.restart();
      return;
    }

    this.elapsed += dt;
    this.placeCooldown = Math.max(0, this.placeCooldown - dt);
    const intent = this.input.frame();
    if (intent.restart) {
      this.restart();
      return;
    }
    if (intent.mute) this.toggleMute();
    if (intent.select >= 0) {
      this.player.selected = intent.select;
      this.audio.play('ui');
    } else if (intent.selectDelta) {
      const count = HOTBAR.length;
      this.player.selected = ((this.player.selected + intent.selectDelta) % count + count) % count;
      this.audio.play('ui');
    }
    this.player.update(dt, intent);
    this.audio.setFlip?.(this.player.flipped);
    if (this.mode !== MODE_PLAY) return;

    const hit = this.hit();
    this.lastHit = hit;
    this.doMining(dt, hit, intent);
    this.doPlacing(hit, intent);
    this.maybeGatePrompt();

    this.renderer.update(dt, this.player, hit, this.player.crystals, { mining: this.mineProgress });
    this.hud.update(this.player, this.world, this.elapsed);
  }

  /** Near the sealed gate, say why it will not open. Once every few seconds, never on a loop. */
  maybeGatePrompt() {
    const gate = this.world.gate;
    const missing = 12 - this.player.crystals;
    if (!gate || missing <= 0 || this.mode !== MODE_PLAY) return;
    if (this.elapsed - this.gatePromptAt < 6) return;
    const near = Math.hypot(this.player.pos.x - gate.x, this.player.pos.z - gate.z) < 7;
    if (!near) return;
    this.gatePromptAt = this.elapsed;
    this.hud.toast('The Sky Gate is sealed', `${missing} more ${missing === 1 ? 'crystal' : 'crystals'} to open it`);
  }

  doMining(dt, hit, intent) {
    // Letting go, or looking off a block, starts the next block from zero.
    if (!hit || !intent.mine) {
      this.mineProgress = 0;
      this.mineTarget = null;
      return;
    }
    const key = `${hit.block.x},${hit.block.y},${hit.block.z}`;
    if (this.mineTarget !== key) {
      this.mineTarget = key;
      this.mineProgress = 0;
      this.mineTick = 0;
    }
    const id = this.world.get(hit.block.x, hit.block.y, hit.block.z);
    if (id === BLOCK.GATE) {
      if (this.elapsed - this.gateHintAt > 1.4) {
        this.gateHintAt = this.elapsed;
        this.hud.toast('The gate stone holds', 'it only opens for twelve crystals');
      }
      this.mineProgress = 0;
      return;
    }
    const def = blockInfo(id);
    this.mineProgress += dt;
    this.mineTick += dt;
    if (this.mineTick > 0.24) {
      this.mineTick = 0;
      this.audio.play('mine');
      this.renderer.burst(hit.block.x + 0.5, hit.block.y + 0.5, hit.block.z + 0.5, def.color, 2, this.player.flipped ? 1 : -1, 1.6);
    }
    if (this.mineProgress >= def.hard) {
      this.world.set(hit.block.x, hit.block.y, hit.block.z, BLOCK.AIR);
      this.renderer.rebuildAround(hit.block.x, hit.block.y, hit.block.z);
      this.renderer.burst(hit.block.x + 0.5, hit.block.y + 0.5, hit.block.z + 0.5, def.color, 12, this.player.flipped ? 1 : -1, 3.8);
      this.audio.play('break', def.color);
      this.hud.flashHit();
      const holdable = HOTBAR.includes(id);
      if (holdable) this.player.addItem(id, 1);
      else if (id === BLOCK.CRYSTAL_ORE) {
        this.player.addItem(BLOCK.CLOUDSTONE, 1);
        this.hud.toast('Crystal ore cracks apart', 'cloudstone +1');
      }
      this.mineProgress = 0;
      this.mineTarget = null;
    }
  }

  doPlacing(hit, intent) {
    if (!hit || !intent.place || this.placeCooldown > 0) return;
    const id = this.player.block;
    if ((this.player.inventory[id] ?? 0) <= 0) {
      this.hud.toast('No blocks of that kind', 'mine more first');
      this.placeCooldown = 0.5;
      return;
    }
    const { x, y, z } = hit.prev;
    if (this.world.solid(x, y, z)) return;
    // Never place a block inside the walker.
    const p = this.player.pos;
    const overlaps = x + 1 > p.x - 0.3 && x < p.x + 0.3 && y + 1 > p.y && y < p.y + 1.7 && z + 1 > p.z - 0.3 && z < p.z + 0.3;
    if (overlaps) return;
    this.world.set(x, y, z, id);
    this.renderer.rebuildAround(x, y, z);
    this.player.takeItem(id);
    this.placeCooldown = 0.16;
    this.audio.play('place');
    this.hud.flashHit();
    this.renderer.burst(x + 0.5, y + 0.5, z + 0.5, BLOCKS[id].color, 5, this.player.flipped ? 1 : -1, 1.8);
  }
}
