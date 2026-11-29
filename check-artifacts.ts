// Local reproduction of the seven artifact checks named in the brief.
// This is a development helper, not part of the entry's output. Run it with:
//   MAKEFUN_OUTPUT_DIR=out node check-artifacts.ts --input <snapshot.json>

import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildDossier } from './vendor/makefun-board.ts';
import type { BoardRow, Snapshot } from './lib/model.ts';

const out = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? 'out');
const inputAt = process.argv.indexOf('--input');
if (inputAt < 0 || !process.argv[inputAt + 1]) {
  throw new Error('usage: node check-artifacts.ts --input <snapshot.json>');
}
const snapshot = JSON.parse(readFileSync(resolve(process.argv[inputAt + 1]!), 'utf8')) as Snapshot;
const board = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8')) as { rows: BoardRow[] };
const rows = board.rows;

type Result = { name: string; ok: boolean; detail: string };
const results: Result[] = [];

function check(name: string, run: () => string): void {
  try {
    results.push({ name, ok: true, detail: run() });
  } catch (error) {
    results.push({ name, ok: false, detail: error instanceof Error ? error.message : String(error) });
  }
}

function need(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function filesUnder(directory: string, prefix = ''): Array<{ path: string; bytes: Buffer }> {
  const found: Array<{ path: string; bytes: Buffer }> = [];
  for (const entry of readdirSync(join(directory, prefix), { withFileTypes: true })) {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    need(!entry.name.startsWith('.'), `${path}: dotfiles are refused`);
    need(/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(entry.name), `${path}: invalid plain name`);
    if (entry.isDirectory()) {
      found.push(...filesUnder(directory, path));
    } else {
      const stat = lstatSync(join(directory, path));
      need(stat.isFile(), `${path}: not a regular file`);
      found.push({ path, bytes: readFileSync(join(directory, path)) });
    }
  }
  return found;
}

check('dashboard_files', () => {
  const files = filesUnder(join(out, 'dashboard'));
  for (const required of ['index.html', 'app.css', 'app.js']) {
    need(files.some((file) => file.path === required), `missing ${required}`);
  }
  need(files.length <= 400, `${files.length} files exceeds 400`);
  const bytes = files.reduce((sum, file) => sum + file.bytes.length, 0);
  need(bytes < 64 * 1024, `${bytes} source bytes exceeds the 64 KB budget`);
  need(bytes <= 4 * 1024 * 1024, `${bytes} bytes exceeds 4 MiB`);
  for (const file of files) {
    if (!/\.(?:html|css|js)$/.test(file.path)) continue;
    const text = file.bytes.toString('utf8');
    need(!/https?:\/\//i.test(text), `${file.path}: external HTTP(S) reference`);
  }
  return `${files.length} files, ${bytes} source bytes, local-only assets`;
});

check('board_file', () => {
  need(Array.isArray(rows), 'rows is not an array');
  need(rows.length >= 100 && rows.length <= 4000, `row count ${rows.length} is outside 100–4000`);
  const protocols = new Map(snapshot.protocols.map((protocol) => [protocol.slug, protocol]));
  const slugs = new Set<string>();
  const values = new Set<number>();
  for (const row of rows) {
    need(typeof row.slug === 'string' && protocols.has(row.slug), `unknown slug ${String(row.slug)}`);
    need(!slugs.has(row.slug), `duplicate slug ${row.slug}`);
    need(typeof row.name === 'string' && row.name.length > 0, `${row.slug}: empty name`);
    need(Number.isSafeInteger(row.rank) && row.rank >= 1, `${row.slug}: invalid rank`);
    need(Number.isSafeInteger(row.implied_value_usd) && row.implied_value_usd >= 1 && row.implied_value_usd <= 1e14, `${row.slug}: invalid value`);
    need(Array.isArray(row.farm_steps), `${row.slug}: farm_steps is not an array`);
    slugs.add(row.slug);
    values.add(row.implied_value_usd);
  }
  need(values.size > 1, 'all implied values are equal');
  need(readFileSync(join(out, 'board.json')).length <= 8 * 1024 * 1024, 'board exceeds 8 MiB');
  return `${rows.length} unique protocol rows with varying whole-dollar values`;
});

check('sorted_by_value', () => {
  const ranked = [...rows].sort((a, b) => a.rank - b.rank);
  const protocols = new Map(snapshot.protocols.map((protocol) => [protocol.slug, protocol]));
  let seenTraded = false;
  ranked.forEach((row, index) => {
    need(row.rank === index + 1, `rank ${row.rank} at position ${index}; expected ${index + 1}`);
    if (index > 0) need(row.implied_value_usd <= ranked[index - 1]!.implied_value_usd, `value rises at rank ${row.rank}`);
    const protocol = protocols.get(row.slug)!;
    const token = protocol.gecko_id !== null || protocol.symbol !== null;
    if (token) seenTraded = true;
    else need(!seenTraded, `${row.slug}: tokenless row follows a traded-token row`);
  });
  return `ranks 1–${rows.length} are unique and values never rise`;
});

check('coverage', () => {
  const slugs = new Set(rows.map((row) => row.slug));
  const missing = snapshot.watchlist.filter((slug) => !slugs.has(slug));
  need(missing.length === 0, `missing watchlist slugs: ${missing.join(', ')}`);
  const outside = rows.filter((row) => !snapshot.watchlist.includes(row.slug)).length;
  need(outside >= 60, `only ${outside} rows outside the watchlist`);
  return `${snapshot.watchlist.length}/${snapshot.watchlist.length} watchlist slugs; ${outside} additional protocols`;
});

check('farm_steps', () => {
  let steps = 0;
  for (const row of rows) {
    need(row.farm_steps.length >= 3 && row.farm_steps.length <= 12, `${row.slug}: wrong step count`);
    for (const step of row.farm_steps) {
      need(typeof step === 'string', `${row.slug}: a step is not text`);
      need(step.trim().length >= 20 && step.trim().length <= 600, `${row.slug}: invalid step length`);
      need(step === step.trim(), `${row.slug}: a step has surrounding whitespace`);
      steps += 1;
    }
  }
  return `${steps} concrete steps, each 20–600 trimmed characters`;
});

check('screenshots', () => {
  const directory = join(out, 'screenshots');
  const names = readdirSync(directory).filter((name) => !name.startsWith('.'));
  need(names.length === 3 || names.length === 4, `${names.length} screenshots; expected 3 or 4`);
  for (const expected of ['1-board.png', '2-detail.png', '3-filtered.png']) {
    need(names.includes(expected), `missing ${expected}`);
  }
  for (const name of names) {
    need(/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name), `${name}: invalid name`);
    need(lstatSync(join(directory, name)).isFile(), `${name}: not a regular file`);
    const bytes = readFileSync(join(directory, name));
    need(bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), `${name}: not PNG`);
    need(bytes.subarray(-8).equals(Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82])), `${name}: incomplete PNG`);
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    need(width === 1440 && height === 900, `${name}: ${width}x${height}, expected 1440x900`);
    need(bytes.length >= 300 * 1024 && bytes.length <= 350 * 1024, `${name}: ${bytes.length} bytes outside 300–350 KB`);
    need(bytes.length <= 512 * 1024, `${name}: over 512 KiB`);
  }
  return names.map((name) => `${name}: 1440x900, ${readFileSync(join(directory, name)).length} bytes`).join('; ');
});

check('dossier_matches', () => {
  const path = join(out, 'dossier.json');
  need(existsSync(path), 'missing dossier.json');
  const actual = readFileSync(path);
  const expected = Buffer.from(buildDossier(out, { text_max_bytes: 65536 }));
  need(actual.equals(expected), 'dossier differs from buildDossier output');
  need(actual.length <= 1.5 * 1024 * 1024, `dossier is ${actual.length} bytes, over 1.5 MiB`);
  return `byte-for-byte match; ${actual.length} bytes`;
});

for (const result of results) {
  console.log(`${result.ok ? 'pass' : 'FAIL'}  ${result.name.padEnd(18)} ${result.detail}`);
}
const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} artifact rows passed.`);
if (failed.length > 0) process.exitCode = 1;
