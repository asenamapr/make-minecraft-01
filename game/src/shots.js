// The screenshot scenes behind ?shot=start|play|flip|fail|end&seed=N (shots.json adds friendly
// aliases title/cover/win). Each one resets the world and sets a real, playable state: platforms are
// real blocks, the crystals are the game's own gems, the HUD reads from the live player. Nothing is
// drawn by hand; the renderer paints these frames as it paints any other, and main.js sets
// window.__shotReady after two frames.

import { BLOCK } from './blocks.js';
import { MODE_PLAY, MODE_TITLE, MODE_WON } from './game.js';

/** Lay a two-wide ribbon of blocks from a to b, stepping up gently, as a walker would bridge it. */
function ribbon(world, [ax, ay, az], [bx, by, bz], id, steps) {
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = Math.round(ax + (bx - ax) * t);
    const y = Math.round(ay + (by - ay) * Math.pow(t, 1.15));
    const z = Math.round(az + (bz - az) * t);
    world.set(x, y, z, id);
    world.set(x + 1, y, z, i % 5 === 0 ? BLOCK.WOOD : id);
    if (i % 3 === 0) world.set(x, y - 1, z, BLOCK.CLOUDSTONE);
  }
}

/** A hanging column of mixed blocks under an island: the sort of build a flipped walker makes. */
function hangingTower(world, x, y, z, height) {
  for (let h = 0; h < height; h += 1) {
    const id = h % 3 === 0 ? BLOCK.BRICK : h % 3 === 1 ? BLOCK.WOOD : BLOCK.SAND;
    world.set(x, y - h, z, id);
    if (h % 2 === 0) world.set(x + 1, y - h, z, id);
    if (h === height - 1) {
      world.set(x, y - h - 1, z, BLOCK.LEAF);
      world.set(x + 1, y - h - 1, z, BLOCK.LEAF);
    }
  }
}

/** A small brick lookout with a stair: the vantage the cover frame is painted from. */
function lookout(world, x, z, baseY, height) {
  for (let h = 0; h <= height; h += 1) {
    for (let dx = 0; dx <= 2; dx += 1) {
      for (let dz = 0; dz <= 2; dz += 1) {
        const edge = dx === 0 || dx === 2 || dz === 0 || dz === 2 || h === height;
        if (edge) world.set(x + dx, baseY + h, z + dz, h === height ? BLOCK.BRICK : h % 2 ? BLOCK.CLOUDSTONE : BLOCK.WOOD);
      }
    }
  }
  // Stair up the near side.
  for (let i = 0; i <= height; i += 1) {
    world.set(x + 3 + (height - i), baseY + i, z + 1, BLOCK.WOOD);
    world.set(x + 3 + (height - i), baseY + i, z + 2, BLOCK.WOOD);
  }
}

/** Remove trunks and leaves in a box, so a staged sightline is not blocked by a tree. */
function clearFoliage(world, x0, y0, z0, x1, y1, z1) {
  for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x += 1) {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y += 1) {
      for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z += 1) {
        const id = world.get(x, y, z);
        if (id === BLOCK.WOOD || id === BLOCK.LEAF) world.set(x, y, z, BLOCK.AIR);
      }
    }
  }
}

function setCrystal(world, index, x, y, z) {
  const crystal = world.crystals[index];
  if (!crystal) return;
  crystal.x = x;
  crystal.y = y;
  crystal.z = z;
  crystal.collected = false;
}

/** Gather every gem except the three the staged frame still has to find. */
function keepCrystals(world, kept) {
  for (let i = 0; i < world.crystals.length; i += 1) world.crystals[i].collected = !kept.includes(i);
}

export function stageShot(name, game) {
  // Friendly aliases: the page accepts the scene's purpose as well as its short name.
  const scene = { title: 'start', win: 'end', cover: 'flip' }[name] ?? name;
  const seed = game.seed;
  game.loadWorld(seed);
  game.renderer.shotMode = true;
  game.hud.clearToast();
  const world = game.world;
  const player = game.player;

  if (scene === 'start') {
    game.mode = MODE_TITLE;
    game.hud.setMode('title');
    game.renderer.time = 12.4;
    game.hud.update(player, world, 0);
    return;
  }

  if (scene === 'play') {
    // Mid-run on Home Isle: the paved approach, the Sky Gate, the climbing bridge to the High Shelf
    // and a hanging build all in one readable frame, HUD live.
    clearFoliage(world, -2, 27, -12, 8, 40, 12);
    // Paved approach to the gate, laid two blocks wide.
    for (let z = -6; z <= 21; z += 1) {
      for (const x of [1, 2]) {
        world.set(x, 26, z, BLOCK.BRICK);
        for (let y = 27; y <= 38; y += 1) {
          const id = world.get(x, y, z);
          if (id === BLOCK.WOOD || id === BLOCK.LEAF) world.set(x, y, z, BLOCK.AIR);
        }
      }
    }
    // The lookout, off to the side, is part of the build; the camera stands on the path before the gate.
    lookout(world, 13, 20, 26, 6);
    // Two low lantern posts of crystal ore line the approach, so the path reads as a made thing.
    for (const [x, z] of [[-2, 3], [5, -3]]) {
      world.set(x, 27, z, BLOCK.WOOD);
      world.set(x, 28, z, BLOCK.CRYSTAL_ORE);
    }
    // Open the sightline to the climbing bridge without clearing the trees that frame the gate.
    clearFoliage(world, 6, 27, -6, 16, 42, 6);
    // A half-finished brick post in the foreground: blocks the walker has just set down.
    world.set(7, 27, 9, BLOCK.BRICK);
    world.set(7, 28, 9, BLOCK.BRICK);
    world.set(8, 27, 9, BLOCK.BRICK);
    world.set(8, 27, 8, BLOCK.WOOD);

    // A bridge climbing to the High Shelf, and a second one stepping down toward Dune Rock.
    ribbon(world, [7, 27, -9], [19, 44, -21], BLOCK.BRICK, 24);
    ribbon(world, [-13, 27, 3], [-21, 14, 7], BLOCK.SAND, 15);
    // A hanging tower under the High Shelf: the build a flipped walker makes.
    hangingTower(world, 23, 44, -25, 9);
    hangingTower(world, 17, 37, -18, 5);
    // A mined gap in the climbing bridge, with the last placed bricks beside it.
    for (let i = 0; i < 3; i += 1) world.set(12 + i, 37 + i, -13 - i, BLOCK.AIR);
    world.set(12, 36, -13, BLOCK.BRICK);
    world.set(12, 38, -13, BLOCK.WOOD);
    world.set(13, 39, -14, BLOCK.BRICK);
    // A block just mined out of the path, the pick still halfway through the one beneath.
    for (const x of [1, 2]) world.set(x, 26, 5, BLOCK.AIR);
    // Gems where the eye can find them: over the path, before the gate and up the bridge.
    setCrystal(world, 0, 2.5, 29.4, 4.5);
    setCrystal(world, 1, 3.5, 30.6, -4.5);
    setCrystal(world, 2, 16.5, 41.6, -18.5);
    keepCrystals(world, [0, 1, 2]);

    game.renderer.setWorld(world);
    player.pos = { x: -1.5, y: 27.05, z: 13.5 };
    player.vel = { x: 0, y: 0, z: 0 };
    player.yaw = -0.17;
    player.pitch = 0.02;
    player.roll = 0;
    player.flipped = false;
    player.hearts = 2;
    player.crystals = 9;
    player.inventory = { 1: 9, 2: 14, 4: 7, 5: 3, 6: 6, 7: 11 };
    player.selected = 5;
    game.mode = MODE_PLAY;
    game.elapsed = 143;
    game.lastHit = { block: { x: 1, y: 25, z: 5 }, prev: { x: 1, y: 26, z: 5 }, normal: { x: 0, y: 1, z: 0 } };
    game.mineProgress = 0.4;
    game.renderer.time = 30;
    game.renderer.update(0.016, player, game.lastHit, player.crystals, { mining: 0.4 });
    game.renderer.burst(1.5, 26.6, 5.5, 0xa9c4e8, 16, -1, 3.2);
    game.renderer.burst(7.5, 28.2, 9.5, 0xb083d8, 8, -1, 2.2);
    game.renderer.burst(2.5, 28.5, 2.5, 0x79f7ff, 6, -1, 2.0);
    game.renderer.burst(13.5, 38.6, -14.5, 0xb083d8, 10, -1, 2.8);
    game.hud.setMode('playing');
    game.hud.update(player, world, game.elapsed);
    return;
  }

  if (scene === 'flip') {
    // Gravity turned over: Home Isle seen whole, upside down, from the open sky. Bridges and towers
    // built off its underside reach out toward the flipped walker, gems hanging beneath the cap.
    ribbon(world, [6, 21, -2], [6, 14, 24], BLOCK.CLOUDSTONE, 16);
    ribbon(world, [8, 22, 2], [16, 15, 16], BLOCK.WOOD, 10);
    ribbon(world, [-9, 19, 4], [-3, 12, 22], BLOCK.BRICK, 12);
    hangingTower(world, 8, 19, 10, 7);
    hangingTower(world, 15, 18, 2, 5);
    hangingTower(world, -6, 16, 14, 4);
    // A span the walker is still laying, ending in mid-air with loose blocks waiting beside it.
    for (let i = 0; i < 4; i += 1) world.set(10 + i, 13 - i, 22 + i, i === 3 ? BLOCK.WOOD : BLOCK.BRICK);
    world.set(14, 10, 26, BLOCK.SAND);
    // A line of glowing ore under the island: lamps for the wrong way up.
    for (let i = 0; i < 5; i += 1) world.set(3 + i, 23 - (i % 2), -4 + i, BLOCK.CRYSTAL_ORE);
    setCrystal(world, 3, 4.5, 30.5, 46.5);
    setCrystal(world, 4, 2.5, 31.5, -3.5);
    setCrystal(world, 5, 8.5, 17.5, 17.5);
    setCrystal(world, 6, -8.5, 24.5, 30.5);
    keepCrystals(world, [3, 4, 5, 6]);
    game.renderer.setWorld(world);

    player.pos = { x: 0.5, y: 30.2, z: 56.5 };
    player.vel = { x: 0, y: 0, z: 0 };
    player.flipped = true;
    player.roll = Math.PI;
    player.yaw = 0;
    player.pitch = -0.045;
    player.hearts = 2;
    player.crystals = 8;
    player.inventory = { 1: 4, 2: 18, 4: 2, 5: 1, 6: 3, 7: 6 };
    player.selected = 1;
    game.mode = MODE_PLAY;
    game.elapsed = 262;
    game.lastHit = null;
    game.mineProgress = 0;
    game.renderer.time = 60;
    game.renderer.flipMix = 1;
    if (game.renderer.gateLabel) game.renderer.gateLabel.visible = false;
    game.renderer.update(0.016, player, null, player.crystals, {});
    game.renderer.burst(4.5, 30.5, 46.5, 0x79f7ff, 34, 1, 3.6);
    game.renderer.burst(8.5, 18.5, 15.5, 0xa9c4e8, 16, 1, 2.8);
    game.renderer.burst(6.5, 20.5, 8.5, 0xb083d8, 10, 1, 2.2);
    game.renderer.burst(-8.5, 24.5, 30.5, 0x7ff6ff, 14, 1, 2.4);
    game.renderer.burst(13.5, 11.5, 24.5, 0xb083d8, 12, 1, 2.6);
    game.renderer.burst(5.5, 17.5, 20.5, 0xa9c4e8, 9, 1, 2.0);
    game.hud.setMode('playing');
    game.hud.update(player, world, game.elapsed);
    return;
  }

  if (scene === 'fail') {
    // Out of hearts at the edge of the isles: the fall screen over open sky, hearts spent and the
    // depleted crystal bar still showing how far the run got.
    game.renderer.setWorld(world);
    player.pos = { x: 40.0, y: 22.0, z: 46.0 };
    player.vel = { x: 0, y: 0, z: 0 };
    player.flipped = false;
    player.roll = 0;
    player.yaw = 0.715;
    player.pitch = -0.04;
    player.hearts = 0;
    player.dead = true;
    player.crystals = 7;
    player.inventory = { 1: 3, 2: 2, 4: 0, 5: 0, 6: 1, 7: 4 };
    player.selected = 0;
    keepCrystals(world, [3, 4, 5, 6, 7]);
    setCrystal(world, 3, 26.5, 30.0, 8.5);
    setCrystal(world, 4, 18.5, 27.5, 14.5);
    game.mode = 'lost';
    game.elapsed = 318;
    game.flips = 9;
    game.renderer.time = 75;
    game.renderer.update(0.016, player, null, 7, { frozen: true });
    game.hud.setMode('lost');
    game.hud.showFail('The void took every heart. The isles keep their gems.', player, game.flips);
    return;
  }

  // 'end': all twelve gathered, the gate open, the win screen over the real arch.
  game.gateOpened = true;
  game.mineProgress = 0;
  game.mineTick = 0;
  for (const crystal of world.crystals) crystal.collected = true;
  const gate = world.gate;
  const gx = Math.floor(gate.x);
  const gz = Math.floor(gate.z);
  for (let dx = -5; dx <= 5; dx += 1) {
    for (let dz = 2; dz <= 9; dz += 1) {
      for (let y = 26; y < 34; y += 1) {
        const id = world.get(gx + dx, y, gz + dz);
        if (id === BLOCK.WOOD || id === BLOCK.LEAF) world.set(gx + dx, y, gz + dz, BLOCK.AIR);
      }
    }
  }
  player.pos = { x: gate.x, y: gate.y - 3.4, z: gate.z + 10.5 };
  player.yaw = 0;
  player.pitch = 0.05;
  player.roll = 0;
  player.flipped = false;
  player.hearts = 3;
  player.crystals = 12;
  player.inventory = { 1: 6, 2: 9, 4: 5, 5: 2, 6: 3, 7: 8 };
  player.selected = 2;
  game.renderer.setWorld(world);
  game.mode = MODE_WON;
  game.elapsed = 402;
  game.flips = 17;
  game.renderer.time = 90;
  game.renderer.update(0.016, player, null, 12, { frozen: true });
  game.hud.setMode('won');
  game.hud.showWin(402, 17);
}

