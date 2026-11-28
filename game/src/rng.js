// Seeded randomness: one seed rebuilds the whole sky, and each generation pass draws from its own
// stream so retuning trees never reshuffles ore or gems.
//
// mulberry32 is small, fast and stable across browsers; this file is the only place randomness is
// created, so a ?seed= link always lands on the same isles.

/** FNV-1a over the seed and a label, mixed once more so neighbouring labels stay far apart. */
function streamSeed(seed, label) {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < label.length; i += 1) {
    h = Math.imul(h ^ label.charCodeAt(i), 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

export function makeRandom(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (lo, hi) => lo + next() * (hi - lo),
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (probability) => next() < probability,
    /** Fisher-Yates over a copy: the caller's array is left alone, and the order is seed-stable. */
    shuffle: (list) => {
      const out = list.slice();
      for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
    fork: (label) => makeRandom(streamSeed(seed, label)),
  };
}

/**
 * A ?seed= may be digits (taken literally) or any short word. Words are hashed, so "skyfall" and
 * "isles-3" are valid, shareable seeds.
 */
export function seedFromText(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (/^\d+$/.test(text)) {
    const number = Number(text);
    if (Number.isSafeInteger(number) && number <= 0xffffffff) return number >>> 0;
  }
  return streamSeed(0x5f3a91c7, text);
}
