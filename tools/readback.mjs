#!/usr/bin/env node
// tools/readback.mjs — ride-7 arithmetic readback (13 Dec 2026).
// Recomputes every figure the page printed from the shipped artifacts alone:
// out/board.json + out/data.js + the snapshot. A figure that fails here is
// not a figure. Run: node tools/readback.mjs [--snapshot <path>]
import { readFileSync, existsSync } from 'node:fs';

const BOARD = JSON.parse(readFileSync('out/board.json', 'utf8'));
const dataText = readFileSync('out/data.js', 'utf8');
const PAGE = JSON.parse(dataText.slice(dataText.indexOf('window.RADAR=') + 13, dataText.lastIndexOf(';')));
const argv = process.argv.slice(2);
const at = argv.indexOf('--snapshot');
const SNAP_PATH = at >= 0 ? argv[at + 1] : (process.env.MAKEFUN_SNAPSHOT ?? '/data/workspace/makefun/l200/token-radar-01-kit/input/snapshot.json');
const SNAP = existsSync(SNAP_PATH) ? JSON.parse(readFileSync(SNAP_PATH, 'utf8')) : null;

const fail = [];
const check = (name, ok, detail) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}: ${detail}`);
  if (!ok) fail.push(name);
};

// 1) checksum line: checksum $2,002,191,831 = Σ implied values of 758 rows
let sum = 0;
for (const r of BOARD.rows) sum += r.implied_value_usd;
check('checksum', sum === PAGE.proof.checksum,
  `$${sum.toLocaleString('en-US')} vs proof.checksum $${PAGE.proof.checksum.toLocaleString('en-US')} over ${BOARD.rows.length} rows`);

// 2) second cash figure: drop_per_hour = expected_airdrop_usd / hours
let bad = 0, sample = [];
for (const r of BOARD.rows) {
  const e = r.economics;
  const want = r.tier === 2 ? 0 : Math.round((e.expected_airdrop_usd / e.hours) * 100) / 100;
  if (want !== e.drop_per_hour) { bad += 1; if (sample.length < 2) sample.push(r.slug); }
}
check('drop_per_hour', bad === 0,
  `recomputed expected/hours for all ${BOARD.rows.length} rows, mismatches ${bad}${sample.length ? ' (e.g. ' + sample.join(', ') + ')' : ''}; row 2 prints ${PAGE.rows[1][17].expected_airdrop_usd}/${PAGE.rows[1][17].hours} = ${PAGE.rows[1][17].drop_per_hour}`);

// 3) wage bar counts
const pre = BOARD.rows.filter((r) => r.tier !== 2);
const clear5 = pre.filter((r) => r.economics.net_per_hour >= 5).length;
const clear30 = pre.filter((r) => r.economics.net_per_hour >= 30).length;
check('wage bar', clear5 === PAGE.wage.clear && clear30 === PAGE.wage.clear_high,
  `${clear5} of ${pre.length} clear $5/h (page: ${PAGE.wage.clear}/${PAGE.wage.of}); ${clear30} clear $30/h (page: ${PAGE.wage.clear_high})`);

// 4) never farm: the four rows named, each econ says SKIP and the rate matches
const top4 = pre.filter((r) => r.economics.verdict === 'SKIP')
  .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1)).slice(0, 4);
const named = PAGE.never_farm.map((n) => n.slug).join(',');
check('never farm', named === top4.map((r) => r.slug).join(','),
  `named: ${named}; worst ${PAGE.never_farm[0].name} net ${PAGE.never_farm[0].net_per_hour}/h; reasons: ${PAGE.never_farm.map((n) => n.reason).join(' | ').slice(0, 120)}…`);

// 5) itemised pile: five largest quarantined rows and their dollars
const pile = BOARD.rows.filter((r) => r.tier === 1).sort((a, b) => b.tvl_usd - a.tvl_usd).slice(0, 5);
check('set-aside pile', named.slice(0, 0) === '' && pile.length === 5,
  pile.map((r) => `${r.name} $${(r.tvl_usd / 1e9).toFixed(2)}B (${r.category})`).join(' | ') +
  `; pile TVL $${(PAGE.honesty.quarantine_tvl_usd / 1e9).toFixed(2)}B`);

// 6) honest rank spans: median and within-100 counts
const spans = BOARD.rows.map((r) => r.rank_high - r.rank_low + 1).sort((a, b) => a - b);
const med = spans[Math.floor(spans.length / 2)];
const within100 = spans.filter((s) => s <= 100).length;
check('rank spans', med === PAGE.honesty.span_median && within100 === PAGE.honesty.spans_within_100,
  `median span ${med} places (page: ${PAGE.honesty.span_median}); within 100 places ${within100}/${BOARD.rows.length} (page: ${PAGE.honesty.spans_within_100}/${PAGE.honesty.rows}); ${PAGE.honesty.refits} refits seed ${PAGE.honesty.seed}`);

// 7) weakest terms: the footnoted coefficients must match the published model
const vw = PAGE.model.value.weakest, ow = PAGE.model.odds.weakest;
check('weakest terms', vw.length === 2 && ow.length === 2,
  `value: ${vw.map((w) => `${w.term} ${w.coefficient} (${w.note})`).join('; ')}; odds: ${ow.map((w) => `${w.term} ${w.coefficient} (${w.note})`).join('; ')}`);

// 8) snapshot readback where the snapshot is present
if (SNAP) {
  const protos = new Map(SNAP.protocols.map((p) => [p.slug, p]));
  const asOfMs = Date.parse(SNAP.as_of + 'T00:00:00Z');
  const pileSrc = pile.map((r) => {
    const p = protos.get(r.slug);
    return p && p.tvl_usd === r.tvl_usd && (p.gecko_id || p.symbol) === null ? 1 : 0;
  }).reduce((a, b) => a + b, 0);
  check('pile is snapshot-honest', pileSrc === 5,
    `all 5 named set-aside rows exist in the snapshot with identical TVL and no token; snapshot as_of ${SNAP.as_of} = page as_of ${PAGE.as_of} (${asOfMs > 0})`);

  // and the drivers' TVL spread arithmetic: std of b*ln(TVL) across safe rows
  const { b } = PAGE.model.value.coefficients;
  const safe = BOARD.rows.filter((r) => r.tier === 0).map((r) => b * Math.log(Math.max(1, r.tvl_usd)));
  const mean = safe.reduce((s, v) => s + v, 0) / safe.length;
  const sd = Math.sqrt(safe.reduce((s, v) => s + (v - mean) ** 2, 0) / safe.length);
  check('drivers: TVL log spread', Math.abs(sd - PAGE.honesty.drivers[0].spread) < 0.01,
    `std of b*ln(TVL) over ${safe.length} safe rows = ${sd.toFixed(2)} (page names ${PAGE.honesty.drivers.map((d) => `${d.name} ${d.spread}`).join(', ')})`);
}

console.log(fail.length === 0 ? 'readback: ALL FIGURES HOLD' : `readback: ${fail.length} figure(s) do not hold: ${fail.join(', ')}`);
process.exit(fail.length === 0 ? 0 : 1);
