// The walker: first-person movement in either gravity, the gravity flip itself, hearts, the block
// satchel and the two ways a run ends (the void takes a heart, or the Sky Gate opens).
//
// `update` takes a small intent object from the game: moveX/moveZ (-1..1 in view space), jump,
// sprint, flip, lookX/lookY (mouse movement this step) and dt. It reports events through `emit`.

import { HOTBAR, STARTING_INVENTORY, isSolid } from './blocks.js';
import { boxCollides, feetClearance, moveAxis } from './physics.js';

export const MAX_HEARTS = 3;
export const TOTAL_CRYSTALS = 12;
export const WORLD_FLOOR = -34;
export const WORLD_CEILING = 102;

const HALF = 0.3;
const HEIGHT = 1.7;
const JUMP = 8.9;
const COYOTE = 0.11;
const BUFFER = 0.12;

export class Player {
  constructor(world, emit) {
    this.world = world;
    this.emit = emit;
    this.hearts = MAX_HEARTS;
    this.inventory = { ...STARTING_INVENTORY };
    this.crystals = 0;
    this.selected = 0;
    this.pos = { x: world.spawn.x, y: world.spawn.y, z: world.spawn.z };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    this.pitch = -0.08;
    this.roll = 0;
    this.flipped = false;
    this.flipCooldown = 0;
    this.onGround = false;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.invuln = 0;
    this.walkTime = 0;
    this.dead = false;
    this.won = false;
    this.eyeLift = 0;
    // The last foothold that was solid. A void fall returns the walker to the edge they left,
    // rather than to the middle of the nearest island.
    this.lastSafe = null;
    this.safeTimer = 0;
  }

  get block() {
    return HOTBAR[this.selected];
  }

  eye() {
    return { x: this.pos.x, y: this.pos.y + HEIGHT - 0.12, z: this.pos.z };
  }

  addItem(id, count = 1) {
    this.inventory[id] = (this.inventory[id] ?? 0) + count;
  }

  takeItem(id) {
    if ((this.inventory[id] ?? 0) <= 0) return false;
    this.inventory[id] -= 1;
    return true;
  }

  toggleGravity() {
    if (this.flipCooldown > 0 || this.dead || this.won) return;
    this.flipped = !this.flipped;
    this.flipCooldown = 0.45;
    // A small shove along the new pull so the flip reads at once.
    this.vel.y = this.flipped ? 3.2 : -3.2;
    this.onGround = false;
    this.coyote = 0;
    this.emit('flip', { up: this.flipped });
  }

  update(dt, intent) {
    if (this.dead || this.won) return;
    this.flipCooldown = Math.max(0, this.flipCooldown - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.roll += ((this.flipped ? Math.PI : 0) - this.roll) * Math.min(1, dt * 9);

    if (intent.flip) this.toggleGravity();
    if (intent.lookX || intent.lookY) {
      this.yaw -= intent.lookX * 0.0024;
      this.pitch -= intent.lookY * 0.0024;
      this.yaw = ((this.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      this.pitch = Math.max(-1.52, Math.min(1.52, this.pitch));
    }

    const dirY = this.flipped ? 1 : -1;
    const gravity = 26 * dirY;
    const speed = intent.sprint ? 8.1 : 5.6;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // Forward is -Z rotated by yaw; strafing is the perpendicular.
    const wishX = -sin * intent.moveZ + cos * intent.moveX;
    const wishZ = -cos * intent.moveZ - sin * intent.moveX;
    const len = Math.hypot(wishX, wishZ);
    // Air control is a little softer than the ground: a flip has weight.
    const airScale = this.onGround ? 1 : 0.82;
    const targetX = len > 0 ? (wishX / len) * speed * airScale : 0;
    const targetZ = len > 0 ? (wishZ / len) * speed * airScale : 0;
    const accel = this.onGround ? 18 : 7;
    this.vel.x += (targetX - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (targetZ - this.vel.z) * Math.min(1, accel * dt);

    // A short coyote window and a buffered press make hopping feel responsive.
    this.coyote = this.onGround ? COYOTE : Math.max(0, this.coyote - dt);
    this.jumpBuffer = intent.jump ? BUFFER : Math.max(0, this.jumpBuffer - dt);
    if (this.jumpBuffer > 0 && this.coyote > 0) {
      this.vel.y = -gravity * (JUMP / 26);
      this.onGround = false;
      this.coyote = 0;
      this.jumpBuffer = 0;
      this.emit('jump', {});
    }
    this.vel.y += gravity * dt;
    this.vel.y = Math.max(-38, Math.min(38, this.vel.y));

    // Horizontal movement, then vertical: sliding along a wall keeps the other axis.
    moveAxis(this.world, this, HALF, HEIGHT, 'x', this.vel.x * dt);
    moveAxis(this.world, this, HALF, HEIGHT, 'z', this.vel.z * dt);
    moveAxis(this.world, this, HALF, HEIGHT, 'y', this.vel.y * dt);
    // Grounded when a probe just along gravity finds rock.
    const probeY = this.pos.y + (dirY < 0 ? -0.06 : HEIGHT + 0.06);
    this.onGround = boxCollides(this.world, this.pos.x, probeY - (dirY < 0 ? 0 : HEIGHT), this.pos.z, HALF - 0.02, HEIGHT);

    // Remember a foothold now and then, never in the middle of a fall.
    this.safeTimer += dt;
    if (this.onGround && this.invuln <= 0 && this.safeTimer > 0.4) {
      this.safeTimer = 0;
      this.lastSafe = { x: this.pos.x, y: this.pos.y, z: this.pos.z };
    }

    const moving = Math.hypot(this.vel.x, this.vel.z);
    this.walkTime += moving * dt * 1.8;
    this.eyeLift = this.onGround ? Math.sin(this.walkTime * 2.4) * Math.min(0.045, moving * 0.006) : 0;

    // The void below and the open sky above both cost a heart.
    if (this.pos.y < WORLD_FLOOR) this.hurt('void');
    else if (this.pos.y > WORLD_CEILING) this.hurt('sky');

    this.collectNearby();
    this.checkGate();
  }

  collectNearby() {
    const cx = this.pos.x;
    const cy = this.pos.y + HEIGHT * 0.55;
    const cz = this.pos.z;
    for (const crystal of this.world.crystals) {
      if (crystal.collected) continue;
      const d = Math.hypot(crystal.x - cx, crystal.y - cy, crystal.z - cz);
      if (d < 1.45) {
        crystal.collected = true;
        this.crystals = Math.min(TOTAL_CRYSTALS, this.crystals + 1);
        this.emit('crystal', { count: this.crystals, crystal });
      }
    }
  }

  checkGate() {
    if (this.crystals < TOTAL_CRYSTALS || !this.world.gate) return;
    const g = this.world.gate;
    if (Math.hypot(this.pos.x - g.x, this.pos.z - g.z) < 2.1 && Math.abs(this.pos.y - (g.y - 1.5)) < 3.2) {
      this.won = true;
      this.emit('win', {});
    }
  }

  hurt(kind) {
    if (this.invuln > 0 || this.dead || this.won) return;
    this.hearts -= 1;
    this.invuln = 1.6;
    this.emit('hurt', { kind, hearts: this.hearts });
    if (this.hearts <= 0) {
      this.hearts = 0;
      this.dead = true;
      this.emit('fail', { kind });
      return;
    }
    this.respawn();
  }

  respawn() {
    const world = this.world;
    let best = { x: world.spawn.x, y: world.spawn.y, z: world.spawn.z };
    const safe = this.lastSafe;
    if (
      safe
      && !boxCollides(world, safe.x, safe.y + 0.02, safe.z, HALF - 0.02, HEIGHT)
      && boxCollides(world, safe.x, safe.y - 0.08, safe.z, HALF - 0.02, HEIGHT)
    ) {
      best = { ...safe };
    }
    let bestDist = Infinity;
    for (const island of world.islands) {
      const d = Math.hypot(island.x - this.pos.x, island.z - this.pos.z) + Math.abs(island.top - this.pos.y) * 0.6;
      if (safe || d >= bestDist) continue;
      const x = island.x + 0.5;
      const z = island.z + 0.5;
      const feet = feetClearance(world, x, z, island.top + 6, HEIGHT + 0.1);
      if (feet === null) continue;
      bestDist = d;
      best = { x, y: feet, z };
    }
    // The spawn itself must never drop the walker into a wall.
    if (!feetClearance(world, best.x, best.z, best.y + 3, HEIGHT + 0.1)) {
      const feet = feetClearance(world, world.spawn.x, world.spawn.z, 90, HEIGHT + 0.1);
      if (feet !== null) best = { x: world.spawn.x, y: feet, z: world.spawn.z };
    }
    this.pos = { ...best };
    this.vel = { x: 0, y: 0, z: 0 };
    this.flipped = false;
    this.roll = 0;
    this.onGround = false;
    this.coyote = 0;
    this.lastSafe = null;
    this.safeTimer = 0;
    this.emit('respawn', {});
  }

  /** True when the crosshair is on the gate and all crystals are home. */
  atGate() {
    if (!this.world.gate) return false;
    return Math.hypot(this.pos.x - this.world.gate.x, this.pos.z - this.world.gate.z) < 2.1;
  }

  /** True when the block under the walker's feet is solid in the current gravity. */
  supported() {
    return isSolid(this.world.get(Math.floor(this.pos.x), Math.floor(this.pos.y) - 1, Math.floor(this.pos.z)));
  }
}
