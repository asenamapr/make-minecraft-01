// Block kinds and their pixel art. The art is painted at boot on a canvas: one 16x16 tile for
// every face family, packed into a 4x4 atlas that the mesher maps block faces onto. Nothing is
// loaded from disk or the network; the tiles are drawn here from small seeded noise.
//
// A block def names a tile for its top, side and bottom faces, how hard it is to mine, whether it
// is solid, and the colour its break particles use.

export const TILE = 16;
export const ATLAS_COLS = 4;
export const ATLAS_ROWS = 4;

export const BLOCK = Object.freeze({
  AIR: 0,
  SKYGRASS: 1,
  CLOUDSTONE: 2,
  CRYSTAL_ORE: 3,
  WOOD: 4,
  LEAF: 5,
  SAND: 6,
  BRICK: 7,
  GATE: 8,
  CRYSTAL: 9,
});

// Tile numbers in the atlas, left to right, top to bottom.
const T = {
  grassTop: 0,
  grassSide: 1,
  cloud: 2,
  crystalOre: 3,
  woodTop: 4,
  woodSide: 5,
  leaf: 6,
  sand: 7,
  brick: 8,
  gate: 9,
  crystal: 10,
  grassSideCave: 11,
  cloudDark: 12,
};

export const BLOCKS = Object.freeze({
  [BLOCK.AIR]: { name: 'air', solid: false, hard: 0, tiles: null, color: 0xffffff },
  [BLOCK.SKYGRASS]: { name: 'skygrass', solid: true, hard: 0.45, tiles: [T.grassTop, T.grassSide, T.cloudDark], color: 0x5fd6a4 },
  [BLOCK.CLOUDSTONE]: { name: 'cloudstone', solid: true, hard: 0.7, tiles: [T.cloud, T.cloud, T.cloudDark], color: 0xa9c4e8 },
  [BLOCK.CRYSTAL_ORE]: { name: 'crystal ore', solid: true, hard: 1.0, tiles: [T.crystalOre, T.crystalOre, T.crystalOre], color: 0x4ff0ff },
  [BLOCK.WOOD]: { name: 'wood', solid: true, hard: 0.6, tiles: [T.woodTop, T.woodSide, T.woodTop], color: 0x8a5a3c },
  [BLOCK.LEAF]: { name: 'leaf', solid: true, hard: 0.25, tiles: [T.leaf, T.leaf, T.leaf], color: 0x59c26a },
  [BLOCK.SAND]: { name: 'sand', solid: true, hard: 0.35, tiles: [T.sand, T.sand, T.sand], color: 0xf0d493 },
  [BLOCK.BRICK]: { name: 'brick', solid: true, hard: 0.9, tiles: [T.brick, T.brick, T.brick], color: 0xb083d8 },
  [BLOCK.GATE]: { name: 'gate stone', solid: true, hard: 99, tiles: [T.gate, T.gate, T.gate], color: 0x8f7bff },
  [BLOCK.CRYSTAL]: { name: 'crystal', solid: false, hard: 0, tiles: null, color: 0x6ff7ff },
});

// The six block kinds the player can hold and place, in hotbar order.
export const HOTBAR = [BLOCK.SKYGRASS, BLOCK.CLOUDSTONE, BLOCK.WOOD, BLOCK.LEAF, BLOCK.SAND, BLOCK.BRICK];

// Keyed by block id: skygrass, cloudstone, wood, leaf, sand, brick.
export const STARTING_INVENTORY = { 1: 12, 2: 8, 4: 5, 5: 4, 6: 5, 7: 3 };

export function blockInfo(id) {
  return BLOCKS[id] ?? BLOCKS[0];
}

export function isSolid(id) {
  return id !== 0 && (BLOCKS[id]?.solid ?? false);
}

/** Tile rectangle (u0, v0, u1, v1) in atlas texture space for a tile number. */
export function tileRect(tile) {
  const col = tile % ATLAS_COLS;
  const row = Math.floor(tile / ATLAS_COLS);
  const u0 = col / ATLAS_COLS;
  const v1 = 1 - row / ATLAS_ROWS;
  const u1 = (col + 1) / ATLAS_COLS;
  const v0 = 1 - (row + 1) / ATLAS_ROWS;
  return { u0, v0, u1, v1 };
}

// --- The painter ---------------------------------------------------------------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function px(ctx, x, y, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, 1, 1);
}

function shade(hex, amount) {
  const r = Math.max(0, Math.min(255, ((hex >> 16) & 255) * amount));
  const g = Math.max(0, Math.min(255, ((hex >> 8) & 255) * amount));
  const b = Math.max(0, Math.min(255, (hex & 255) * amount));
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

function paintTile(ctx, ox, oy, seed, fn) {
  const rand = mulberry32(seed);
  ctx.save();
  ctx.translate(ox, oy);
  ctx.beginPath();
  ctx.rect(0, 0, TILE, TILE);
  ctx.clip();
  fn(rand, (x, y, c) => px(ctx, x, y, c));
  ctx.restore();
}

/** Paint every tile of the atlas and return it as a canvas. */
export function paintAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_COLS * TILE;
  canvas.height = ATLAS_ROWS * TILE;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const at = (tile) => [ (tile % ATLAS_COLS) * TILE, Math.floor(tile / ATLAS_COLS) * TILE ];

  // Skygrass top: teal turf flecked with pale seeds.
  paintTile(ctx, ...at(T.grassTop), 101, (rand, set) => {
    for (let y = 0; y < TILE; y += 1) for (let x = 0; x < TILE; x += 1) {
      const r = rand();
      set(x, y, shade(0x4fbf8c, 0.82 + r * 0.3));
    }
    for (let i = 0; i < 26; i += 1) set((rand() * TILE) | 0, (rand() * TILE) | 0, shade(0xa8f0c8, 1));
    for (let i = 0; i < 10; i += 1) set((rand() * TILE) | 0, (rand() * TILE) | 0, shade(0x2f8b68, 1));
  });

  // Skygrass side: turf over a cloudstone rim.
  paintTile(ctx, ...at(T.grassSide), 102, (rand, set) => {
    for (let y = 0; y < TILE; y += 1) for (let x = 0; x < TILE; x += 1) {
      const turf = y + (rand() * 3 | 0);
      const c = turf < 5 ? shade(0x4fbf8c, 0.82 + rand() * 0.3) : shade(0xbcd2ee, 0.84 + rand() * 0.28);
      set(x, y, c);
    }
    for (let x = 0; x < TILE; x += 1) if (rand() > 0.35) set(x, 4 + ((rand() * 2) | 0), shade(0x37a077, 1));
  });

  // Cloudstone: soft blue-white swirls, a shade deeper toward the bottom of the tile.
  paintTile(ctx, ...at(T.cloud), 103, (rand, set) => {
    for (let y = 0; y < TILE; y += 1) {
      for (let x = 0; x < TILE; x += 1) {
        const swirl = Math.sin((x + y * 0.6) * 0.8) * 0.5 + 0.5;
        const tint = 0.84 + swirl * 0.16 + rand() * 0.08 - (y / TILE) * 0.05;
        set(x, y, shade(0xa9c4e8, tint));
      }
    }
    for (let i = 0; i < 14; i += 1) set((rand() * TILE) | 0, (rand() * TILE) | 0, shade(0xe6f1ff, 1));
  });

  // Cloudstone, shadowed: the underside of an island.
  paintTile(ctx, ...at(T.cloudDark), 104, (rand, set) => {
    for (let y = 0; y < TILE; y += 1) for (let x = 0; x < TILE; x += 1) set(x, y, shade(0x7b93bc, 0.8 + rand() * 0.26));
    for (let i = 0; i < 12; i += 1) set((rand() * TILE) | 0, (rand() * TILE) | 0, shade(0x9fb4dc, 1));
  });

  // Crystal ore: cloudstone with bright shards growing through it.
  paintTile(ctx, ...at(T.crystalOre), 105, (rand, set) => {
    for (let y = 0; y < TILE; y += 1) for (let x = 0; x < TILE; x += 1) set(x, y, shade(0x9db8e4, 0.78 + rand() * 0.26));
    const shards = [ [3, 11, 4], [9, 6, 5], [12, 12, 3], [6, 3, 2], [14, 5, 3] ];
    for (const [cx, cy, len] of shards) {
      for (let i = 0; i < len; i += 1) {
        set(cx, cy - i, '#7ef9ff');
        if (i > 0) set(cx + 1, cy - i, '#2e9fc4');
      }
      set(cx - 1, cy, '#4cd6ea');
      set(cx + 1, cy, '#1f7a99');
      set(cx, cy - len, '#e8ffff');
    }
  });

  // Wood rings, top face.
  paintTile(ctx, ...at(T.woodTop), 106, (rand, set) => {
    for (let y = 0; y < TILE; y += 1) for (let x = 0; x < TILE; x += 1) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      const ring = Math.sin(d * 1.9) * 0.12 + 0.9;
      set(x, y, shade(0xb07a52, ring + rand() * 0.08));
    }
  });

  // Wood bark, side face.
  paintTile(ctx, ...at(T.woodSide), 107, (rand, set) => {
    for (let y = 0; y < TILE; y += 1) for (let x = 0; x < TILE; x += 1) set(x, y, shade(0x8a5a3c, 0.8 + rand() * 0.3));
    for (let i = 0; i < 7; i += 1) {
      const x = (rand() * TILE) | 0;
      for (let y = 2 + ((rand() * 6) | 0); y < TILE; y += 1) set(x, y, shade(0x5f3d29, 1));
    }
  });

  // Leaves: dark, layered foliage.
  paintTile(ctx, ...at(T.leaf), 108, (rand, set) => {
    for (let y = 0; y < TILE; y += 1) for (let x = 0; x < TILE; x += 1) set(x, y, shade(0x3f9e57, 0.78 + rand() * 0.4));
    for (let i = 0; i < 18; i += 1) set((rand() * TILE) | 0, (rand() * TILE) | 0, shade(0x8fdc8a, 1));
    for (let i = 0; i < 12; i += 1) set((rand() * TILE) | 0, (rand() * TILE) | 0, shade(0x276b3a, 1));
  });

  // Sand: pale golden grain.
  paintTile(ctx, ...at(T.sand), 109, (rand, set) => {
    for (let y = 0; y < TILE; y += 1) for (let x = 0; x < TILE; x += 1) set(x, y, shade(0xf0d493, 0.88 + rand() * 0.2));
    for (let i = 0; i < 16; i += 1) set((rand() * TILE) | 0, (rand() * TILE) | 0, shade(0xc9a569, 1));
  });

  // Brick: violet stone bricks laid in a running bond.
  paintTile(ctx, ...at(T.brick), 110, (rand, set) => {
    for (let y = 0; y < TILE; y += 1) for (let x = 0; x < TILE; x += 1) set(x, y, shade(0xb083d8, 0.76 + rand() * 0.24));
    for (let y = 0; y < TILE; y += 1) {
      if (y % 8 === 0) { for (let x = 0; x < TILE; x += 1) set(x, y, '#6d4b93'); }
      else if (y % 8 === 4) set((y < 8 ? 4 : 12), y, '#6d4b93');
      if (y % 8 === 1 || y % 8 === 7) set(0, y, '#6d4b93');
    }
    for (let i = 0; i < 9; i += 1) set((rand() * TILE) | 0, (rand() * TILE) | 0, '#c9a4ee');
  });

  // Gate stone: blue slate with a glowing rune seam that reads from across the isle.
  paintTile(ctx, ...at(T.gate), 111, (rand, set) => {
    for (let y = 0; y < TILE; y += 1) for (let x = 0; x < TILE; x += 1) set(x, y, shade(0x4a5188, 0.82 + rand() * 0.3));
    for (let i = 0; i < TILE; i += 1) {
      set(i, 8, '#a99cff');
      if (i % 4 === 0) { set(i, 7, '#6f62e0'); set(i, 9, '#6f62e0'); }
    }
    for (let i = 0; i < 14; i += 1) set((rand() * TILE) | 0, (rand() * TILE) | 0, '#c9bfff');
  });

  // Crystal block: a bright faceted gem face (used for the gate's key sockets).
  paintTile(ctx, ...at(T.crystal), 112, (rand, set) => {
    for (let y = 0; y < TILE; y += 1) for (let x = 0; x < TILE; x += 1) {
      const d = Math.abs(x - 7.5) + Math.abs(y - 7.5);
      set(x, y, d < 4 ? '#d8ffff' : d < 7 ? '#6ff7ff' : '#2e9fc4');
    }
    for (let i = 0; i < 8; i += 1) set((rand() * TILE) | 0, (rand() * TILE) | 0, '#ffffff');
  });

  return canvas;
}
