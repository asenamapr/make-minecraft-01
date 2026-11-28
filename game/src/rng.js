// A tiny seeded random source: every island, tree, ore pocket and crystal comes from one seed, so a
// ?seed= URL always rebuilds the same sky.
//
// `fork(label)` splits one seed into independent streams. World generation draws islands, trees,
// ore and gems from their own streams, so tuning one pass no longer reshuffles the others.

export function makeRandom(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (lo, hi) => lo + next() * (hi - lo),
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
    /** A fresh, independent stream for one named pass of generation. */
    fork: (label) => makeRandom(hashSeed(seed, label)),
  };
}

/**
 * Turn a ?seed= value into a 32-bit number. Plain digits are taken as they are; any other text
 * ("skyfall", "isles-3") is hashed, so a shared link always rebuilds the same sky.
 */
export function seedFromText(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (/^\d+$/.test(text)) {
    const number = Number(text);
    if (Number.isSafeInteger(number) && number >= 0 && number <= 0xffffffff) return number >>> 0;
  }
  return hashSeed(0x5f3a91c7, text);
}

/** FNV-1a over the seed and a label, so each generation pass gets its own stable stream. */
function hashSeed(seed, label) {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < label.length; i += 1) {
    h ^= label.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // Mix the low bits once more; adjacent labels stay far apart.
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  return h >>> 0;
}
