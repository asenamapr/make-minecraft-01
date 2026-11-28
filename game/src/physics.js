// Voxel collision and the crosshair ray. Both read the world's sparse block map, so empty sky costs
// almost nothing: only cells that exist are ever touched.
//
// The walker is an axis-aligned box: half-width HALF, standing up from pos.y in either gravity.

const EPS = 0.002;
const MAX_STEPS = 256;

/** Does a box at (x, y, z) overlap a solid block? */
export function boxCollides(world, x, y, z, half, height) {
  const minX = Math.floor(x - half + EPS);
  const maxX = Math.floor(x + half - EPS);
  const minY = Math.floor(y + EPS);
  const maxY = Math.floor(y + height - EPS);
  const minZ = Math.floor(z - half + EPS);
  const maxZ = Math.floor(z + half - EPS);
  for (let bx = minX; bx <= maxX; bx += 1) {
    for (let by = minY; by <= maxY; by += 1) {
      for (let bz = minZ; bz <= maxZ; bz += 1) {
        if (world.solid(bx, by, bz)) return true;
      }
    }
  }
  return false;
}

/**
 * Move a body along one axis and resolve the first contact by binary search. Returns true when the
 * way was blocked. Horizontal moves cancel only their own axis, so a wall slides.
 *
 * A long step is walked in small pieces: falling at terminal speed covers nearly two blocks a frame,
 * and testing only the far end would let the walker pass straight through a one-block platform.
 */
export function moveAxis(world, body, half, height, axis, amount) {
  if (amount === 0) return false;
  const pieces = Math.max(1, Math.ceil(Math.abs(amount) / 0.4));
  const step = amount / pieces;
  for (let i = 0; i < pieces; i += 1) {
    if (stepAxis(world, body, half, height, axis, step)) return true;
  }
  return false;
}

/** One short step along `axis`, resolving a contact by binary search. */
function stepAxis(world, body, half, height, axis, amount) {
  const p = body.pos;
  const start = p[axis];
  p[axis] = start + amount;
  if (!boxCollides(world, p.x, p.y, p.z, half, height)) return false;
  let free = 0;
  let blocked = 1;
  for (let i = 0; i < 12; i += 1) {
    const mid = (free + blocked) / 2;
    p[axis] = start + amount * mid;
    if (boxCollides(world, p.x, p.y, p.z, half, height)) blocked = mid;
    else free = mid;
  }
  p[axis] = start + amount * free;
  body.vel[axis] = 0;
  return true;
}

/**
 * The first feet-height in a column where a body of `height` fits above solid ground, searching down
 * from `fromY`. Returns null when the column offers no foothold.
 */
export function feetClearance(world, x, z, fromY, height = 1.75) {
  const bx = Math.floor(x);
  const bz = Math.floor(z);
  for (let y = Math.floor(fromY); y > -40; y -= 1) {
    if (!world.solid(bx, y - 1, bz)) continue;
    if (boxCollides(world, x, y + 0.02, z, 0.29, height)) continue;
    return y + 0.05;
  }
  return null;
}

/**
 * Amanatides & Woo voxel traversal. Returns the first solid block, the empty cell in front of it
 * (where a new block can go) and the face normal, or null when nothing is within maxDist.
 */
export function raycastVoxels(world, origin, direction, maxDist) {
  const { x: dx, y: dy, z: dz } = direction;
  if (dx === 0 && dy === 0 && dz === 0) return null;

  let x = Math.floor(origin.x);
  let y = Math.floor(origin.y);
  let z = Math.floor(origin.z);
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const stepZ = dz > 0 ? 1 : -1;
  const deltaX = dx === 0 ? Infinity : Math.abs(1 / dx);
  const deltaY = dy === 0 ? Infinity : Math.abs(1 / dy);
  const deltaZ = dz === 0 ? Infinity : Math.abs(1 / dz);
  let maxX = dx === 0 ? Infinity : (dx > 0 ? 1 - (origin.x - x) : origin.x - x) * deltaX;
  let maxY = dy === 0 ? Infinity : (dy > 0 ? 1 - (origin.y - y) : origin.y - y) * deltaY;
  let maxZ = dz === 0 ? Infinity : (dz > 0 ? 1 - (origin.z - z) : origin.z - z) * deltaZ;

  let prev = { x, y, z };
  let normal = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < MAX_STEPS; i += 1) {
    if (world.solid(x, y, z)) return { block: { x, y, z }, prev, normal };

    if (maxX < maxY && maxX < maxZ) {
      if (maxX > maxDist) return null;
      x += stepX;
      maxX += deltaX;
      normal = { x: -stepX, y: 0, z: 0 };
    } else if (maxY < maxZ) {
      if (maxY > maxDist) return null;
      y += stepY;
      maxY += deltaY;
      normal = { x: 0, y: -stepY, z: 0 };
    } else {
      if (maxZ > maxDist) return null;
      z += stepZ;
      maxZ += deltaZ;
      normal = { x: 0, y: 0, z: -stepZ };
    }
    prev = { x: x + normal.x, y: y + normal.y, z: z + normal.z };
  }
  return null;
}
