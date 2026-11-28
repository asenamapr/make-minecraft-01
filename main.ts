// Skyflip Isles — the hand-in program (Node 22+, standard library only).
//
// The game is the static site in game/: index.html, its ES modules and the vendored three.js build.
// Nothing here runs it. This program checks the entry against the sealed gate's limits, copies game/
// and screenshots/ into the output directory, and writes dossier.json with the kit's buildDossier —
// the only source text the judge reads besides the screenshots. A problem fails here, with one
// readable line, instead of arriving as an invalid entry.
//
//   node serve.ts --port 8090                       play the game
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import {
  closeSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, readSync, rmSync,
  statSync, writeFileSync,
} from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DOSSIER_SCHEMA } from './vendor/makefun-game.ts';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const GAME_DIR = join(ROOT, 'game');
const SHOTS_DIR = join(ROOT, 'screenshots');

/** The gate's caps, from the kit's reference/gate.json. */
const GATE = {
  textMaxBytes: 163840,
  dossierMaxBytes: 1572864,
  screenshotMin: 3,
  screenshotMax: 4,
  screenshotBytes: 262144,
  screenshotLongSide: 1280,
  screenshotShortSide: 480,
  gameFiles: 993,
  gameBytes: 50331648,
  gamePathBytes: 1000,
  indexBytes: 1048576,
} as const;

class EntryError extends Error {}

function refuse(reason: string): never {
  throw new EntryError(reason);
}

/** Walk game/ once, refusing what the gate refuses: links, oversized paths, too many entries or bytes. */
function auditGame(): { files: number; bytes: number } {
  if (!existsSync(join(GAME_DIR, 'index.html'))) refuse('game/index.html is missing');
  let files = 0;
  let bytes = 0;
  const queue = [''];
  while (queue.length > 0) {
    const rel = queue.pop()!;
    for (const entry of readdirSync(rel === '' ? GAME_DIR : join(GAME_DIR, rel), { withFileTypes: true })) {
      const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
      const full = join(GAME_DIR, path);
      if (Buffer.byteLength(path) > GATE.gamePathBytes) refuse(`game/${path}: path longer than 1,000 bytes`);
      if (entry.isSymbolicLink()) refuse(`game/${path}: a symlink, which the gate refuses`);
      files += 1;
      if (files > GATE.gameFiles) refuse(`game/ holds more than ${GATE.gameFiles} entries`);
      if (entry.isDirectory()) {
        queue.push(path);
        continue;
      }
      if (!entry.isFile()) refuse(`game/${path}: not a plain file`);
      bytes += statSync(full).size;
      if (bytes > GATE.gameBytes) refuse(`game/ is over the 48 MiB cap`);
    }
  }
  if (statSync(join(GAME_DIR, 'index.html')).size > GATE.indexBytes) refuse('game/index.html is over 1 MiB');
  return { files, bytes };
}

/**
 * The game must play with no network request. Look at the page's src/href attributes and refuse an
 * absolute or protocol-relative one: every script, icon and stylesheet has to be a file under game/
 * (or a data: URI).
 */
function auditOffline(): void {
  const html = readFileSync(join(GAME_DIR, 'index.html'), 'utf8');
  const attribute = /\b(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  for (const match of html.matchAll(attribute)) {
    const ref = (match[1] ?? match[2] ?? '').trim();
    if (/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(ref) && !ref.startsWith('data:')) {
      refuse(`game/index.html loads ${ref} over the network; the entry must play offline`);
    }
  }
}

// --- Reading an image's real size ---------------------------------------------------------------

function readAt(fd: number, offset: number, length: number): Buffer {
  const buffer = Buffer.alloc(length);
  const read = readSync(fd, buffer, 0, length, offset);
  return buffer.subarray(0, read);
}

/** A whole PNG's or JPEG's pixel size, or null when the file is neither. */
function imageSize(path: string): { format: 'png' | 'jpeg'; width: number; height: number } | null {
  const fd = openSync(path, 'r');
  try {
    const head = readAt(fd, 0, 32);
    if (head.length >= 24 && head.readUInt32BE(0) === 0x89504e47 && head.readUInt32BE(4) === 0x0d0a1a0a) {
      return { format: 'png', width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
    }
    if (head.length >= 4 && head[0] === 0xff && head[1] === 0xd8) {
      // JPEG: skip each marker segment until the Start Of Frame, which carries the size.
      let at = 2;
      while (at < 4096) {
        const marker = readAt(fd, at, 4);
        if (marker.length < 4 || marker[0] !== 0xff) return null;
        const code = marker[1];
        const length = marker.readUInt16BE(2);
        if (length < 2) return null;
        const isFrame = code >= 0xc0 && code <= 0xcf && code !== 0xc4 && code !== 0xc8 && code !== 0xcc;
        if (isFrame) {
          const frame = readAt(fd, at + 4, 5);
          if (frame.length < 5) return null;
          return { format: 'jpeg', height: frame.readUInt16BE(1), width: frame.readUInt16BE(3) };
        }
        at += 2 + length;
      }
      return null;
    }
    return null;
  } finally {
    closeSync(fd);
  }
}

/** The screenshots to hand in, in name order (the first is the cover), each held to the gate's limits. */
function auditScreenshots(): string[] {
  if (!existsSync(SHOTS_DIR)) refuse('screenshots/ is missing');
  const names = readdirSync(SHOTS_DIR).filter((name) => !name.startsWith('.')).sort();
  if (names.length < GATE.screenshotMin || names.length > GATE.screenshotMax) {
    refuse(`screenshots/ must hold ${GATE.screenshotMin} to ${GATE.screenshotMax} images, found ${names.length}`);
  }
  for (const name of names) {
    if (!/^[A-Za-z0-9._-]{1,128}$/.test(name)) refuse(`screenshot ${name} has a name the gate refuses`);
    const path = join(SHOTS_DIR, name);
    const stats = lstatSync(path);
    if (!stats.isFile() || stats.isSymbolicLink()) refuse(`screenshot ${name} is not a plain file`);
    if (stats.size > GATE.screenshotBytes) {
      refuse(`screenshot ${name} is ${stats.size} bytes, over the 256 KiB cap`);
    }
    const size = imageSize(path);
    if (!size) refuse(`screenshot ${name} is not a whole PNG or JPEG`);
    const long = Math.max(size.width, size.height);
    const short = Math.min(size.width, size.height);
    if (long > GATE.screenshotLongSide || short < GATE.screenshotShortSide) {
      refuse(`screenshot ${name} is ${size.width}x${size.height}; the gate wants long side ≤1280 and short side ≥480`);
    }
  }
  return names;
}

// --- Hand in ------------------------------------------------------------------------------------

try {
  // An output directory inside game/ would copy the entry into itself, once per level, forever.
  const outPath = resolve(OUT_DIR);
  for (const dir of [GAME_DIR, SHOTS_DIR]) {
    const inside = outPath === resolve(dir) || outPath.startsWith(resolve(dir) + sep);
    if (inside) refuse(`MAKEFUN_OUTPUT_DIR (${OUT_DIR}) is inside ${dir}`);
  }

  const game = auditGame();
  const shots = auditScreenshots();
  auditOffline();

  // Start clean, so a stale chunk or a fifth screenshot cannot ride along.
  for (const name of ['game', 'screenshots', 'dossier.json']) {
    rmSync(join(OUT_DIR, name), { recursive: true, force: true });
  }
  mkdirSync(OUT_DIR, { recursive: true });
  cpSync(GAME_DIR, join(OUT_DIR, 'game'), { recursive: true });
  cpSync(SHOTS_DIR, join(OUT_DIR, 'screenshots'), { recursive: true });

  const dossier = buildDossier(OUT_DIR, {
    text_max_bytes: GATE.textMaxBytes,
    screenshots: { max: GATE.screenshotMax, max_bytes: GATE.screenshotBytes },
    game_max_files: GATE.gameFiles,
    game_max_bytes: GATE.gameBytes,
    game_path_max_bytes: GATE.gamePathBytes,
  });
  if (dossier.length > GATE.dossierMaxBytes) refuse(`dossier.json is ${dossier.length} bytes, over 1.5 MiB`);
  writeFileSync(join(OUT_DIR, 'dossier.json'), dossier);

  // Read the dossier back: the judge compares it byte for byte, so it must at least be the schema
  // this game hands in, with every screenshot named.
  let written: { schema?: string; images?: unknown[] };
  try {
    written = JSON.parse(Buffer.from(dossier).toString('utf8'));
  } catch {
    refuse('the dossier written is not JSON');
  }
  if (written.schema !== DOSSIER_SCHEMA) refuse(`the dossier names ${String(written.schema)}, not ${DOSSIER_SCHEMA}`);
  if ((written.images?.length ?? 0) !== shots.length) refuse('the dossier does not hold every screenshot');

  const shotBytes = shots.reduce((sum, name) => sum + statSync(join(SHOTS_DIR, name)).size, 0);
  console.log([
    `Skyflip Isles handed in → ${OUT_DIR}`,
    `  game: ${game.files} entries, ${game.bytes} bytes`,
    `  screenshots: ${shots.join(', ')} (${shotBytes} bytes, cover ${shots[0]})`,
    `  dossier: ${dossier.length} bytes`,
  ].join('\n'));
} catch (error) {
  if (!(error instanceof EntryError)) throw error;
  console.error(`Skyflip Isles was not handed in: ${error.message}`);
  process.exit(1);
}
