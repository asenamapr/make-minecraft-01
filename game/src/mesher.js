// Turns a chunk of the sparse voxel map into one merged buffer geometry: only faces touching open
// air are emitted, each face gets the atlas tile its block names, and the corners darken where
// neighbouring blocks crowd them (a cheap ambient occlusion that gives the islands their shape).
//
// A chunk is CHUNK x CHUNK x CHUNK blocks. The renderer keeps one mesh per occupied chunk and asks
// for a rebuild of the chunks a broken or placed block touches.

import { BLOCK, BLOCKS, tileRect } from './blocks.js';

// three.js is vendored as a classic script (game/vendor/three.min.js) and reaches modules as THREE.
const THREE = globalThis.THREE;

export const CHUNK = 16;

const FACES = [
  { n: [1, 0, 0], verts: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], axes: [2, 1], normal: [1, 0, 0] },
  { n: [-1, 0, 0], verts: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], axes: [2, 1], normal: [-1, 0, 0] },
  { n: [0, 1, 0], verts: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], axes: [0, 2], normal: [0, 1, 0] },
  { n: [0, -1, 0], verts: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], axes: [0, 2], normal: [0, -1, 0] },
  { n: [0, 0, 1], verts: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], axes: [0, 1], normal: [0, 0, 1] },
  { n: [0, 0, -1], verts: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], axes: [0, 1], normal: [0, 0, -1] },
];

export function chunkKey(cx, cy, cz) {
  return `${cx},${cy},${cz}`;
}

export function chunkOf(x, y, z) {
  return [Math.floor(x / CHUNK), Math.floor(y / CHUNK), Math.floor(z / CHUNK)];
}

// The approximate sun direction used for per-face shading; the hemisphere light does the rest.
const FACE_LIGHT = [0.84, 0.7, 1.0, 0.55, 0.8, 0.72];
const AO_STEPS = [0.5, 0.72, 0.88, 1.0];

/**
 * Build the geometry for one chunk. Returns null when the chunk holds no visible faces.
 * `world` only needs get(x,y,z); `atlasSize` is the atlas tile count for UV lookup.
 */
export function buildChunkGeometry(world, cx, cy, cz) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];
  const baseX = cx * CHUNK;
  const baseY = cy * CHUNK;
  const baseZ = cz * CHUNK;
  // Four scratch corners reused for every face: chunk building asks for tens of thousands of them,
  // and none of them outlives its face.
  const cx4 = [0, 0, 0, 0];
  const cy4 = [0, 0, 0, 0];
  const cz4 = [0, 0, 0, 0];
  const u4 = [0, 0, 0, 0];
  const v4 = [0, 0, 0, 0];
  const shade4 = [1, 1, 1, 1];

  for (let lx = 0; lx < CHUNK; lx += 1) {
    for (let ly = 0; ly < CHUNK; ly += 1) {
      for (let lz = 0; lz < CHUNK; lz += 1) {
        const x = baseX + lx;
        const y = baseY + ly;
        const z = baseZ + lz;
        const id = world.get(x, y, z);
        const def = BLOCKS[id];
        if (id === BLOCK.AIR || !def?.solid || !def.tiles) continue;
        // A whisper of height tint: rock deep in the sky reads a little cooler than the caps.
        const altitude = 0.9 + Math.max(-0.08, Math.min(0.1, y / 700));
        // Gate stone and crystal ore carry their own light, so they read at dusk and when flipped.
        const glow = id === BLOCK.GATE ? 1.7 : id === BLOCK.CRYSTAL_ORE ? 1.18 : 1;
        for (let f = 0; f < 6; f += 1) {
          const face = FACES[f];
          const nx = x + face.n[0];
          const ny = y + face.n[1];
          const nz = z + face.n[2];
          if (world.solid(nx, ny, nz)) continue;
          const tile = def.tiles[face.n[1] > 0 ? 0 : face.n[1] < 0 ? 2 : 1];
          const rect = tileRect(tile);
          const spanU = rect.u1 - rect.u0;
          const spanV = rect.v1 - rect.v0;
          const light = FACE_LIGHT[f];
          for (let corner = 0; corner < 4; corner += 1) {
            const v = face.verts[corner];
            let u = v[face.axes[0]];
            let w = v[face.axes[1]];
            if (face.n[0] < 0 || face.n[2] > 0) u = 1 - u;
            if (face.n[1] !== 0) w = 1 - w;
            const ao = cornerAO(world, nx, ny, nz, face.axes, v);
            cx4[corner] = x + v[0];
            cy4[corner] = y + v[1];
            cz4[corner] = z + v[2];
            u4[corner] = rect.u0 + u * spanU;
            v4[corner] = rect.v0 + w * spanV;
            shade4[corner] = light * AO_STEPS[ao] * altitude * glow;
          }
          // Two triangles, wound so the face points out along its normal.
          for (let step = 0; step < 6; step += 1) {
            const index = step === 3 ? 0 : step === 4 ? 2 : step === 5 ? 3 : step;
            positions.push(cx4[index], cy4[index], cz4[index]);
            normals.push(face.normal[0], face.normal[1], face.normal[2]);
            uvs.push(u4[index], v4[index]);
            colors.push(shade4[index], shade4[index], shade4[index]);
          }
        }
      }
    }
  }

  if (positions.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

function cornerAO(world, nx, ny, nz, axes, v) {
  const a = axes[0];
  const b = axes[1];
  const oa = [0, 0, 0];
  const ob = [0, 0, 0];
  oa[a] = v[a] === 1 ? 1 : -1;
  ob[b] = v[b] === 1 ? 1 : -1;
  const sideA = world.solid(nx + oa[0], ny + oa[1], nz + oa[2]) ? 1 : 0;
  const sideB = world.solid(nx + ob[0], ny + ob[1], nz + ob[2]) ? 1 : 0;
  const both = world.solid(nx + oa[0] + ob[0], ny + oa[1] + ob[1], nz + oa[2] + ob[2]) ? 1 : 0;
  if (sideA && sideB) return 0;
  return 3 - (sideA + sideB + both);
}
