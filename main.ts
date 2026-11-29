// Token Radar entrypoint (Node 22, standard library only).
//
// Read the sealed snapshot, score every protocol with lib/model.ts, write the
// ranked board and the dashboard payload, copy the static page, then write the
// dossier with the vendored make.fun library. No network, no build step.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildBoard, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** Caps the scorer uses: the text cap shapes the dossier, the rest only refuse. */
const TEXT_MAX_BYTES = 65_536;
const DASHBOARD_MAX_BYTES = 64 * 1024;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((candidate) => candidate.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory>\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar, earlySize, liveSize } = buildBoard(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy regular files from one directory to another, skipping dotfiles. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

/** A real PNG at the gate's size and caps, or the reason it is not. The terms'
 *  300–350 KB band is dossier-budget advice, not a gate: it is printed and does
 *  not refuse, so a view that honestly renders lighter is never re-shot to
 *  chase a byte target. The refusals are the real caps: dimensions and 512 KiB. */
function screenshotIssue(path: string, name: string): string | null {
  const bytes = readFileSync(path);
  const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(magic)) return `${name}: not a PNG`;
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (width !== 1440 || height !== 900) return `${name}: ${width}x${height}, expected 1440x900`;
  if (bytes.length > 512 * 1024) return `${name}: ${bytes.length} bytes, past the 512 KiB cap`;
  if (bytes.length < 300 * 1024 || bytes.length > 350 * 1024) {
    process.stdout.write(
      `token radar: ${name}: ${bytes.length} bytes, outside the terms' advisory 300–350 KB band (advice only: it does not refuse; the gate cap is 512 KiB)\n`,
    );
  }
  return null;
}

const dashboardFiles = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
for (const required of ['index.html', 'app.css', 'app.js']) {
  if (!dashboardFiles.includes(required)) {
    process.stderr.write(`token radar: dashboard/${required} is missing: index.html, app.css and app.js are the page\n`);
    process.exit(1);
  }
}
const dashboardBytes = dashboardFiles.reduce((sum, name) => sum + statSync(join(out, 'dashboard', name)).size, 0);
const dataBytes = statSync(join(out, 'data.js')).size;
const pageBytes = dashboardBytes + dataBytes;
if (pageBytes >= DASHBOARD_MAX_BYTES) {
  process.stderr.write(`token radar: dashboard plus data.js is ${pageBytes} bytes, at or over the 64 KB budget\n`);
  process.exit(1);
}
for (const name of dashboardFiles) {
  if (!/\.(?:html|css|js)$/.test(name)) continue;
  const text = readFileSync(join(out, 'dashboard', name), 'utf8');
  if (/https?:\/\//i.test(text)) {
    process.stderr.write(`token radar: dashboard/${name} contains an external HTTP(S) reference\n`);
    process.exit(1);
  }
}

const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
  const issue = screenshotIssue(join(out, 'screenshots', name), name);
  if (issue !== null) {
    process.stderr.write(`token radar: ${issue}\n`);
    process.exit(1);
  }
}

if (shots.length === 0) {
  process.stderr.write('token radar: no screenshots/ images yet; board and dashboard written, dossier skipped\n');
  process.stdout.write(
    `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} watchlist, ${board.length} rows (${earlySize} tokenless, ${liveSize} traded); page ${pageBytes} bytes (${dashboardBytes} dashboard + ${dataBytes} data)\n`,
  );
  process.exit(0);
}
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in the board, a detail view and a filtered view\n`);
  process.exit(1);
}

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS }),
);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} watchlist, ${board.length} rows (${earlySize} tokenless, ${liveSize} traded)\n` +
    `token radar: page ${pageBytes} bytes (${dashboardBytes} dashboard + ${dataBytes} data), ${shots.length} screenshot${shots.length === 1 ? '' : 's'}; wrote board.json, data.js, dashboard/, screenshots/ and dossier.json\n`,
);
