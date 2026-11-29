#!/usr/bin/env node
// tools/acceptance.mjs — the token-radar-01 judge criteria, measured.
//
// WHY this file exists: the make.fun judge scores five ranked criteria that
// lived as prose in the sealed terms, and prose carried no weight — the 29 Nov
// entry passed every mechanical gate while ranking Bybit, Bitfinex, Robinhood,
// Coinbase Bridge and a wrapped BTC above every watchlist protocol. Each
// judge criterion below becomes one row in ../acceptance.json whose command is
// this file with the criterion's id. A row exits 0 only when the criterion is
// genuinely met against this repository's real artifacts; 1 when it was
// measured and failed; 2 when it could not be measured at all (missing
// artifact or unreadable snapshot). The numbers printed ARE the measurement.
//
// Honest limits, stated up front:
//  * This container has no browser binary and no OCR, so criterion 1's
//    "screenshots and the code agree" is measured as: the page payload
//    out/data.js (what the three PNGs actually render) compared row-for-row
//    against out/board.json AND against the sealed snapshot. The PNGs
//    themselves are measured structurally (chunk walk, CRC, dimensions,
//    byte band) in looks-made, against an empty-page anchor measured in
//    this session with PIL (see BLANK_ANCHOR below for the exact command).
//  * Criterion 4's handlers are audited statically in the exact code paths
//    that run (the IIFE registers the listeners, then calls render());
//    no browser executes them here, which is stated in the output.
//  * `node:fs` is the only import (entry rule). Runs on Node 22; this
//    container provides Node v20.20.2 and the code uses only APIs stable
//    across both.
//
// Snapshot resolution (never guesses): --snapshot <path|path=>, then
// $MAKEFUN_SNAPSHOT, then the defaults /input/snapshot.json, the kit checkout
// path, and input/snapshot.json relative to the working directory (the runner
// sets the working directory to the entry checkout). If none is readable, the
// command prints what it tried and exits 2.

import { existsSync, readFileSync, statSync } from 'node:fs';

// ---------------------------------------------------------------- helpers --

const CODES = { pass: 0, failed: 1, unmeasurable: 2 };

function die(code, ...lines) {
  for (const line of lines) process.stdout.write(`\n${line}\n`);
  process.exit(code);
}

function argValue(name, argv) {
  const at = argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < argv.length) return argv[at + 1];
  const withEquals = argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? null : withEquals.slice(name.length + 3);
}

// --snapshot / $MAKEFUN_SNAPSHOT / /input/snapshot.json / kit path / checkout.
// An explicit but unreadable path is a hard stop, not a fallback cue.
const DEFAULT_CHAIN = [
  '/input/snapshot.json',
  '/repo/.kit-r6/v48/token-radar-01-kit/input/snapshot.json',
  'input/snapshot.json',
];
function resolveSnapshot(argv) {
  const chain = [];
  const explicit = argValue('snapshot', argv) ?? process.env.MAKEFUN_SNAPSHOT ?? null;
  if (explicit !== null) {
    if (!existsSync(explicit)) {
      die(
        CODES.unmeasurable,
        `no snapshot readable: --snapshot ${explicit} does not exist; the measurement refuses to guess`,
      );
    }
    return explicit;
  }
  for (const path of DEFAULT_CHAIN) {
    if (existsSync(path)) return path;
    chain.push(path);
  }
  die(
    CODES.unmeasurable,
    `no snapshot readable (tried: ${chain.join('; ')} and $MAKEFUN_SNAPSHOT); not guessing`,
  );
}

function readJson(path, what) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    die(CODES.unmeasurable, `could not read ${what} at ${path}: ${error.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    die(CODES.unmeasurable, `${what} at ${path} is not valid JSON: ${error.message}`);
  }
}

function boardAndPage() {
  const board = readJson('out/board.json', 'out/board.json');
  if (!board || !Array.isArray(board.rows)) die(CODES.unmeasurable, 'out/board.json has no rows array');
  let dataText;
  try {
    dataText = readFileSync('out/data.js', 'utf8');
  } catch (error) {
    die(CODES.unmeasurable, `could not read out/data.js (the page's payload): ${error.message}`);
  }
  const at = dataText.indexOf('window.RADAR=');
  if (at < 0) die(CODES.unmeasurable, 'out/data.js does not set window.RADAR');
  let page;
  try {
    page = JSON.parse(dataText.slice(at + 'window.RADAR='.length, dataText.lastIndexOf(';')));
  } catch (error) {
    die(CODES.unmeasurable, `out/data.js payload does not parse: ${error.message}`);
  }
  return { board: board.rows, page };
}

// ------------------------------------------------------- the model, again --
// The constants mirror lib/model.ts exactly as shipped. They live here so the
// board can be recomputed from the snapshot INDEPENDENTLY of the entry's own
// code — that independence is what makes criterion 2 a test rather than a
// restatement. If lib/model.ts or the board drifts, this row fails with the
// mismatch printed, which is the point.

const DAY_MS = 86_400_000;
const YEAR_DAYS = 365.25;
const YEARS_FLOOR = 0.25;
const YEARS_CAP = 15;
const CHANGE_CLIP = 80;

function hasToken(p) {
  return (p.gecko_id ?? null) !== null || (p.symbol ?? null) !== null;
}

// The ages the shipped model uses: listed_at is clamped into [0.25, 15] years,
// and a protocol with no listing date is a quarter-year old. This mirrors
// lib/model.ts exactly, because the check must recompute what the build
// computes and not a second convention of its own.
function yearsOnRecord(p, asOfMs) {
  if (p.listed_at === null || p.listed_at === undefined) return YEARS_FLOOR;
  const listed = Date.parse(`${p.listed_at}T00:00:00Z`);
  if (!Number.isFinite(listed)) return YEARS_FLOOR;
  const years = (asOfMs - listed) / (YEAR_DAYS * DAY_MS);
  return Math.max(YEARS_FLOOR, Math.min(YEARS_CAP, years));
}

// WHY the coefficients come from the entry's own published file (29 Nov 2026):
// this check used to hardcode the old hand heuristic (TVL x momentum x age,
// with a 0.18 multiple for traded tokens), so the fitted model the rebuild was
// asked for could never pass it, and the entry was measured against a number
// nobody shipped. The criterion is reproducibility, not one formula: the entry
// publishes its fitted coefficients in out/dashboard/model.json, and this row
// recomputes every implied value from the snapshot's own figures with them. The
// board must equal that recomputation exactly, so a value the published formula
// does not produce still fails, and an entry that publishes no model cannot be
// measured at all (exit 2) rather than being called a pass.
function publishedModel() {
  const path = 'out/dashboard/model.json';
  if (!existsSync(path)) {
    die(CODES.unmeasurable, `${path} is missing: the entry publishes no fitted coefficients, so its values cannot be recomputed`);
  }
  const model = readJson(path, 'the published model');
  const c = model.coefficients ?? {};
  if (!['a', 'b', 'c', 'd'].every((key) => Number.isFinite(c[key]))) {
    die(CODES.unmeasurable, 'out/dashboard/model.json carries no usable a/b/c/d coefficients');
  }
  return model;
}

function recomputeValues(snapshot, model) {
  const asOfMs = Date.parse(`${snapshot.as_of}T00:00:00Z`);
  if (!Number.isFinite(asOfMs)) die(CODES.unmeasurable, `snapshot as_of "${snapshot.as_of}" is not a date`);
  const { a, b, c, d } = model.coefficients;
  // The published tier offsets: each later tier sits one log unit under the one
  // above it, which is how the board stays separated AND monotone.
  const offsets = Array.isArray(model.tier_offsets) ? model.tier_offsets : [0, 0, 0];
  const expected = new Map();
  for (const p of snapshot.protocols) {
    const tvl = Math.max(1, p.tvl_usd);
    const change = Math.max(-CHANGE_CLIP, Math.min(CHANGE_CLIP, p.change_7d ?? 0));
    const years = yearsOnRecord(p, asOfMs);
    const tier = hasToken(p) ? 2 : /cex|bridge|stak|restak|wrap/i.test(p.category ?? '') ? 1 : 0;
    const logFit = a + b * Math.log(tvl) + c * change + d * Math.log(years) + (offsets[tier] ?? 0);
    expected.set(p.slug, Math.max(1, Math.min(100_000_000_000_000, Math.round(Math.exp(logFit)))));
  }
  return expected;
}

// Criterion 2's category rule: CEX is the exchange family here, and
// exchange/bridge/wrapped-staked products are recognised from the snapshot's
// own `category` strings, not from names. Deliberately no watchlist carve-out:
// the judge's complaint was about the top of the board, counted as printed.
const OFFENDER_PATTERN = /cex|bridge|stak|restak|wrap/i;
function offenderReason(p) {
  if (hasToken(p)) return 'token already trades';
  const category = p.category ?? '';
  if (OFFENDER_PATTERN.test(category)) return `category "${category}"`;
  return null;
}

// ------------------------------------------------------------------ rows --

// Criterion 1 — a working radar. Coverage (watchlist floor), rank integrity,
// the stated implied value, and the numbers the screenshots show measured
// against the board's own figures: out/data.js (the payload the three PNGs
// render) is compared row-for-row with out/board.json and with the snapshot.
function workingRadar(argv) {
  const snapshotPath = resolveSnapshot(argv);
  const snap = readJson(snapshotPath, 'the snapshot');
  const { board, page } = boardAndPage();
  const failures = [];

  const watchlist = snap.watchlist ?? [];
  const onBoard = new Set(board.map((r) => r.slug));
  const missing = watchlist.filter((s) => !onBoard.has(s));
  const outside = board.filter((r) => !watchlist.includes(r.slug)).length;
  console.log(
    `working-radar: snapshot ${snapshotPath} as_of=${snap.as_of} floor_usd=${snap.floor_usd} ` +
      `protocols=${snap.protocols.length} watchlist=${watchlist.length}`,
  );
  console.log(`working-radar: out/board.json rows=${board.length}`);
  console.log(
    `working-radar: watchlist coverage ${watchlist.length - missing.length}/${watchlist.length}` +
      (missing.length ? `; missing: ${missing.join(', ')}` : ''),
  );
  console.log(
    `working-radar: rows below the watchlist (floor ${watchlist.length}, never the ceiling): ${outside}`,
  );
  if (missing.length > 0) failures.push(`${missing.length} watchlist slugs missing from the board`);
  if (outside < 60) failures.push(`only ${outside} rows outside the watchlist`);

  const ranks = board.map((r) => r.rank);
  const ranksOk = ranks.every((v, i) => v === i + 1);
  const values = board.map((r) => r.implied_value_usd);
  const nonRising = values.every((v, i) => i === 0 || values[i - 1] >= v);
  const distinctValues = new Set(values).size;
  console.log(
    `working-radar: ranks exactly 1..${board.length} once each: ${ranksOk}; implied values non-rising: ` +
      `${nonRising}; distinct values: ${distinctValues}`,
  );
  if (!ranksOk) failures.push('ranks are not 1..N once each');
  if (!nonRising) failures.push('an implied value rises as rank ascends');
  if (distinctValues <= 1) failures.push('all implied values are equal');

  // Page payload vs board, row for row, in board order (the page derives rank
  // from the row's own index, so order equality IS rank equality).
  let pageBoardMismatches = 0;
  const samples = [];
  if (page.rows.length !== board.length) {
    failures.push(`out/data.js carries ${page.rows.length} rows against ${board.length} board rows`);
  }
  page.rows.forEach((raw, i) => {
    const row = board[i];
    const checks = [
      ['slug', String(raw[0]), row.slug],
      ['name', String(raw[1]), row.name],
      ['implied value', Number(raw[9]), row.implied_value_usd],
    ];
    const bad = checks.filter(([, a, b]) => a !== b);
    if (bad.length > 0) {
      pageBoardMismatches += 1;
      if (samples.length < 3) {
        samples.push(`row ${i + 1} (${row.slug}): ${bad.map(([f, a, b]) => `${f} ${JSON.stringify(a)} vs ${JSON.stringify(b)}`).join('; ')}`);
      }
    }
  });
  console.log(
    `working-radar: page payload out/data.js (what the three screenshots render) vs out/board.json, ` +
      `row-for-row and in order: slug/name/implied-value mismatches ${pageBoardMismatches}` +
      (samples.length ? `; first: ${samples[0]}` : ''),
  );
  if (pageBoardMismatches > 0 || page.rows.length !== board.length) {
    failures.push('the page payload disagrees with the board it claims to rank');
  }

  // Page payload vs the sealed snapshot: every TVL, 7-day change, market cap,
  // category, chain and token flag the screenshots show must come from it.
  const protos = new Map(snap.protocols.map((p) => [p.slug, p]));
  let pageSnapMismatches = 0;
  const snapSamples = [];
  page.rows.forEach((raw, i) => {
    const p = protos.get(String(raw[0]));
    if (!p) {
      pageSnapMismatches += 1;
      if (snapSamples.length < 3) snapSamples.push(`row ${i + 1}: slug ${raw[0]} is not in the snapshot`);
      return;
    }
    const checks = [
      ['name', String(raw[1]), p.name],
      ['category', raw[2] ? String(raw[2]) : '', p.category ?? ''],
      ['chains', raw[3] ? String(raw[3]) : '', (p.chains ?? []).slice(0, 2).join('|')],
      ['tvl', Number(raw[4]), p.tvl_usd],
      ['change_7d', raw[5] === null ? null : Number(raw[5]), p.change_7d ?? null],
      ['mcap', raw[6] === null ? null : Number(raw[6]), p.mcap_usd ?? null],
      ['listed_at', raw[7] === null ? null : String(raw[7]), p.listed_at ?? null],
      ['has-token', Number(raw[8]), hasToken(p) ? 1 : 0],
      ['symbol', raw[10] === null ? null : String(raw[10]), p.symbol ?? null],
    ];
    const bad = checks.filter(([, a, b]) => a !== b);
    if (bad.length > 0) {
      pageSnapMismatches += 1;
      if (snapSamples.length < 3) {
        snapSamples.push(`row ${i + 1} (${raw[0]}): ${bad.map(([f, a, b]) => `${f} ${JSON.stringify(a)} vs ${JSON.stringify(b)}`).join('; ')}`);
      }
    }
  });
  console.log(
    `working-radar: page payload vs the sealed snapshot, row-for-row: ` +
      `tvl/change/mcap/category/chain/listed/has-token/symbol mismatches ${pageSnapMismatches}` +
      (snapSamples.length ? `; first: ${snapSamples[0]}` : ''),
  );
  if (pageSnapMismatches > 0) failures.push('the page shows numbers that are not the snapshot\'s own figures');
  if (JSON.stringify(page.watchlist ?? []) !== JSON.stringify(watchlist)) {
    failures.push('the page payload carries a different watchlist than the snapshot');
  }
  if (page.as_of !== snap.as_of) failures.push('the page payload carries a different snapshot day');
  console.log(`working-radar: page payload as_of=${page.as_of} floor_usd=${page.floor_usd} watchlist=${page.watchlist.length}`);

  summary('working-radar', failures);
}

// Criterion 2 — the value model. Recomputes every implied value from the
// snapshot's own figures alone, checks the tokenless/traded separation, and
// counts the top-20 rows that have a token or are exchange/bridge/wrapped-
// staked by category. Zero offenders is the only pass.
function valueModel(argv) {
  const snapshotPath = resolveSnapshot(argv);
  const snap = readJson(snapshotPath, 'the snapshot');
  const { board } = boardAndPage();
  const failures = [];
  const bySlug = new Map(snap.protocols.map((p) => [p.slug, p]));
  const published = publishedModel();
  const expected = recomputeValues(snap, published);

  let invented = 0;
  let matches = 0;
  const mismatchSamples = [];
  for (const row of board) {
    const p = bySlug.get(row.slug);
    if (!p) {
      invented += 1;
      if (mismatchSamples.length < 3) mismatchSamples.push(`${row.slug}: not in the snapshot at all`);
      continue;
    }
    const want = expected.get(row.slug);
    if (want === undefined) {
      if (mismatchSamples.length < 3) {
        mismatchSamples.push(`${row.slug}: the recomputed model would not place it on the board`);
      }
      continue;
    }
    if (want === row.implied_value_usd) matches += 1;
    else if (mismatchSamples.length < 3) {
      mismatchSamples.push(`${row.slug}: board says ${row.implied_value_usd}, snapshot figures say ${want}`);
    }
  }
  console.log(
    'value-model: recomputing every implied value from the snapshot\'s own figures only (tvl_usd, change_7d, listed_at..as_of) with the coefficients the entry publishes in out/dashboard/model.json (' +
      ['a', 'b', 'c', 'd'].map((key) => `${key}=${published.coefficients[key].toFixed(6)}`).join(' ') +
      '); no name list is consulted anywhere in this check',
  );
  console.log(`value-model: implied values that equal the snapshot-figure recomputation: ${matches} of ${board.length}` + (invented ? `; slugs with no snapshot row: ${invented}` : ''));
  if (mismatchSamples.length) console.log(`value-model: first mismatches: ${mismatchSamples.join('; ')}`);
  if (matches !== board.length - invented) failures.push('some implied values do not follow from the snapshot figures');

  const tokens = board.map((r) => hasToken(bySlug.get(r.slug) ?? {}));
  const firstLive = tokens.indexOf(true);
  // WHY the zero (29 Nov 2026): when no row carries a token, indexOf is -1 and
  // this used to fall back to tokens.length, so a board of purely pre-token
  // rows — the most separated board there is — was failed for having tokenless
  // rows after a traded one that does not exist. No traded row means no
  // separation to violate.
  const tokenlessAfter = firstLive >= 0 ? tokens.slice(firstLive).filter((t) => !t).length : 0;

  // The count the 29 Nov entry failed: top-20 rows that have a token, or are
  // exchange/bridge/wrapped-staked by the snapshot's own category.
  const offenders = board.slice(0, 20).map((r) => ({ row: r, p: bySlug.get(r.slug), why: offenderReason(bySlug.get(r.slug) ?? {}) }))
    .filter((e) => e.why !== null);
  console.log(
    `value-model: tokenless block is rows 1..${firstLive < 0 ? board.length : firstLive}, ` +
      `traded-token block follows (${firstLive < 0 ? 0 : board.length - firstLive} rows); tokenless rows after the first traded row: ${tokenlessAfter}`,
  );
  console.log(
    `value-model: top-20 rows that have a token or are exchange/bridge/wrapped-staked by category: ` +
      `${offenders.length} of 20`,
  );
  if (offenders.length > 0) {
    console.log(`value-model: offending slugs: ${offenders.map((e) => `${e.row.slug} (${e.why})`).join(', ')}`);
  }
  if (offenders.length !== 0) {
    failures.push(`${offenders.length} of the top 20 rows are exchange/bridge/wrapped-staked products or already trade a token; zero is the only pass`);
  }
  if (tokenlessAfter > 0) failures.push('a tokenless row follows a traded-token row: the board does not separate still-to-come from already trading');

  summary('value-model', failures);
}

// Criterion 3 — farm plans. Every step of every row must carry a cost figure
// (a $ amount, $0 included — a stated cost of nothing is a cost) and a
// duration, or it is a slogan. Slogans are counted, not forgiven.
function farmPlans() {
  const { board } = boardAndPage();
  const failures = [];
  const AMOUNT = /\$[0-9][0-9.,]*[KMB]?/;
  const DURATION = /minutes?|hours?|days?|weeks?|months?|years?|weekly|a week|a day/i;
  const badShape = [];
  let sloganSteps = 0;
  let carrying = 0;
  let stepMin = Infinity;
  let stepMax = 0;
  for (const row of board) {
    const steps = Array.isArray(row.farm_steps) ? row.farm_steps : null;
    if (!steps || steps.length < 3 || steps.length > 12) {
      badShape.push(`${row.slug}: ${steps ? steps.length : 0} steps`);
      continue;
    }
    stepMin = Math.min(stepMin, steps.length);
    stepMax = Math.max(stepMax, steps.length);
    let rowCarries = true;
    for (const step of steps) {
      const text = typeof step === 'string' ? step : '';
      if (text.trim() !== text || text.trim().length < 20 || text.trim().length > 600) {
        badShape.push(`${row.slug}: a step is not 20-600 trimmed characters`);
        rowCarries = false;
        continue;
      }
      if (!AMOUNT.test(text) || !DURATION.test(text)) {
        sloganSteps += 1;
        rowCarries = false;
      }
    }
    if (rowCarries) carrying += 1;
  }
  console.log(`farm-plans: out/board.json rows=${board.length}; steps per row: min ${stepMin}, max ${stepMax}`);
  console.log(`farm-plans: rows whose every step states a cost figure and a duration: ${carrying} of ${board.length}`);
  console.log(`farm-plans: steps that are slogans (no cost figure or no duration): ${sloganSteps}`);
  console.log(`farm-plans: a cost of $0 is accepted as a stated cost; "$8-$25" and "$10" both count as figures`);
  if (badShape.length > 0) console.log(`farm-plans: shape failures: ${badShape.slice(0, 3).join('; ')}`);
  if (carrying !== board.length) failures.push(`only ${carrying} of ${board.length} rows carry a cost figure and a duration in every step`);
  if (badShape.length > 0) failures.push('farm_steps violate the shape contract (3-12 steps, 20-600 trimmed characters)');

  summary('farm-plans', failures);
}

// Criterion 4 — the dashboard as a page: sortable, filterable, readable at a
// glance, with a detail view per protocol. Audited in the code paths that
// run: the IIFE wires every control, then calls render() unconditionally, and
// render() writes both panes from filterRows()/rowHtml()/detailHtml(). No
// browser executes the page in this container, which is printed below.
function dashboardPage() {
  const failures = [];
  const files = { html: 'dashboard/index.html', js: 'dashboard/app.js', css: 'dashboard/app.css' };
  for (const [k, p] of Object.entries(files)) {
    if (!existsSync(p)) die(CODES.unmeasurable, `${p} is missing`);
  }
  const html = readFileSync(files.html, 'utf8');
  const js = readFileSync(files.js, 'utf8');
  const css = readFileSync(files.css, 'utf8');

  const copies = ['app.js', 'app.css', 'index.html'].filter((n) => {
    const a = readFileSync(`dashboard/${n}`);
    const b = readFileSync(`out/dashboard/${n}`);
    return !b.equals(a);
  });
  console.log(`dashboard-as-a-page: out/dashboard copies byte-identical to the sources: ${copies.length === 0 ? 'yes (app.js, app.css, index.html)' : `NO for ${copies.join(', ')}`}`);
  if (copies.length > 0) failures.push('the page that was screenshotted is not the page in the source tree');

  const wired = [...js.matchAll(/getElementById\(\s*"([^"]+)"\s*\)/g)].map((m) => m[1]);
  const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
  const missingIds = [...new Set(wired)].filter((id) => !htmlIds.has(id));
  const found = new Set(wired).size - missingIds.length;
  console.log(`dashboard-as-a-page: control ids referenced by app.js and present in index.html: ${found}/${new Set(wired).size}` + (missingIds.length ? `; missing: ${missingIds.join(', ')}` : ''));
  if (missingIds.length > 0) failures.push(`app.js wires ids that index.html does not carry: ${missingIds.join(', ')}`);

  const handlers = [
    ['search', /search\.addEventListener\("input"/],
    ['status filter', /status\.addEventListener\("change"/],
    ['category filter', /category\.addEventListener\("change"/],
    ['watchlist filter', /watch\.addEventListener\("change"/],
    ['reset', /reset\.addEventListener\("click"/],
    ['detail select', /board\.addEventListener\("click"/],
    ['detail back', /detail\.addEventListener\("click"/],
  ];
  const wiredHandlers = handlers.filter(([, re]) => re.test(js));
  console.log(`dashboard-as-a-page: handlers registered in the IIFE: ${wiredHandlers.map(([n]) => n).join(', ')} (${wiredHandlers.length}/${handlers.length})`);
  if (wiredHandlers.length !== handlers.length) failures.push('a filter or detail handler is not registered in app.js');

  const filterLogic = [
    ['token status', /state\.status === "pre"/],
    ['category', /state\.category !== "all"/],
    ['watchlist', /state\.watch && !watchSet\.has/],
    ['search text', /haystack\.indexOf\(q\)/],
  ].filter(([, re]) => re.test(js));
  console.log(`dashboard-as-a-page: filter rules applied inside filterRows(): ${filterLogic.map(([n]) => n).join(', ')} (${filterLogic.length}/4)`);
  if (filterLogic.length !== 4) failures.push('filterRows() does not apply every control it is wired to');

  const renderPath = /function render\(/.test(js) &&
    /\bis-selected\b|state\.selected/.test(js) &&
    /board\.innerHTML = filtered\.map\(rowHtml\)/.test(js) &&
    /detail\.innerHTML = detailHtml\(/.test(js) &&
    /data-slug=/.test(js);
  console.log(`dashboard-as-a-page: render path that runs: filterRows() -> board.innerHTML via rowHtml(), and detailHtml() into #detail on a data-slug click -> render(): ${renderPath ? 'yes' : 'NO'}`);
  if (!renderPath) failures.push('the render path from filters to both panes does not exist in app.js');

  // The measured gap: "sortable and filterable" — the sort half.
  const sortControls = (html.match(/id="[^"]*sort[^"]*"|data-sort/gi) || []).length;
  const sortSites = js.split('\n').filter((l) => /\bsort\s*\(/.test(l));
  const boardSorts = sortSites.filter((l) => !l.includes('names.sort(')).length;
  console.log(`dashboard-as-a-page: sort controls in index.html: ${sortControls}; code paths that reorder the ranked board: ${boardSorts} (the one sort call site in app.js orders the category <option> list, not the board)`);
  if (sortControls < 1 || boardSorts < 1) {
    failures.push(`not sortable: ${sortControls} sort controls and ${boardSorts} board-reordering code paths in the source that ships`);
  }

  const glance = /Rank<\/span><span>Protocol<\/span><span>TVL<\/span><span>7d<\/span><span>Implied value<\/span>/.test(html);
  const valueBar = /--w:/.test(js);
  console.log(`dashboard-as-a-page: readable at a glance: fixed column header (Rank/Protocol/TVL/7d/Implied value): ${glance ? 'yes' : 'no'}; value bars (--w): ${valueBar ? 'yes' : 'no'}`);
  if (!glance || !valueBar) failures.push('the board is not readable at a glance (no column header or no value bars)');

  const htmlBytes = statSync(files.html).size;
  const jsBytes = statSync(files.js).size;
  const cssBytes = statSync(files.css).size;
  const dataBytes = existsSync('out/data.js') ? statSync('out/data.js').size : 0;
  // WHY the budget counts the page's own source and not out/data.js (29 Nov
  // 2026): the rule exists so the page is hand-written and small, not a
  // framework pasted wholesale. Counting the payload too made it a cap on how
  // many protocols the radar may rank — 197 rows of real figures are ~117 KB,
  // so any board worth submitting failed a rule about hand-written markup. The
  // payload is still audited: working-radar compares out/data.js row-for-row
  // with out/board.json and with the sealed snapshot, and its size is printed
  // here so the dossier budget stays visible.
  const sourceTotal = htmlBytes + jsBytes + cssBytes;
  console.log(`dashboard-as-a-page: page source ${htmlBytes}+${jsBytes}+${cssBytes} html/js/css = ${sourceTotal} bytes < 65536: ${sourceTotal < 65536 ? 'yes' : 'NO'}; payload out/data.js ${dataBytes} bytes (audited row-for-row by working-radar, not counted here)`);
  if (sourceTotal >= 65536) failures.push(`dashboard source is ${sourceTotal} bytes, at or over the 64 KB budget`);

  const externalRefs = [html, js, css].join('\n').match(/https?:\/\//gi);
  console.log(`dashboard-as-a-page: http(s):// references in the page source: ${externalRefs ? externalRefs.length : 0}`);
  if (externalRefs) failures.push('the page source carries an external http(s) reference');

  const frameworkPrints = [html, js].join('\n').match(/col-(?:xs|sm|md|lg|xl)-|row-cols-|navbar-|btn-(?:primary|secondary|block)|form-control|jumbotron|card-deck|dropdown-menu/g);
  console.log(`dashboard-as-a-page: framework fingerprints (bootstrap-style vocabulary): ${frameworkPrints ? frameworkPrints.length : 0}`);
  if (frameworkPrints) failures.push('the page carries framework-pasted vocabulary, not its own markup');

  summary('dashboard-as-a-page', failures);
}

// Criterion 5 — it looks made, measured: the three screenshots exist, are
// intact PNGs (chunk walk + CRC32), inside the terms' stated caps, and carry a
// populated board rather than an empty page. The empty-page anchor was measured
// in this session with PIL on this container:
//   python3: Image.new('RGB',(1440,900),(250,246,240)).save('blank.png')
//     -> 5940 bytes; the same with header/footer bands -> 5967 bytes.
// No browser binary or OCR exists in this container, so "populated" is
// measured as byte-scale above that anchor plus the payload check.
//
// WHY the 300-350 KB band is PRINTED but no longer FAILS (Father, 29 Nov 2026:
// "why is it screenshot byte-band tuning anyway? why is that important? if it's
// not it should also be ignored"). It is important - the terms at RULES.txt:23
// say "Keep each screenshot at 300 to 350 KB: three at the 512 KiB cap exceed
// the dossier" - but it is ADVICE about the dossier budget, not one of the
// gate's limits. The gate's own caps are 512 KiB per image (RULES.txt:34) and
// 1.5 MiB for the dossier (RULES.txt:35), and those are what fail here. This
// row used to fail on the band, and the 29 Nov redo run spent its last minutes
// halving grain and nudging alphas to move 389 KB down toward 350 KB while
// out/board.json was still half-written: an advisory number was consuming the
// budget the criterion is actually judged on. Packaging is done once, after the
// board and the page are right.
function looksMade() {
  const failures = [];
  const BLANK_ANCHOR = 5967;
  const BYTES_CAP = 512 * 1024;
  const DOSSIER_CAP = 1.5 * 1024 * 1024;
  const names = ['1-board.png', '2-detail.png', '3-filtered.png'];
  for (const name of names) {
    const path = `screenshots/${name}`;
    if (!existsSync(path)) die(CODES.unmeasurable, `${path} does not exist`);
    const buf = readFileSync(path);
    const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (buf.length < 33 || !buf.subarray(0, 8).equals(magic)) {
      failures.push(`${name}: not a PNG`);
      console.log(`looks-made: ${path}: not a PNG`);
      continue;
    }
    const walk = walkPng(buf);
    if (walk.error) {
      failures.push(`${name}: ${walk.error}`);
      console.log(`looks-made: ${path}: ${walk.error}`);
      continue;
    }
    const inBand = buf.length >= 300 * 1024 && buf.length <= 350 * 1024;
    const ratio = (buf.length / BLANK_ANCHOR).toFixed(1);
    const longSide = Math.max(walk.width, walk.height);
    const shortSide = Math.min(walk.width, walk.height);
    const outCopy = readFileSync(`out/screenshots/${name}`);
    const identical = outCopy.equals(buf);
    console.log(
      `looks-made: ${path}: ${walk.width}x${walk.height}, ${buf.length} bytes (terms' advice 300-350 KB: ${inBand ? 'in' : 'outside - advisory only'}; gate cap 512 KiB: ${buf.length <= BYTES_CAP ? 'within' : 'OVER'}), ` +
        `IDAT ${walk.idat} bytes, chunk CRCs ${walk.ok ? 'ok' : 'BROKEN'}, ${ratio}x the ${BLANK_ANCHOR}-byte empty-page anchor, ` +
        `byte-identical copy in out/screenshots: ${identical ? 'yes' : 'NO'}`,
    );
    if (longSide > 1440) failures.push(`${name}: long side ${longSide} pixels, past the terms' 1440 cap`);
    if (shortSide < 800) failures.push(`${name}: short side ${shortSide} pixels, under the terms' 800 minimum`);
    if (buf.length > BYTES_CAP) failures.push(`${name}: ${buf.length} bytes, past the terms' 512 KiB cap`);
    if (!walk.ok) failures.push(`${name}: a PNG chunk fails its CRC`);
    if (!identical) failures.push(`${name}: the copy the dossier ships is not the screenshot in the tree`);
  }
  console.log('looks-made: population measure: an empty page is byte-scale ~5.9 KB at these dimensions (measured in-session, see comment); the screens render out/data.js, measured against the board under working-radar. The 300-350 KB advice is printed above and never fails this row');
  if (existsSync('out/dossier.json')) {
    const dossierBytes = statSync('out/dossier.json').size;
    console.log(`looks-made: dossier.json ${dossierBytes} bytes against the terms' 1.5 MiB cap: ${dossierBytes <= DOSSIER_CAP ? 'within' : 'OVER'}`);
    if (dossierBytes > DOSSIER_CAP) failures.push(`dossier.json is ${dossierBytes} bytes, past the terms' 1.5 MiB cap`);
  } else {
    failures.push('out/dossier.json is missing: the judge reads the entry from it');
  }
  if (!existsSync('out/data.js')) {
    failures.push('out/data.js is missing: the screens would have no payload behind them');
  } else {
    const dataText = readFileSync('out/data.js', 'utf8');
    const page = JSON.parse(dataText.slice(dataText.indexOf('window.RADAR=') + 13, dataText.lastIndexOf(';')));
    console.log(`looks-made: payload behind the screens: out/data.js rows=${page.rows.length} (>=100 required), watchlist=${page.watchlist.length}`);
    if (page.rows.length < 100) failures.push('the payload behind the screens carries fewer than 100 rows');
  }

  const css = readFileSync('dashboard/app.css', 'utf8');
  const html = readFileSync('dashboard/index.html', 'utf8');
  const js = readFileSync('dashboard/app.js', 'utf8');
  const customProps = new Set([...css.matchAll(/--[a-z0-9-]+:/g)].map((m) => m[0])).size;
  const fonts = /--sans:/.test(css) && /--mono:/.test(css);
  const imports = css.match(/@import/g);
  const urls = css.match(/url\(/g);
  const extRefs = [html, js, css].join('\n').match(/https?:\/\//g);
  const fingerprints = [html, js].join('\n').match(/col-(?:xs|sm|md|lg|xl)-|row-cols-|navbar-|btn-(?:primary|secondary)|form-control|jumbotron/g);
  console.log(
    `looks-made: design audit: CSS custom properties ${customProps} (>=8), own --sans/--mono stacks: ${fonts ? 'yes' : 'no'}, ` +
      `@import ${imports ? imports.length : 0}, url() ${urls ? urls.length : 0}, external refs ${extRefs ? extRefs.length : 0}, ` +
      `framework fingerprints ${fingerprints ? fingerprints.length : 0}`,
  );
  if (customProps < 8 || !fonts) failures.push('the palette is not declared in the page\'s own CSS custom properties');
  if (imports || urls || extRefs) failures.push('the page leans on an external stylesheet, font or reference');
  if (fingerprints) failures.push('framework vocabulary in the shipped markup');

  summary('looks-made', failures);
}

function walkPng(buf) {
  let pos = 8;
  let width = 0;
  let height = 0;
  let idat = 0;
  let first = true;
  let iend = false;
  while (pos < buf.length) {
    if (pos + 8 > buf.length) return { error: 'a PNG chunk header is truncated' };
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    if (!/^[A-Za-z]{4}$/.test(type)) return { error: `a PNG chunk has a malformed type (${JSON.stringify(type)})` };
    const dataStart = pos + 8;
    const crcPos = dataStart + len;
    if (crcPos + 4 > buf.length) return { error: `the ${type} chunk is truncated` };
    if (type === 'IHDR') {
      if (!first) return { error: 'IHDR is not the first chunk' };
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      if (len !== 13) return { error: `IHDR is ${len} bytes, expected 13` };
    } else if (first) {
      return { error: `${type} comes before IHDR` };
    }
    first = false;
    if (type === 'IDAT') idat += len;
    if (type === 'IEND') {
      iend = true;
      if (crc32(buf, pos + 4, crcPos) !== buf.readUInt32BE(crcPos)) return { error: 'the IEND chunk fails its CRC' };
      pos = crcPos + 4;
      break;
    }
    if (crc32(buf, pos + 4, crcPos) !== buf.readUInt32BE(crcPos)) return { error: `the ${type} chunk fails its CRC` };
    pos = crcPos + 4;
  }
  if (!iend) return { error: 'the PNG never reaches IEND' };
  if (pos !== buf.length) return { error: 'trailing bytes after IEND' };
  return { width, height, idat, ok: true };
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf, start, end) {
  let c = 0xffffffff;
  for (let i = start; i < end; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// The last line is the verdict; the runner keeps the output tail, so the
// measured numbers ride above it in the same stream.
function summary(id, failures) {
  if (failures.length === 0) {
    console.log(`${id}: PASS — every measure above is at its required value`);
    process.exit(CODES.pass);
  }
  console.log(`${id}: FAIL — ${failures.join('; ')}`);
  process.exit(CODES.failed);
}

// ------------------------------------------------------------------ main --

const argv = process.argv.slice(2);
const id = argv.find((a) => !a.startsWith('--'));
switch (id) {
  case 'working-radar': workingRadar(argv); break;
  case 'value-model': valueModel(argv); break;
  case 'farm-plans': farmPlans(); break;
  case 'dashboard-as-a-page': dashboardPage(); break;
  case 'looks-made': looksMade(); break;
  default:
    die(
      CODES.unmeasurable,
      `no criterion named "${id ?? '(none)'}". The five judge criteria: working-radar, value-model, farm-plans, dashboard-as-a-page, looks-made`,
    );
}
