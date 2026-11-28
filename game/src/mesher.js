// Chunk meshing: turn the sparse voxel map into merged geometry, emitting only faces that touch open
// air. Each face is textured from the block's atlas tiles and shaded by a fixed sun plus corner
// ambient occlusion, which is what gives the islands their readable silhouette.
//
// A chunk is CHUNK cubed blocks; the renderer keeps one mesh per occupied chunk and rebuilds the
// chunks a mined or placed block touches (including neighbours across a chunk edge).

import { BLOCK, BLOCKS, tileRect } from './blocks.js';

// three.js is vendored as a classic script and reaches modules through the global THREE.
const THREE = globalThis.THREE;

export const CHUNK = 16;

// Vertex order per face, counter-clockwise seen from outside; axes are the two UV axes.
const FACES = [
  { normal: [1, 0, 0], verts: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], axes: [2, 1] },
  { normal: [-1, 0, 0], verts: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], axes: [2, 1] },
  { normal: [0, 1, 0], verts: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], axes: [0, 2] },
  { normal: [0, -1, 0], verts: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], axes: [0, 2] },
  { normal: [0, 0, 1], verts: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], axes: [0, 1] },
  { normal: [0, 0, -1], verts: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], axes: [0, 1] },
];

const FACE_LIGHT = [0.84, 0.7, 1.0, 0.55, 0.8, 0.72];
const AO_LIGHT = [0.5, 0.72, 0.88, 1.0];

// Atlas rectangles never change, and a chunk asks for them once per face per block. Compute each
// tile's rect once instead of allocating thousands of objects on every rebuild.
const TILE_RECTS = Array.from({ length: 16 }, (_, tile) => tileRect(tile));

export function chunkKey(cx, cy, cz) {
  return `${cx},${cy},${cz}`;
}

export function chunkOf(x, y, z) {
  return [Math.floor(x / CHUNK), Math.floor(y / CHUNK), Math.floor(z / CHUNK)];
}

/** Darken a vertex by how many solid neighbours crowd its outside corner (0 dark .. 3 open). */
function cornerShade(world, nx, ny, nz, axes, vertex) {
  const sideA = [0, 0, 0];
  const sideB = [0, 0, 0];
  const a = axes[0];
  const b = axes[1];
  sideA[a] = vertex[a] === 1 ? 1 : -1;
  sideB[b] = vertex[b] === 1 ? 1 : -1;
  const both = world.solid(nx + sideA[0] + sideB[0], ny + sideA[1] + sideB[1], nz + sideA[2] + sideB[2]) ? 1 : 0;
  const nearA = world.solid(nx + sideA[0], ny + sideA[1], nz + sideA[2]) ? 1 : 0;
  const nearB = world.solid(nx + sideB[0], ny + sideB[1], nz + sideB[2]) ? 1 : 0;
  if (nearA && nearB) return 0;
  return 3 - (nearA + nearB + both);
}

/** Build one chunk's geometry, or null when it shows no visible faces. */
export function buildChunkGeometry(world, cx, cy, cz) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];
  const baseX = cx * CHUNK;
  const baseY = cy * CHUNK;
  const baseZ = cz * CHUNK;

  for (let lx = 0; lx < CHUNK; lx += 1) {
    for (let ly = 0; ly < CHUNK; ly += 1) {
      for (let lz = 0; lz < CHUNK; lz += 1) {
        const x = baseX + lx;
        const y = baseY + ly;
        const z = baseZ + lz;
        const id = world.get(x, y, z);
        const def = BLOCKS[id];
        if (!def?.solid || !def.tiles) continue;
        // Rock high in the sky reads a touch cooler; gate stone and ore carry their own glow.
        const altitude = 0.9 + Math.max(-0.08, Math.min(0.1, y / 700));
        const glow = id === BLOCK.GATE ? 1.7 : id === BLOCK.CRYSTAL_ORE ? 1.18 : 1;

        for (let f = 0; f < FACES.length; f += 1) {
          const face = FACES[f];
          const nx = x + face.normal[0];
          const ny = y + face.normal[1];
          const nz = z + face.normal[2];
          if (world.solid(nx, ny, nz)) continue;
          const tile = def.tiles[face.normal[1] > 0 ? 0 : face.normal[1] < 0 ? 2 : 1];
          const rect = TILE_RECTS[tile];
          const spanU = rect.u1 - rect.u0;
          const spanV = rect.v1 - rect.v0;

          // Gather the four corners, then emit them as two triangles (0,1,2 and 0,2,3).
          const cornerPos = [];
          const cornerUv = [];
          const shades = [];
          for (let corner = 0; corner < 4; corner += 1) {
            const v = face.verts[corner];
            let u = v[face.axes[0]];
            let w = v[face.axes[1]];
            if (face.normal[0] < 0 || face.normal[2] > 0) u = 1 - u;
            if (face.normal[1] !== 0) w = 1 - w;
            cornerPos.push([x + v[0], y + v[1], z + v[2]]);
            cornerUv.push([rect.u0 + u * spanU, rect.v0 + w * spanV]);
            shades.push(FACE_LIGHT[f] * AO_LIGHT[cornerShade(world, nx, ny, nz, face.axes, v)] * altitude * glow);
          }
          for (const corner of [0, 1, 2, 0, 2, 3]) {
            positions.push(...cornerPos[corner]);
            normals.push(face.normal[0], face.normal[1], face.normal[2]);
            uvs.push(...cornerUv[corner]);
            const shade = shades[corner];
            colors.push(shade, shade, shade);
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
