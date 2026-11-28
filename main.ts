// Skyflip Isles — make.fun entry hand-in (Node 22+, standard library only).
//
// The game is the static site in game/: index.html, its ES modules and the vendored three.js build,
// played offline in desktop Chrome. Nothing here runs the game. This program copies game/ and
// screenshots/ to /output (MAKEFUN_OUTPUT_DIR stands in outside the grader) and writes
// /output/dossier.json with the kit's library, which is the only text the judge reads besides the
// four screenshot images.
//
// It checks what the sealed gate checks about files before copying anything: no symlinks, the game
// and screenshot size caps, and each screenshot's real pixel size. A mistake then fails here with a
// readable line instead of as an invalid entry.
//
//   node serve.ts --port 8090      play it
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const GAME = join(ROOT, 'game');
const SHOTS = join(ROOT, 'screenshots');

// The scorer's own caps and image rules (the kit's reference/gate.json).
const LIMITS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144, max_side: 1280, min_side: 480 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
} as const;
const DOSSIER_MAX_BYTES = 1572864;

function die(reason: string): never {
  console.error(`Skyflip Isles was not handed in: ${reason}`);
  process.exit(1);
}

/** Count the game's files and bytes, refusing any symlink the gate would refuse. */
function measureGame(): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      const stats = lstatSync(path);
      if (stats.isSymbolicLink()) die(`game/ holds a symlink: ${path.slice(GAME.length + 1)}`);
      if (stats.isDirectory()) {
        files += 1;
        walk(path);
        continue;
      }
      files += 1;
      bytes += stats.size;
      if (Buffer.byteLength(path.slice(GAME.length + 1)) > LIMITS.game_path_max_bytes) {
        die(`game path over 1,000 bytes: ${path.slice(GAME.length + 1)}`);
      }
    }
  };
  walk(GAME);
  if (files > LIMITS.game_max_files) die(`game/ holds ${files} entries, over ${LIMITS.game_max_files}`);
  if (bytes > LIMITS.game_max_bytes) die(`game/ is ${bytes} bytes, over 48 MiB`);
  const indexBytes = statSync(join(GAME, 'index.html')).size;
  if (indexBytes > 1048576) die(`game/index.html is ${indexBytes} bytes, over 1 MiB`);
  return { files, bytes };
}

// --- Screenshot reader: the gate wants a whole PNG or JPEG of a known size. -------------------
function readAt(fd: number, start: number, length: number): Buffer {
  const buffer = Buffer.alloc(length);
  const read = readSync(fd, buffer, 0, length, start);
  return buffer.subarray(0, read);
}

function imageSize(path: string): { format: 'png' | 'jpeg'; width: number; height: number } | null {
  const fd = openSync(path, 'r');
  try {
    const head = readAt(fd, 0, 26);
    // PNG: 8-byte signature, then IHDR width and height as big-endian u32.
    if (head.length >= 24 && head.readUInt32BE(0) === 0x89504e47) {
      return { format: 'png', width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
    }
    // JPEG: walk the marker segments to the first Start Of Frame.
    if (head.length >= 4 && head[0] === 0xff && head[1] === 0xd8) {
      let offset = 2;
      for (let guard = 0; guard < 64; guard += 1) {
        const marker = readAt(fd, offset, 4);
        if (marker.length < 4 || marker[0] !== 0xff) return null;
        const code = marker[1];
        const length = marker.readUInt16BE(2);
        if (code >= 0xc0 && code <= 0xcf && code !== 0xc4 && code !== 0xc8 && code !== 0xcc) {
          const frame = readAt(fd, offset + 4, 5);
          if (frame.length < 5) return null;
          return { format: 'jpeg', height: frame.readUInt16BE(1), width: frame.readUInt16BE(3) };
        }
        offset += 2 + length;
      }
      return null;
    }
    return null;
  } finally {
    closeSync(fd);
  }
}

function checkShots(): string[] {
  if (!existsSync(SHOTS)) die('screenshots/ is missing');
  const names = readdirSync(SHOTS).filter((name) => !name.startsWith('.')).sort();
  if (names.length < 3 || names.length > LIMITS.screenshots.max) {
    die(`screenshots/ must hold 3 to 4 images, found ${names.length}`);
  }
  for (const name of names) {
    if (!/^[A-Za-z0-9._-]{1,128}$/.test(name) || name.startsWith('-')) {
      die(`screenshot ${name} has a name the gate refuses`);
    }
    const path = join(SHOTS, name);
    const stats = lstatSync(path);
    if (stats.isSymbolicLink() || !stats.isFile()) die(`screenshot ${name} is not a regular file`);
    if (stats.size > LIMITS.screenshots.max_bytes) {
      die(`screenshot ${name} is ${stats.size} bytes, over the 256 KiB cap`);
    }
    const size = imageSize(path);
    if (!size) die(`screenshot ${name} is not a whole PNG or JPEG`);
    const long = Math.max(size.width, size.height);
    const short = Math.min(size.width, size.height);
    if (long > LIMITS.screenshots.max_side || short < LIMITS.screenshots.min_side) {
      die(`screenshot ${name} is ${size.width}x${size.height}: long side ≤1280 and short side ≥480 are required`);
    }
  }
  return names;
}

function prepareOut(): void {
  // A previous run must not leave stale chunks or a fifth screenshot behind.
  for (const name of ['game', 'screenshots', 'dossier.json']) {
    rmSync(join(OUT, name), { recursive: true, force: true });
  }
  mkdirSync(OUT, { recursive: true });
}

if (!existsSync(join(GAME, 'index.html'))) die('game/index.html is missing');
const measured = measureGame();
const shots = checkShots();

prepareOut();
cpSync(GAME, join(OUT, 'game'), { recursive: true });
cpSync(SHOTS, join(OUT, 'screenshots'), { recursive: true });

const dossier = buildDossier(OUT, LIMITS);
if (dossier.length > DOSSIER_MAX_BYTES) die(`dossier.json is ${dossier.length} bytes, over 1.5 MiB`);
writeFileSync(join(OUT, 'dossier.json'), dossier);

const shotBytes = shots.reduce((sum, name) => sum + statSync(join(SHOTS, name)).size, 0);
console.log(
  `Skyflip Isles handed in → ${OUT}\n` +
  `  game: ${measured.files} entries, ${measured.bytes} bytes\n` +
  `  screenshots: ${shots.join(', ')} (${shotBytes} bytes)\n` +
  `  dossier: ${dossier.length} bytes`,
);
