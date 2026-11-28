// The sky: seven seeded floating islands, each with a grass or sand cap, a tapered cloudstone belly,
// trees, crystal seams and one of the twelve sky crystals. The Sky Gate stands on Home Isle.
//
// Coordinates: y is up. A block at (x,y,z) fills the unit cube from (x,y,z) to (x+1,y+1,z+1), and the
// map is sparse, so the open sky between islands costs no memory.

import { BLOCK, isSolid } from './blocks.js';

export const AIR = BLOCK.AIR;

const ISLANDS = [
  { name: 'Home Isle', x: 0, z: 0, top: 26, r: 19, depth: 16, sand: false, trees: 5, main: true },
  { name: 'High Shelf', x: 20, z: -24, top: 48, r: 12, depth: 11, sand: false, trees: 4 },
  { name: 'Dune Rock', x: -25, z: 7, top: 9, r: 14, depth: 12, sand: true, trees: 3 },
  { name: 'Far Verge', x: 31, z: 22, top: 36, r: 9, depth: 8, sand: false, trees: 2 },
  { name: 'Needle', x: -5, z: -39, top: 61, r: 6, depth: 6, sand: false, trees: 1 },
  { name: 'Low Dune', x: 9, z: 35, top: -7, r: 10, depth: 9, sand: true, trees: 2 },
  { name: 'Old Crown', x: -31, z: -21, top: 67, r: 7, depth: 7, sand: false, trees: 2 },
];

export class World {
  constructor(seed, random) {
    this.seed = seed;
    this.random = random;
    this.blocks = new Map();
    this.crystals = [];
    this.gate = null;
    this.islands = [];
    this.spawn = { x: 0.5, y: 28.5, z: 10.5 };
    this.generate();
  }

  key(x, y, z) {
    return `${x},${y},${z}`;
  }

  get(x, y, z) {
    return this.blocks.get(this.key(x, y, z)) ?? AIR;
  }

  set(x, y, z, id) {
    const key = this.key(x, y, z);
    if (id === AIR) this.blocks.delete(key);
    else this.blocks.set(key, id);
  }

  solid(x, y, z) {
    return isSolid(this.get(x, y, z));
  }

  generate() {
    const rand = this.random;
    // Each pass owns a stream, so retuning trees never moves the ore or the gems.
    const shape = rand.fork('island-shape');
    for (const spec of ISLANDS) this.carveIsland(spec, shape);
    this.buildGate();
    this.buildKeel();
    this.growTrees(rand.fork('trees'));
    this.scatterOre(rand.fork('ore'));
    this.placeCrystals(rand.fork('gems'));
    this.scatterCloudTufts(rand.fork('tufts'));
    this.clearSpawn();
  }

  /** Lay one island: a ragged disc of cap blocks over a tapering cloudstone underside. */
  carveIsland(spec, rand) {
    const island = { ...spec, bounds: { minY: Infinity, maxY: -Infinity } };
    for (let dx = -spec.r; dx <= spec.r; dx += 1) {
      for (let dz = -spec.r; dz <= spec.r; dz += 1) {
        const dist = Math.hypot(dx, dz) / spec.r;
        if (dist > 1) continue;
        // The rim wobbles a little, so no island is a perfect circle.
        if (dist > 0.9 + (rand.next() - 0.5) * 0.12) continue;
        const taper = Math.pow(1 - dist * dist, 0.72);
        const thickness = Math.max(1, Math.round(spec.depth * taper * (0.85 + rand.next() * 0.3)));
        const sandy = spec.sand || dist > 0.78;
        const x = spec.x + dx;
        const z = spec.z + dz;
        for (let d = 0; d < thickness; d += 1) {
          const y = spec.top - d;
          const id = d === 0
            ? (sandy ? BLOCK.SAND : BLOCK.SKYGRASS)
            : (d <= 1 && sandy ? BLOCK.SAND : BLOCK.CLOUDSTONE);
          this.set(x, y, z, id);
          island.bounds.minY = Math.min(island.bounds.minY, y);
          island.bounds.maxY = Math.max(island.bounds.maxY, y);
        }
        // Under-tip spikes give the belly a ragged silhouette.
        if (dist < 0.35 && rand.chance(0.06)) this.set(x, spec.top - thickness - 1, z, BLOCK.CLOUDSTONE);
      }
    }
    this.islands.push(island);
    return island;
  }

  buildGate() {
    const home = this.islands.find((island) => island.main);
    const gx = home.x + 2;
    const gz = home.z - 9;
    const gy = home.top + 1;

    // Plinth, then two deep pillars and a lintel.
    for (let dx = -3; dx <= 3; dx += 1) {
      for (let dz = -1; dz <= 2; dz += 1) this.set(gx + dx, gy - 1, gz + dz, BLOCK.GATE);
      this.set(gx + dx, gy, gz - 1, BLOCK.GATE);
    }
    for (const side of [-3, 3]) {
      for (let h = 0; h < 5; h += 1) {
        this.set(gx + side, gy + h, gz, BLOCK.GATE);
        this.set(gx + side, gy + h, gz + 1, BLOCK.GATE);
      }
    }
    for (let dx = -3; dx <= 3; dx += 1) {
      this.set(gx + dx, gy + 5, gz, BLOCK.GATE);
      this.set(gx + dx, gy + 5, gz + 1, BLOCK.GATE);
      if (Math.abs(dx) <= 1) this.set(gx + dx, gy + 6, gz, BLOCK.GATE);
    }

    // Clear the arch and the approach so the portal reads as open and walkable.
    for (let dx = -2; dx <= 2; dx += 1) {
      for (let h = 0; h < 5; h += 1) {
        this.set(gx + dx, gy + h, gz, AIR);
        this.set(gx + dx, gy + h, gz + 1, AIR);
      }
      for (let dz = 2; dz <= 5; dz += 1) {
        for (let h = 1; h < 4; h += 1) this.set(gx + dx, gy + h, gz + dz, AIR);
      }
    }
    // The crown's rune socket: the gate's one glowing eye.
    this.set(gx, gy + 7, gz, BLOCK.CRYSTAL_ORE);
    this.gate = { x: gx + 0.5, y: gy + 2.5, z: gz + 0.5, cells: [] };
  }

  /**
   * Three short spurs hanging under Home Isle, tipped with crystal ore. They are the landmark a
   * flipped walker steers by: from below, the spawn island is the one wearing a crown of lights.
   */
  buildKeel() {
    const home = this.islands.find((island) => island.main);
    if (!home) return;
    for (const [dx, dz, length] of [[2, 2, 4], [-5, 3, 3], [4, -5, 5]]) {
      const x = home.x + dx;
      const z = home.z + dz;
      const under = this.underside(x, z);
      if (under === null) continue;
      for (let i = 0; i < length; i += 1) this.set(x, under - i, z, BLOCK.CLOUDSTONE);
      this.set(x, under - length, z, BLOCK.CRYSTAL_ORE);
    }
  }

  growTrees(rand) {
    // Plant in a shuffled order: one stream serves every island, and a fixed order would let the
    // first island's draws set the pattern the rest follow.
    for (const island of rand.shuffle(this.islands)) {
      for (let i = 0; i < island.trees; i += 1) {
        const angle = rand.range(0, Math.PI * 2);
        const dist = rand.range(0.2, 0.66) * island.r;
        const x = Math.round(island.x + Math.cos(angle) * dist);
        const z = Math.round(island.z + Math.sin(angle) * dist);
        // Never inside the gate archway or on its paved approach.
        if (this.gate && Math.abs(x - this.gate.x) < 5 && z > this.gate.z - 3 && z < this.gate.z + 6) continue;
        const surface = this.columnTop(x, z);
        if (surface === null) continue;
        const soil = this.get(x, surface - 1, z);
        if (soil !== BLOCK.SKYGRASS && soil !== BLOCK.SAND) continue;
        this.plantTree(x, surface, z, rand, island.sand);
      }
    }
  }

  /** Air height above a column (one above its top block), or null over empty sky. */
  columnTop(x, z) {
    for (let y = 92; y > -28; y -= 1) {
      if (this.get(x, y, z) !== AIR) return y + 1;
    }
    return null;
  }

  /** Air height just below a column's lowest block, or null over empty sky. */
  underside(x, z) {
    for (let y = -28; y <= 92; y += 1) {
      if (this.get(x, y, z) !== AIR) return y - 1;
    }
    return null;
  }

  plantTree(x, y, z, rand, palm) {
    const height = palm ? rand.int(4, 6) : rand.int(5, 6);
    for (let h = 0; h < height; h += 1) this.set(x, y + h, z, BLOCK.WOOD);
    const crownY = y + height;
    const radius = rand.int(2, 3);
    for (let dx = -radius; dx <= radius; dx += 1) {
      for (let dz = -radius; dz <= radius; dz += 1) {
        for (let dy = -1; dy <= 2; dy += 1) {
          const d = Math.hypot(dx, dz);
          if (!(dy <= 0 ? d <= radius : d + dy * 0.8 <= radius)) continue;
          if (rand.chance(0.18)) continue;
          if (dx === 0 && dz === 0 && dy <= 0) continue;
          if (this.get(x + dx, crownY + dy, z + dz) === AIR) this.set(x + dx, crownY + dy, z + dz, BLOCK.LEAF);
        }
      }
    }
  }

  scatterOre(rand) {
    for (const island of this.islands) {
      const pockets = island.main ? 6 : 3;
      for (let i = 0; i < pockets; i += 1) {
        const angle = rand.range(0, Math.PI * 2);
        const dist = rand.range(0.15, 0.8) * island.r;
        const x = Math.round(island.x + Math.cos(angle) * dist);
        const z = Math.round(island.z + Math.sin(angle) * dist);
        const top = this.columnTop(x, z);
        if (top === null) continue;
        const y = top - rand.int(2, Math.max(3, island.depth - 2));
        const size = rand.int(2, 4);
        for (let k = 0; k < size; k += 1) {
          const xx = x + rand.int(-1, 1);
          const yy = y + rand.int(-1, 1);
          const zz = z + rand.int(-1, 1);
          if (this.get(xx, yy, zz) === BLOCK.CLOUDSTONE) this.set(xx, yy, zz, BLOCK.CRYSTAL_ORE);
        }
      }
      // Glowing shards on the underside: an invitation to flip.
      for (let i = 0; i < 3; i += 1) {
        const angle = rand.range(0, Math.PI * 2);
        const dist = rand.range(0.1, 0.5) * island.r;
        const x = Math.round(island.x + Math.cos(angle) * dist);
        const z = Math.round(island.z + Math.sin(angle) * dist);
        const under = this.underside(x, z);
        if (under !== null) this.set(x, under, z, BLOCK.CRYSTAL_ORE);
      }
    }
  }

  /** A gem spot on an island's cap at an offset, or null when the soil is not open. */
  topGemSpot(island, dx, dz) {
    const x = island.x + dx;
    const z = island.z + dz;
    const top = this.columnTop(x, z);
    if (top === null) return null;
    const surface = this.get(x, top - 1, z);
    if (surface !== BLOCK.SKYGRASS && surface !== BLOCK.SAND) return null;
    if (this.get(x, top, z) !== AIR || this.get(x, top + 1, z) !== AIR) return null;
    return { x: x + 0.5, y: top + 1.15, z: z + 0.5 };
  }

  /** True when no existing gem sits within a couple of blocks. */
  gemIsClear(gems, spot) {
    return gems.every((gem) => Math.hypot(gem.x - spot.x, gem.z - spot.z) > 1.8 || Math.abs(gem.y - spot.y) > 2.4);
  }

  /**
   * Exactly twelve sky crystals: one on every island's cap, two hanging under bellies, one high over
   * the High Shelf and two drifting just off a rim. Every one sits in open air.
   */
  placeCrystals(rand) {
    const gems = [];
    const isAir = (x, y, z) => this.get(Math.floor(x), Math.floor(y), Math.floor(z)) === AIR;

    for (const island of this.islands) {
      let placed = false;
      for (let tries = 0; tries < 40 && !placed; tries += 1) {
        const angle = rand.range(0, Math.PI * 2);
        const dist = rand.range(0.25, 0.66) * island.r;
        const x = Math.round(island.x + Math.cos(angle) * dist);
        const z = Math.round(island.z + Math.sin(angle) * dist);
        if (this.gate && Math.abs(x - this.gate.x) < 4 && Math.abs(z - this.gate.z) < 5) continue;
        const top = this.columnTop(x, z);
        if (top === null || top - 1 < island.top - 3) continue;
        const surface = this.get(x, top - 1, z);
        if (surface !== BLOCK.SKYGRASS && surface !== BLOCK.SAND) continue;
        if (!isAir(x, top, z) || !isAir(x, top + 1, z) || !isAir(x, top + 2, z)) continue;
        gems.push({ x: x + 0.5, y: top + 1.15, z: z + 0.5 });
        placed = true;
      }
      if (placed) continue;
      // A ring fallback keeps a tree on the centre column from hiding an island's gem.
      for (const [dx, dz] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3], [4, 4], [-4, 4], [4, -4], [-4, -4]]) {
        const spot = this.topGemSpot(island, dx, dz);
        if (!spot || !this.gemIsClear(gems, spot)) continue;
        gems.push(spot);
        placed = true;
        break;
      }
      if (!placed) {
        const top = this.columnTop(island.x, island.z);
        if (top !== null) gems.push({ x: island.x + 0.5, y: top + 1.2, z: island.z + 0.5 });
      }
    }

    // Two pods under bellies: only a flipped walker can stand beside them.
    for (const name of ['Home Isle', 'High Shelf']) {
      const island = this.islands.find((entry) => entry.name === name);
      let pod = null;
      for (let tries = 0; tries < 28 && !pod; tries += 1) {
        const angle = rand.range(0, Math.PI * 2);
        const dist = island.r * (0.15 + tries * 0.02);
        const x = Math.round(island.x + Math.cos(angle) * dist);
        const z = Math.round(island.z + Math.sin(angle) * dist);
        const under = this.underside(x, z);
        if (under === null || !isAir(x, under, z) || !isAir(x, under - 1, z)) continue;
        pod = { x: x + 0.5, y: under - 0.45, z: z + 0.5 };
      }
      // The fallback still hangs in the island's shadow, reachable by flipping under the rim.
      if (!pod) {
        const under = this.underside(island.x, island.z);
        pod = { x: island.x + 2.5, y: (under ?? island.top - island.depth) - 0.45, z: island.z + 2.5 };
      }
      gems.push(pod);
    }

    // One high over the High Shelf, drifting in open sky.
    const shelf = this.islands.find((island) => island.name === 'High Shelf');
    let high = { x: shelf.x + 2.5, y: shelf.top + 13, z: shelf.z - 1.5 };
    for (let i = 0; i < 24 && !isAir(high.x, high.y, high.z); i += 1) {
      high = { x: high.x + 1.5, y: high.y + 1, z: high.z + 1.5 };
    }
    gems.push(high);

    // Two off a rim: a hop, or a flip, away from safety.
    for (const name of ['Home Isle', 'Dune Rock']) {
      const island = this.islands.find((entry) => entry.name === name);
      let gem = null;
      for (let tries = 0; tries < 12 && !gem; tries += 1) {
        const angle = rand.range(0, Math.PI * 2);
        const dist = island.r * (1.02 + tries * 0.02);
        const spot = {
          x: island.x + Math.cos(angle) * dist,
          y: island.top + 2.3,
          z: island.z + Math.sin(angle) * dist,
        };
        if (isAir(spot.x, spot.y, spot.z)) gem = spot;
      }
      gems.push(gem ?? { x: island.x + 0.5, y: island.top + 6.5, z: island.z + 0.5 });
    }

    this.crystals = gems.slice(0, 12).map((gem) => ({
      ...gem,
      collected: false,
      bob: rand.range(0, 6.28),
    }));
  }

  /** Small cloud tufts around each island's shoulders, for depth and scale. */
  scatterCloudTufts(rand) {
    for (const island of this.islands) {
      for (let i = 0; i < 3; i += 1) {
        const angle = rand.range(0, Math.PI * 2);
        const dist = island.r * rand.range(1.15, 1.7);
        const x = Math.round(island.x + Math.cos(angle) * dist);
        const z = Math.round(island.z + Math.sin(angle) * dist);
        const y = island.top + rand.int(1, 4);
        const width = rand.int(1, 3);
        for (let dx = 0; dx < width; dx += 1) {
          for (let dz = 0; dz < width; dz += 1) {
            if (this.get(x + dx, y, z + dz) === AIR) this.set(x + dx, y, z + dz, BLOCK.CLOUDSTONE);
          }
        }
      }
    }
  }

  /** Clear the spawn column and stand the walker on its surface, facing the gate. */
  clearSpawn() {
    const sx = 0;
    const sz = 10;
    for (let dx = -2; dx <= 2; dx += 1) {
      for (let dz = -2; dz <= 2; dz += 1) {
        for (let y = this.columnTop(sx + dx, sz + dz) ?? 0; y < 52; y += 1) {
          const id = this.get(sx + dx, y, sz + dz);
          if (id === BLOCK.WOOD || id === BLOCK.LEAF) this.set(sx + dx, y, sz + dz, AIR);
        }
      }
    }
    const top = this.columnTop(sx, sz);
    this.spawn = { x: sx + 0.5, y: (top ?? 27) + 0.05, z: sz + 0.5 };
  }
}
