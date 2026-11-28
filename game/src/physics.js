// Movement collision and the voxel ray the crosshair casts. Both work off the world's sparse
// block map, so they cost nothing for the empty sky between islands.

const EPS = 0.001;

/** Does the player's box overlap any solid block at this position? */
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
 * Move `body` along one axis, resolving against blocks. `body` has {pos: {x,y,z}, vel: {x,y,z}}.
 * Returns true when the way was blocked.
 */
export function moveAxis(world, body, half, height, axis, amount) {
  if (amount === 0) return false;
  const p = body.pos;
  const start = p[axis];
  p[axis] = start + amount;
  if (!boxCollides(world, p.x, p.y, p.z, half, height)) return false;
  // Find the last free fraction along this step.
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 12; i += 1) {
    const mid = (lo + hi) / 2;
    p[axis] = start + amount * mid;
    if (boxCollides(world, p.x, p.y, p.z, half, height)) hi = mid;
    else lo = mid;
  }
  p[axis] = start + amount * lo;
  body.vel[axis] = 0;
  return true;
}

/**
 * Find the first standing height at column (x,z) at or below `fromY` where a body of `height` fits
 * above solid ground. Returns the feet y, or null when the column offers no foothold.
 */
export function feetClearance(world, x, z, fromY, height = 1.75) {
  // Walk down a column and return the first y whose body-height pocket is free with solid below.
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
 * Step a ray through the voxel grid (Amanatides & Woo). Returns the first solid block hit, the
 * empty cell just before it and the face normal, or null when nothing is hit within `maxDist`.
 */
export function raycastVoxels(world, origin, direction, maxDist) {
  const dx = direction.x;
  const dy = direction.y;
  const dz = direction.z;
  if (dx === 0 && dy === 0 && dz === 0) return null;
  let x = Math.floor(origin.x);
  let y = Math.floor(origin.y);
  let z = Math.floor(origin.z);
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const stepZ = dz > 0 ? 1 : -1;
  const tDeltaX = dx === 0 ? Infinity : Math.abs(1 / dx);
  const tDeltaY = dy === 0 ? Infinity : Math.abs(1 / dy);
  const tDeltaZ = dz === 0 ? Infinity : Math.abs(1 / dz);
  const fracX = dx > 0 ? 1 - (origin.x - x) : origin.x - x;
  const fracY = dy > 0 ? 1 - (origin.y - y) : origin.y - y;
  const fracZ = dz > 0 ? 1 - (origin.z - z) : origin.z - z;
  let tMaxX = dx === 0 ? Infinity : fracX * tDeltaX;
  let tMaxY = dy === 0 ? Infinity : fracY * tDeltaY;
  let tMaxZ = dz === 0 ? Infinity : fracZ * tDeltaZ;

  let prev = { x, y, z };
  let normal = { x: 0, y: 0, z: 0 };
  let travelled = 0;
  for (let i = 0; i < 256; i += 1) {
    if (world.solid(x, y, z)) {
      return { block: { x, y, z }, prev, normal };
    }
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      travelled = tMaxX;
      x += stepX;
      tMaxX += tDeltaX;
      normal = { x: -stepX, y: 0, z: 0 };
    } else if (tMaxY < tMaxZ) {
      travelled = tMaxY;
      y += stepY;
      tMaxY += tDeltaY;
      normal = { x: 0, y: -stepY, z: 0 };
    } else {
      travelled = tMaxZ;
      z += stepZ;
      tMaxZ += tDeltaZ;
      normal = { x: 0, y: 0, z: -stepZ };
    }
    if (travelled > maxDist) return null;
    prev = { x: x + normal.x, y: y + normal.y, z: z + normal.z };
  }
  return null;
}
