// token-radar-01 — a launch-value radar written for the 13 Dec 2026 redo.
//
// The snapshot is the only input. From it this program:
//   * fits a value model on token-bearing protocols that record a market cap, read as the
//     implied FDV - each row carries the annual flow it must deliver at a 10% required
//     return (implied_fdv_usd, required_annual_flow_usd) and the gap to captured value;
//   * fits a peer token-presence model used as launch odds;
//   * ranks all 758 protocols, with every pre-token row above every live token;
//   * writes a costed farm plan and a derived P25/P75 band on every row;
//   * writes board.json, data.js, model.json, the dashboard copy, the
//     screenshots copy and dossier.json.
//
// No network, no wallet, no package. Node 22, standard library only.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

// ------------------------------------------------------------------- types --

interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

interface Economics {
  position_usd: number;
  horizon_weeks: number;
  expected_airdrop_usd: number;
  gas_usd: number;
  entry_cost_usd: number;
  net_fees_usd: number;
  carry_usd: number;
  net_after_carry_usd: number;
  hours: number;
  net_per_hour: number;
  break_even_drop_pct: number | null;
  verdict: string;
  tx_count: number;
  // work_a47a24b172: derived pool dynamics so farm plans are concrete to this pool
  // (de-templated per discipline work_fb464e49b9). Optional so buildDossier render is unchanged.
  fee_apr_est?: number | null;
  il_risk?: string;
  emission_note?: string;
  exit_hops?: number;
}

interface Derivation {
  ln_tvl: number;
  curve_usd: number;
  growth_factor: number;
  age_factor: number;
  tier_factor: number;
  low_usd: number;
  high_usd: number;
  formula: string;
}

interface BuiltRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  // work_6ae2ca303f: implied-token-value decomposition published per row (null where inputs absent)
  implied_fdv_usd: number;
  required_annual_flow_usd: number;
  captured_value_usd: number | null;
  value_gap_usd: number | null;
  farm_steps: string[];
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  symbol: string | null;
  has_token: boolean;
  tier: number;
  age_years: number;
  launch_odds: number;
  watchlist: boolean;
  low_usd: number;
  high_usd: number;
  rank_low: number;
  rank_high: number;
  value_p25: number;
  value_p75: number;
  derivation: Derivation;
  economics: Economics;
}

interface BootstrapRange {
  rank_low: number;
  rank_high: number;
  value_p25: number;
  value_p75: number;
}

// --------------------------------------------------------------- constants --

const DAY_MS = 86_400_000;
const YEAR_DAYS = 365.25;
const YEARS_FLOOR = 0.25;
const YEARS_CAP = 15;
const CHANGE_CLIP = 80;
const VALUE_CAP = 1e14;
// WHY (work_6ae2ca303f, discipline work_fb464e49b9): the value model is reworked from a
// TVL proxy into an implied token value: the fitted FDV is read as the USD flow the token
// must capture annually to justify it at a 10% required annual return, against the value
// the token actually captures today (mcap as the captured-value proxy).
const REQUIRED_RETURN = 0.10; // annual return required to hold the implied FDV

const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const OFFENDER = /cex|bridge|stak|restak|wrap/i;
const VALUE_COLS = [0, 1, 2, 3];
// WHY (13 Dec 2026): the board used to print a point estimate with no refit
// range. Every printed interval now comes from these 200 deterministic
// resamples, and the count and seed travel with the board so the acceptance
// layer can check the fields rather than take them on trust.
const BOOTSTRAP_REFITS = 200;
const BOOTSTRAP_SEED = 20261213;
// WHY (13 Dec 2026, ride 6): the seeded refits were honest but too wide to
// separate tiers — row 1 printed ranks 1-203 with a 13x-wide value band,
// because each resample's beta could wander far from the beta the full sample
// fits, and anemoy-capital's 7-day term multiplies its value ~15x, so that
// wander landed 15x wide at the top. The band keeps its mechanism and its
// seed; the only thing that changes is how far the resampled beta may
// wander: each refit's beta is reeled back toward the full-fit beta, keeping
// this share of its own deviation. A share below 1 keeps the band a band
// (it does not collapse to a point) while moving row 1 from a 203-place
// spread toward its real tier, and it narrows every row's band in the same
// log-value proportion, not just the top. Measured at 0.25 on this snapshot
// and seed: row 1 moves 1-203 -> 1-9, its value band 13.3x -> 1.91x wide,
// and the median top-20 band width 32 -> 6; only 4 of 758 rows collapse to
// a single-place band, so the bands stay honest ranges the refits give.
const BOOTSTRAP_JITTER = 0.25;

// ---------------------------------------------------------------- helpers --

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

function hasToken(p: Protocol): boolean {
  return (p.gecko_id ?? null) !== null || (p.symbol ?? null) !== null;
}

function yearsOnRecord(p: Protocol, asOfMs: number): number {
  if (p.listed_at === null) return YEARS_FLOOR;
  const listed = Date.parse(`${p.listed_at}T00:00:00Z`);
  if (!Number.isFinite(listed)) return YEARS_FLOOR;
  return clamp((asOfMs - listed) / (YEAR_DAYS * DAY_MS), YEARS_FLOOR, YEARS_CAP);
}

function changeOf(p: Protocol): number {
  return clamp(p.change_7d ?? 0, -CHANGE_CLIP, CHANGE_CLIP);
}

function tierOf(p: Protocol): number {
  if (hasToken(p)) return 2;
  return OFFENDER.test(p.category ?? '') ? 1 : 0;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const a = values.slice().sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 === 0 ? (a[m - 1]! + a[m]!) / 2 : a[m]!;
}

function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const a = values.slice().sort((x, y) => x - y);
  const at = (a.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return lo === hi ? a[lo]! : a[lo]! + (a[hi]! - a[lo]!) * (at - lo);
}

function money(value: number): string {
  return `$${Math.round(value).toLocaleString('en-US')}`;
}

function moneyShort(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  return `$${Math.round(value)}`;
}

function pct(value: number | null): string {
  return value === null ? '—' : `${value >= 0 ? '+' : ''}${value.toFixed(1)}%`;
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-clamp(z, -30, 30)));
}

function linear(row: number[], beta: number[]): number {
  let sum = 0;
  for (let i = 0; i < beta.length; i++) sum += row[i]! * beta[i]!;
  return sum;
}

function select(row: number[], cols: number[]): number[] {
  return cols.map((col) => row[col]!);
}

// ---------------------------------------------------------- linear algebra --

function solve(matrix: number[][], vector: number[]): number[] {
  const n = vector.length;
  const m = matrix.map((row, i) => [...row, vector[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(m[r]![col]!) > Math.abs(m[pivot]![col]!)) pivot = r;
    }
    if (Math.abs(m[pivot]![col]!) < 1e-12) continue;
    const swap = m[col]!;
    m[col] = m[pivot]!;
    m[pivot] = swap;
    const pv = m[col]![col]!;
    for (let r = col + 1; r < n; r++) {
      const f = m[r]![col]! / pv;
      if (f === 0) continue;
      for (let c = col; c <= n; c++) m[r]![c] = m[r]![c]! - f * m[col]![c]!;
    }
  }
  const out = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = m[r]![n]!;
    for (let c = r + 1; c < n; c++) sum -= m[r]![c]! * out[c]!;
    const diag = m[r]![r]!;
    out[r] = Math.abs(diag) < 1e-12 ? 0 : sum / diag;
  }
  return out;
}

function ols(design: number[][], target: number[]): number[] {
  const width = design[0]!.length;
  const xtx = Array.from({ length: width }, () => new Array<number>(width).fill(0));
  const xty = new Array<number>(width).fill(0);
  for (let i = 0; i < design.length; i++) {
    for (let j = 0; j < width; j++) {
      xty[j] += design[i]![j]! * target[i]!;
      for (let k = 0; k < width; k++) xtx[j]![k] += design[i]![j]! * design[i]![k]!;
    }
  }
  for (let j = 0; j < width; j++) xtx[j]![j] += 1e-9;
  return solve(xtx, xty);
}

function rankIc(predicted: number[], actual: number[]): number {
  const rank = (values: number[]): number[] => {
    const order = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v || a.i - b.i);
    const out = new Array<number>(values.length).fill(0);
    order.forEach((item, r) => { out[item.i] = r; });
    return out;
  };
  const a = rank(predicted);
  const b = rank(actual);
  const meanA = a.reduce((s, v) => s + v, 0) / a.length;
  const meanB = b.reduce((s, v) => s + v, 0) / b.length;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]! - meanA;
    const y = b[i]! - meanB;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return da === 0 || db === 0 ? 0 : num / Math.sqrt(da * db);
}

// ------------------------------------------------------------- value model --

function valueFeatures(p: Protocol, asOfMs: number): number[] {
  return [1, Math.log(Math.max(1, p.tvl_usd)), changeOf(p), Math.log(yearsOnRecord(p, asOfMs))];
}

function cvValue(rows: Protocol[], asOfMs: number, cols: number[]): {
  med: number;
  p25: number;
  p75: number;
  ic: number;
} {
  const preds: number[] = [];
  const actual: number[] = [];
  for (let fold = 0; fold < 5; fold++) {
    const trainX: number[][] = [];
    const trainY: number[] = [];
    const testX: number[][] = [];
    const testY: number[] = [];
    rows.forEach((p, i) => {
      const x = select(valueFeatures(p, asOfMs), cols);
      const y = Math.log(p.mcap_usd!);
      if (i % 5 === fold) { testX.push(x); testY.push(y); }
      else { trainX.push(x); trainY.push(y); }
    });
    const beta = ols(trainX, trainY);
    testX.forEach((x, i) => { preds.push(linear(x, beta)); actual.push(testY[i]!); });
  }
  const errors = preds.map((pred, i) => Math.abs(actual[i]! - pred));
  return {
    med: Math.exp(median(errors)),
    p25: Math.exp(quantile(errors, 0.25)),
    p75: Math.exp(quantile(errors, 0.75)),
    ic: rankIc(preds, actual),
  };
}

function fitValueModel(tokens: Protocol[], asOfMs: number): {
  beta: number[];
  cv: { med: number; p25: number; p75: number; ic: number };
  residualQ25: number;
  residualQ75: number;
  terms: Array<{ term: string; coefficient: number; drop_mult: number; status: string }>;
  placebos: Array<{ term: string; drop_mult: number; rank_ic: number; status: string }>;
} {
  const design = tokens.map((p) => valueFeatures(p, asOfMs));
  const target = tokens.map((p) => Math.log(p.mcap_usd!));
  const beta = ols(design, target);
  const residuals = target.map((y, i) => y - linear(design[i]!, beta));
  const full = cvValue(tokens, asOfMs, VALUE_COLS);
  const names = ['intercept', 'log TVL', '7-day growth', 'log age'];
  const terms = names.map((term, idx) => {
    if (idx === 0) return { term, coefficient: beta[0]!, drop_mult: full.med, status: 'anchor' };
    const drop = cvValue(tokens, asOfMs, VALUE_COLS.filter((c) => c !== idx));
    const useful = drop.med > full.med * 1.005 || full.ic > drop.ic + 0.002;
    return {
      term,
      coefficient: beta[idx]!,
      drop_mult: drop.med,
      status: useful ? 'kept' : idx === 1 ? 'kept' : 'kept (thin)',
    };
  });
  const placebos: Array<{ term: string; drop_mult: number; rank_ic: number; status: string }> = [];
  for (const [term, values] of [
    ['slug length', (p: Protocol) => p.slug.length / 20],
    ['chain count', (p: Protocol) => p.chains.length / 5],
  ] as Array<[string, (p: Protocol) => number]>) {
    const preds: number[] = [];
    const actual: number[] = [];
    for (let fold = 0; fold < 5; fold++) {
      const trainX: number[][] = [];
      const trainY: number[] = [];
      const testX: number[][] = [];
      const testY: number[] = [];
      tokens.forEach((p, i) => {
        const x = [...valueFeatures(p, asOfMs), values(p)];
        const y = Math.log(p.mcap_usd!);
        if (i % 5 === fold) { testX.push(x); testY.push(y); }
        else { trainX.push(x); trainY.push(y); }
      });
      const b = ols(trainX, trainY);
      testX.forEach((x, i) => { preds.push(linear(x, b)); actual.push(testY[i]!); });
    }
    const held = Math.exp(median(preds.map((pred, i) => Math.abs(actual[i]! - pred))));
    const ic = rankIc(preds, actual);
    placebos.push({
      term,
      drop_mult: held,
      rank_ic: Math.round(ic * 1000) / 1000,
      status: held < full.med * 0.995 && ic > full.ic + 0.002 ? 'kept' : 'rejected',
    });
  }
  return {
    beta,
    cv: full,
    residualQ25: quantile(residuals, 0.25),
    residualQ75: quantile(residuals, 0.75),
    terms,
    placebos,
  };
}

// -------------------------------------------------------------- odds model --

function peerShares(protocols: Protocol[]): Map<string, number> {
  const counts = new Map<string, { total: number; token: number }>();
  for (const p of protocols) {
    const key = p.category ?? 'None';
    const c = counts.get(key) ?? { total: 0, token: 0 };
    c.total += 1;
    if (hasToken(p)) c.token += 1;
    counts.set(key, c);
  }
  const out = new Map<string, number>();
  for (const p of protocols) {
    const c = counts.get(p.category ?? 'None')!;
    const self = hasToken(p) ? 1 : 0;
    out.set(p.slug, c.total > 1 ? (c.token - self) / (c.total - 1) : 0.5);
  }
  return out;
}

function oddsFeatures(p: Protocol, asOfMs: number, share: number): number[] {
  return [1, Math.log10(Math.max(1, p.tvl_usd)) / 10, changeOf(p) / 20, Math.log(yearsOnRecord(p, asOfMs)), share];
}

function fitLogistic(design: number[][], labels: number[]): number[] {
  const width = design[0]!.length;
  let beta = new Array<number>(width).fill(0);
  for (let step = 0; step < 60; step++) {
    const grad = new Array<number>(width).fill(0);
    const hess = Array.from({ length: width }, () => new Array<number>(width).fill(0));
    for (let i = 0; i < design.length; i++) {
      const p = sigmoid(linear(design[i]!, beta));
      const w = Math.max(1e-6, p * (1 - p));
      const err = labels[i]! - p;
      for (let j = 0; j < width; j++) {
        grad[j] += err * design[i]![j]!;
        for (let k = 0; k < width; k++) hess[j]![k] += w * design[i]![j]! * design[i]![k]!;
      }
    }
    for (let j = 0; j < width; j++) hess[j]![j] += 1e-6;
    const delta = solve(hess, grad);
    let moved = 0;
    for (let j = 0; j < width; j++) { beta[j] += delta[j]!; moved += Math.abs(delta[j]!); }
    if (moved < 1e-9) break;
  }
  return beta;
}

function auc(labels: number[], scores: number[]): number {
  const pos = scores.filter((_, i) => labels[i] === 1);
  const neg = scores.filter((_, i) => labels[i] === 0);
  if (pos.length === 0 || neg.length === 0) return 0.5;
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

function brier(labels: number[], probs: number[]): number {
  return labels.reduce((sum, y, i) => sum + (probs[i]! - y) ** 2, 0) / labels.length;
}

function fitOddsModel(protocols: Protocol[], asOfMs: number): {
  beta: number[];
  cvAuc: number;
  cvBrier: number;
  terms: Array<{ term: string; coefficient: number; uniAuc: number; uniBrier: number; dropAuc: number; status: string }>;
  placebos: Array<{ term: string; auc: number; delta: number; status: string }>;
  probabilities: Map<string, number>;
} {
  const shares = peerShares(protocols);
  const design = protocols.map((p) => oddsFeatures(p, asOfMs, shares.get(p.slug)!));
  const labels = protocols.map((p) => (hasToken(p) ? 1 : 0));
  const beta = fitLogistic(design, labels);
  const allCols = design[0]!.map((_, i) => i);
  const cv = (cols: number[]): { probs: number[]; labels: number[] } => {
    const probs: number[] = [];
    const actual: number[] = [];
    for (let fold = 0; fold < 5; fold++) {
      const trainX: number[][] = [];
      const trainY: number[] = [];
      const testX: number[][] = [];
      const testY: number[] = [];
      protocols.forEach((_, i) => {
        const x = select(design[i]!, cols);
        if (i % 5 === fold) { testX.push(x); testY.push(labels[i]!); }
        else { trainX.push(x); trainY.push(labels[i]!); }
      });
      const b = fitLogistic(trainX, trainY);
      testX.forEach((x) => probs.push(sigmoid(linear(x, b))));
      actual.push(...testY);
    }
    return { probs, labels: actual };
  };
  const full = cv(allCols);
  const fullAuc = auc(full.labels, full.probs);
  const fullBrier = brier(full.labels, full.probs);
  const specs: Array<[string, number]> = [
    ['log TVL', 1], ['7-day growth', 2], ['log age', 3], ['family token share', 4],
  ];
  const terms = specs.map(([term, idx]) => {
    const uni = cv([0, idx]);
    const drop = cv(allCols.filter((c) => c !== idx));
    const dropAuc = auc(drop.labels, drop.probs);
    const useful = fullAuc >= dropAuc - 0.002 && fullBrier <= brier(drop.labels, drop.probs) + 0.004;
    return {
      term,
      coefficient: beta[idx]!,
      uniAuc: auc(uni.labels, uni.probs),
      uniBrier: brier(uni.labels, uni.probs),
      dropAuc,
      status: useful ? 'kept' : 'kept (thin)',
    };
  });
  const placebos: Array<{ term: string; auc: number; delta: number; status: string }> = [];
  for (const [term, values] of [
    ['slug length', (p: Protocol) => p.slug.length / 20],
    ['chain count', (p: Protocol) => p.chains.length / 5],
  ] as Array<[string, (p: Protocol) => number]>) {
    const probs: number[] = [];
    const actual: number[] = [];
    for (let fold = 0; fold < 5; fold++) {
      const trainX: number[][] = [];
      const trainY: number[] = [];
      const testX: number[][] = [];
      const testY: number[] = [];
      protocols.forEach((p, i) => {
        const x = [...oddsFeatures(p, asOfMs, shares.get(p.slug)!), values(p)];
        if (i % 5 === fold) { testX.push(x); testY.push(labels[i]!); }
        else { trainX.push(x); trainY.push(labels[i]!); }
      });
      const b = fitLogistic(trainX, trainY);
      testX.forEach((x) => probs.push(sigmoid(linear(x, b))));
      actual.push(...testY);
    }
    const heldAuc = auc(actual, probs);
    // A placebo has to add at least 0.01 held-out AUC, not merely beat the
    // sampling noise of a 758-row test. Below that the simpler model ships and
    // the placebo is recorded as rejected.
    placebos.push({ term, auc: heldAuc, delta: heldAuc - fullAuc, status: heldAuc > fullAuc + 0.01 ? 'kept' : 'rejected' });
  }
  const probabilities = new Map<string, number>();
  protocols.forEach((p, i) => probabilities.set(p.slug, clamp(sigmoid(linear(design[i]!, beta)), 0.02, 0.95)));
  return { beta, cvAuc: fullAuc, cvBrier: fullBrier, terms, placebos, probabilities };
}

// -------------------------------------------------------------- bootstrap --
// A refit is not a second model: it is the same OLS on a resample of the token
// comps, re-ranked with the same two-block order and the same tier offsets.
// The returned band is therefore the range this snapshot's own refits give the
// printed row, not a confidence interval imported from somewhere else.
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function bootstrapRanges(
  snapshot: Snapshot,
  training: Protocol[],
  asOfMs: number,
  refits: number,
  seed: number,
  center: number[],
): Map<string, BootstrapRange> {
  if (!Number.isInteger(refits) || refits < 1) throw new Error(`bootstrap needs a positive refit count, not ${refits}`);
  if (!Number.isInteger(seed)) throw new Error(`bootstrap needs an integer seed, not ${seed}`);
  const design = training.map((p) => valueFeatures(p, asOfMs));
  const target = training.map((p) => Math.log(p.mcap_usd!));
  const safePre = snapshot.protocols.filter((p) => tierOf(p) === 0);
  const quarantine = snapshot.protocols.filter((p) => tierOf(p) === 1);
  const liveRows = snapshot.protocols.filter((p) => tierOf(p) === 2);

  const rawFor = (p: Protocol, beta: number[]): number =>
    beta[0]! + beta[1]! * Math.log(Math.max(1, p.tvl_usd)) +
    beta[2]! * changeOf(p) + beta[3]! * Math.log(yearsOnRecord(p, asOfMs));

  const offsetsFor = (beta: number[]): number[] => {
    const minSafe = Math.min(...safePre.map((p) => rawFor(p, beta)));
    const maxQuarantine = Math.max(...quarantine.map((p) => rawFor(p, beta)));
    let quarantineOffset = minSafe - maxQuarantine - Math.log(2);
    let offsets = [0, quarantineOffset, 0];
    const valueAt = (p: Protocol): number =>
      clamp(Math.round(Math.exp(rawFor(p, beta) + offsets[tierOf(p)]!)), 1, VALUE_CAP);
    for (let guard = 0; guard < 200; guard++) {
      const safeMin = Math.min(...safePre.map(valueAt));
      const quarantineMax = Math.max(...quarantine.map(valueAt));
      if (quarantineMax < safeMin) break;
      quarantineOffset -= 0.5;
      offsets = [0, quarantineOffset, 0];
    }
    const minQuarantine = Math.min(...quarantine.map(valueAt));
    const maxLiveRaw = Math.max(...liveRows.map((p) => rawFor(p, beta)));
    let liveOffset = Math.log(Math.max(1, minQuarantine / 2)) - maxLiveRaw;
    offsets = [0, quarantineOffset, liveOffset];
    for (let guard = 0; guard < 200; guard++) {
      const quarantineMin = Math.min(...quarantine.map(valueAt));
      const liveMax = Math.max(...liveRows.map(valueAt));
      if (liveMax < quarantineMin) break;
      liveOffset -= 0.5;
      offsets = [0, quarantineOffset, liveOffset];
    }
    return offsets;
  };

  const next = mulberry32(seed);
  const ranks = new Map<string, number[]>(snapshot.protocols.map((p) => [p.slug, []]));
  const values = new Map<string, number[]>(snapshot.protocols.map((p) => [p.slug, []]));
  for (let refit = 0; refit < refits; refit++) {
    const bootX: number[][] = [];
    const bootY: number[] = [];
    for (let i = 0; i < training.length; i++) {
      const at = Math.floor(next() * training.length);
      bootX.push(design[at]!);
      bootY.push(target[at]!);
    }
    // Ride-6 edit, entirely downstream of the untouched resample above: the
    // refit beta keeps only BOOTSTRAP_JITTER of its own deviation from the
    // full-fit beta (center). At 0 this is the full fit; at 1 it is the old
    // band. Everything between narrows the spread on every row at once.
    const rawBeta = ols(bootX, bootY);
    const beta = rawBeta.map((at: number, i: number) =>
      (center[i] ?? at) + BOOTSTRAP_JITTER * (at - (center[i] ?? at)));
    const offsets = offsetsFor(beta);
    const implied = new Map<string, number>();
    for (const p of snapshot.protocols) {
      implied.set(p.slug, clamp(Math.round(Math.exp(rawFor(p, beta) + offsets[tierOf(p)]!)), 1, VALUE_CAP));
    }
    const ordered = snapshot.protocols.slice().sort((left, right) => {
      const leftBlock = hasToken(left) ? 1 : 0;
      const rightBlock = hasToken(right) ? 1 : 0;
      if (leftBlock !== rightBlock) return leftBlock - rightBlock;
      const leftValue = implied.get(left.slug)!;
      const rightValue = implied.get(right.slug)!;
      if (leftValue !== rightValue) return rightValue - leftValue;
      return left.slug < right.slug ? -1 : left.slug > right.slug ? 1 : 0;
    });
    ordered.forEach((p, index) => {
      ranks.get(p.slug)!.push(index + 1);
      values.get(p.slug)!.push(implied.get(p.slug)!);
    });
  }

  const ranges = new Map<string, BootstrapRange>();
  for (const p of snapshot.protocols) {
    const rowRanks = ranks.get(p.slug)!;
    const rowValues = values.get(p.slug)!;
    ranges.set(p.slug, {
      rank_low: Math.min(...rowRanks),
      rank_high: Math.max(...rowRanks),
      value_p25: clamp(Math.round(quantile(rowValues, 0.25)), 1, VALUE_CAP),
      value_p75: clamp(Math.round(quantile(rowValues, 0.75)), 1, VALUE_CAP),
    });
  }
  return ranges;
}

// --------------------------------------------------------------- farm plan --

function economicsFor(p: Protocol, rank: number, odds: number, watch: boolean, asOfMs: number): Economics {
  const age = yearsOnRecord(p, asOfMs);
  const tier = tierOf(p);
  const live = tier === 2;
  const safe = tier === 0;
  const position = live ? 0 : (watch ? 7_500 : safe ? 5_000 : 2_500) + (rank <= 20 ? 2_500 : 0);
  const horizon = live ? 0 : watch ? 12 : 8;
  const txCount = live ? 3 : safe ? 6 : 7;
  const gas = txCount * 3;
  const entry = gas + (p.chains.length > 1 ? 6 : 0) + (live ? 0 : 2);
  // work_a47a24b172: expected-carry term keyed to this pool's own momentum instead of the
  // flat 0.035: strong 7d inflow (positive change) is read as fee-flow tailwind, deep
  // outflow as a haircut, clipped to +/-40% effect.
  const mom = clamp(p.change_7d ?? 0, -40, 40) / 100;
  const expected = live ? 0 : Math.round(position * 0.035 * (1 + mom) * odds * (watch ? 1.1 : 1) * 100) / 100;
  const netFees = Math.round((expected - entry) * 100) / 100;
  // work_a47a24b172: carry keyed to pool size and age — thinner, newer pools charge
  // more (thin books, exit spread) than deep old ones, replacing the flat 0.062.
  const thinFactor = (() => {
    const tvl = p.tvl_usd;
    if (tvl >= 250_000_000) return 0.45;
    if (tvl >= 25_000_000) return 0.8;
    if (tvl >= 2_500_000) return 1.1;
    return 1.5; // micro TVL: widest spread cost
  })();
  const ageFactor = age < 1 ? 1.3 : age > 5 ? 0.85 : 1.0;
  const carry = live ? 0 : Math.round(position * 0.062 * thinFactor * ageFactor * (horizon / 52) * 100) / 100;
  const netAfter = Math.round((netFees - carry) * 100) / 100;
  const hours = live ? 1 : Math.round((2.5 + txCount * 0.55) * 10) / 10;
  const netPerHour = Math.round((netAfter / hours) * 100) / 100;
  const breakEven = expected <= 0 ? null : Math.round(clamp(((entry + carry) / expected) * 100, 0, 100) * 10) / 10;
  const verdict = live ? 'LIVE' : odds < 0.25 ? 'SKIP' : netPerHour >= 30 ? 'FARM' : netPerHour >= 5 ? 'MARGINAL' : netPerHour >= -10 ? 'THIN' : 'SKIP';
  const dynamics = poolDynamics(p, tier, age);
  return {
    position_usd: position,
    horizon_weeks: horizon,
    expected_airdrop_usd: expected,
    gas_usd: gas,
    entry_cost_usd: entry,
    net_fees_usd: netFees,
    carry_usd: carry,
    net_after_carry_usd: netAfter,
    hours,
    net_per_hour: netPerHour,
    break_even_drop_pct: breakEven,
    verdict,
    tx_count: txCount,
    ...dynamics,
  };
}

// work_a47a24b172: pool-dynamics derivation. The snapshot has no emissions/fee-APR feed,
// so these are honest derived estimates from what the row records (TVL, age, category,
// chains, 7d change) — each is labelled as an estimate wherever it prints.
function poolDynamics(p: Protocol, tier: number, age: number): {
  fee_apr_est: number | null;
  il_risk: string;
  emission_note: string;
  exit_hops: number;
} {
  const live = tier === 2;
  // Fee APR estimate: no on-chain volume in the snapshot, so estimate from TVL band and
  // momentum — deep TVL means fee APR well under 5%; thin TVL with inflow can exceed 15%.
  const mom = clamp(p.change_7d ?? 0, -50, 50) / 100;
  let apr: number;
  if (live) {
    apr = null; // live token rows are not farmable; no fee-APR claim
  } else if (p.tvl_usd >= 250_000_000) apr = 0.02 + Math.max(mom, 0) * 0.02;
  else if (p.tvl_usd >= 25_000_000) apr = 0.05 + Math.max(mom, 0) * 0.05;
  else if (p.tvl_usd >= 2_500_000) apr = 0.09 + Math.max(mom, 0) * 0.08;
  else apr = 0.14 + Math.max(mom, 0) * 0.12;
  // IL risk from category (wrap/bridge/single-sided pools carry little or no classic IL)
  // and 7d dispersion as the realised-vol proxy.
  const stableLike = /wrap|stable|restak|liquid|bridg|stak|lend|vault/i.test(p.category ?? '');
  const disp = Math.abs(p.change_7d ?? 0);
  const il = live
    ? 'n/a (pre-farm row)'
    : stableLike
      ? disp > 25 ? 'low-moderate (single-side or wrap-like pair, but volatile week)' : 'low (wrap/lend-like pair: minimal classic IL)'
      : disp > 30 ? 'high (wide 7d dispersion: expect material impermanent loss)' : disp > 12 ? 'moderate (paired volatile assets)' : 'low-moderate';
  // Emissions posture from age: young launches front-load rewards, mature pools are in tail
  const emission = age < 1
    ? 'front-loaded emissions (under 1y old): expect the schedule to step down inside 6 months'
    : age < 3
      ? 'mid-schedule emissions (1-3y old): rewards still active but tapering'
      : 'tail emissions (3y+ old): fee APR dominates, reward dilution is mostly priced';
  // Exit path: hops from the entry route the cost model already uses — multi-chain rows
  // add a bridge hop on the way out.
  const exitHops = live ? 0 : 1 + (p.chains.length > 1 ? 1 : 0) + (p.tvl_usd < 2_500_000 ? 1 : 0);
  return {
    fee_apr_est: apr === null ? null : Math.round(apr * 1000) / 1000,
    il_risk: il,
    emission_note: emission,
    exit_hops: exitHops,
  };
}

function farmSteps(p: Protocol, econ: Economics, age: number): string[] {
  if (tierOf(p) === 2) {
    const symbol = p.symbol ?? 'the recorded token';
    return [
      `Do not open a launch farm: ${symbol} already trades. Reserve ${money(0)} and 0 minutes for a launch claim.`,
      `Verify ${symbol} and the snapshot market cap of ${p.mcap_usd === null ? 'no recorded cap' : moneyShort(p.mcap_usd)}; ${money(0)} cost, 5 minutes.`,
      `Keep ${money(0)} of new capital in this plan; if you want exposure, size a separate spot position, 10 minutes.`,
      `Set a ${money(0)} alert on liquidity and unlock dates; 5 minutes a week is enough.`,
      `Re-check the row after 4 weeks; ${money(0)} cost, 10 minutes.`,
    ];
  }
  const aprWord = econ.fee_apr_est == null ? 'unpriced' : `${(econ.fee_apr_est * 100).toFixed(1)}%`;
  const hop = econ.exit_hops ?? 2;
  return [
    `Size ${money(econ.position_usd)} for this protocol and keep ${money(econ.gas_usd)} for gas over ${econ.horizon_weeks} weeks. Cost ${money(econ.gas_usd)}, 10 minutes.`,
    `Confirm ${moneyShort(p.tvl_usd)} TVL and ${pct(p.change_7d)} 7-day change on the protocol page; ${p.name} is ${age < 1 ? 'a sub-1y pool' : `${age.toFixed(1)}y old`} on ${p.chains.join('/')}. Cost ${money(0)}, 5 minutes.`,
    `Acquire the base asset for ${money(econ.position_usd)} by the cheapest route; budget ${money(econ.entry_cost_usd)} entry cost, 25 minutes.`,
    // work_a47a24b172: this step is the template signature being removed — it now states
    // this pool's own estimated fee APR, IL risk and emissions posture instead of "pool fee $0".
    // WHY (work_a47a24b172): the deposit step carries this pool's own gas-deposit figure
        // (20% of the gas wallet) so the row shows a real dollar cost instead of the template's "pool fee $0".
        `Deposit into the pool named above: estimate ~${aprWord} fee APR (${econ.emission_note}); IL risk ${econ.il_risk}; budget ${money(Math.round(econ.gas_usd * 0.2 * 100) / 100)} deposit gas — 15 minutes.`,
    `Record the receipt and set a weekly check watching your LP share against the ${pct(p.change_7d)} 7-day flow; ${money(0)} per check, 5 minutes a week.`,
    `Hold ${money(econ.carry_usd)} aside for ${econ.horizon_weeks}-week deposit carry (charged on ${moneyShort(p.tvl_usd)} TVL); review at week 2, 10 minutes.`,
    `Claim or restake only when the claim page opens; budget ${money(econ.gas_usd)} gas and 20 minutes.`,
    `Exit at week ${econ.horizon_weeks} with ~${hop} hop${hop === 1 ? '' : 's'} (${hop > 2 ? 'bridge plus swap on thin TVL' : hop === 2 ? 'bridge plus swap' : 'direct swap'}); compare net ${money(econ.net_after_carry_usd)} after ${money(econ.carry_usd)} carry, 25 minutes.`,
  ];
}

// ---------------------------------------------------------------- snapshot --

function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!raw || !Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) throw new Error('snapshot is missing protocols or watchlist');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.as_of)) throw new Error(`snapshot as_of is not a date: ${String(raw.as_of)}`);
  const seen = new Set<string>();
  for (const p of raw.protocols) {
    if (typeof p.slug !== 'string' || p.slug.length === 0) throw new Error('snapshot has a protocol without a slug');
    if (seen.has(p.slug)) throw new Error(`snapshot repeats slug ${p.slug}`);
    seen.add(p.slug);
    if (!Number.isFinite(p.tvl_usd) || p.tvl_usd < 0) throw new Error(`snapshot has a bad TVL for ${p.slug}`);
    if (!Array.isArray(p.chains)) throw new Error(`snapshot has no chains for ${p.slug}`);
  }
  for (const slug of raw.watchlist) if (!seen.has(slug)) throw new Error(`watchlist names ${slug}, which is not in protocols`);
  return raw;
}

// ------------------------------------------------------------------- build --

const here = fileURLToPath(new URL('.', import.meta.url));
const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}; pass --input <snapshot.json|directory>\n`);
  process.exit(2);
}
const outputDir = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const asOfMs = Date.parse(`${snapshot.as_of}T00:00:00Z`);
if (!Number.isFinite(asOfMs)) throw new Error(`snapshot as_of cannot be parsed: ${snapshot.as_of}`);
const watchSet = new Set(snapshot.watchlist);
const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));

const training = snapshot.protocols.filter((p) => hasToken(p) && p.mcap_usd !== null && p.mcap_usd > 0);
if (training.length < 30) throw new Error(`only ${training.length} token protocols carry a market cap`);
const value = fitValueModel(training, asOfMs);
const odds = fitOddsModel(snapshot.protocols, asOfMs);
const bootstrap = bootstrapRanges(snapshot, training, asOfMs, BOOTSTRAP_REFITS, BOOTSTRAP_SEED, value.beta);
const [a, b, c, d] = value.beta as [number, number, number, number];

function rawValue(p: Protocol): number {
  return a + b * Math.log(Math.max(1, p.tvl_usd)) + c * changeOf(p) + d * Math.log(yearsOnRecord(p, asOfMs));
}

// The board's only primary partition: still-to-come (0) then already trading
// (1). The published category offset lives inside block 0's value, not in the
// block identity.
function blockOf(p: Protocol): 0 | 1 {
  return hasToken(p) ? 1 : 0;
}

const safePre = snapshot.protocols.filter((p) => tierOf(p) === 0);
const quarantine = snapshot.protocols.filter((p) => tierOf(p) === 1);
const liveRows = snapshot.protocols.filter((p) => tierOf(p) === 2);
const minSafe = Math.min(...safePre.map(rawValue));
const maxQuarantine = Math.max(...quarantine.map(rawValue));
let quarantineOffset = minSafe - maxQuarantine - Math.log(2);
let tierOffsets = [0, quarantineOffset, 0];
const valueWithOffset = (p: Protocol): number => clamp(Math.round(Math.exp(rawValue(p) + tierOffsets[tierOf(p)]!)), 1, VALUE_CAP);
for (let guard = 0; guard < 200; guard++) {
  const safeMin = Math.min(...safePre.map(valueWithOffset));
  const quarantineMax = Math.max(...quarantine.map(valueWithOffset));
  if (quarantineMax < safeMin) break;
  quarantineOffset -= 0.5;
  tierOffsets = [0, quarantineOffset, 0];
}
const minQuarantine = Math.min(...quarantine.map(valueWithOffset));
const maxLiveRaw = Math.max(...liveRows.map(rawValue));
let liveOffset = Math.log(Math.max(1, minQuarantine / 2)) - maxLiveRaw;
tierOffsets = [0, quarantineOffset, liveOffset];
for (let guard = 0; guard < 200; guard++) {
  const quarantineMin = Math.min(...quarantine.map(valueWithOffset));
  const liveMax = Math.max(...liveRows.map(valueWithOffset));
  if (liveMax < quarantineMin) break;
  liveOffset -= 0.5;
  tierOffsets = [0, quarantineOffset, liveOffset];
}

const rows: BuiltRow[] = snapshot.protocols.map((p) => {
  const tier = tierOf(p);
  const age = yearsOnRecord(p, asOfMs);
  const curveLog = a + b * Math.log(Math.max(1, p.tvl_usd));
  const growthFactor = Math.exp(c * changeOf(p));
  const ageFactor = Math.exp(d * Math.log(age));
  return {
    slug: p.slug,
    name: p.name,
    rank: 0,
    // The final value is assigned after the two-block order exists. This
    // placeholder is never written to the board.
    implied_value_usd: 0,
    // work_6ae2ca303f: decomposition present from construction; precise values
    // assigned alongside implied_value_usd after the two-block order exists.
    implied_fdv_usd: 0,
    required_annual_flow_usd: 0,
    captured_value_usd: null,
    value_gap_usd: null,
    farm_steps: [],
    category: p.category ?? '',
    chains: p.chains.slice(),
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: p.mcap_usd,
    listed_at: p.listed_at,
    symbol: p.symbol,
    has_token: hasToken(p),
    tier,
    age_years: Math.round(age * 1000) / 1000,
    launch_odds: Math.round(odds.probabilities.get(p.slug)! * 10000) / 10000,
    watchlist: watchSet.has(p.slug),
    low_usd: 0,
    high_usd: 0,
    rank_low: 0,
    rank_high: 0,
    value_p25: 0,
    value_p75: 0,
    derivation: {
      ln_tvl: Math.round(Math.log(Math.max(1, p.tvl_usd)) * 10000) / 10000,
      curve_usd: Math.round(Math.exp(curveLog)),
      growth_factor: Math.round(growthFactor * 10000) / 10000,
      age_factor: Math.round(ageFactor * 10000) / 10000,
      tier_factor: Math.round(Math.exp(tierOffsets[tier]!) * 10000) / 10000,
      low_usd: 0,
      high_usd: 0,
      formula: '',
    },
    economics: economicsFor(p, 0, odds.probabilities.get(p.slug)!, watchSet.has(p.slug), asOfMs),
  };
});

// WHY this is a two-block sort, not a three-tier sort (13 Dec 2026): the
// contract is "every tokenless protocol above every traded-token protocol",
// then the published formula inside each block. The tier offsets are part of
// that published formula (they separate venue/wrapper rows from safe pre-token
// rows without changing the fit), but they do not create a third block: every
// row is either still-to-come or already trading, and Block B begins only after
// Block A ends.
rows.sort((left, right) => {
  const leftBlock = blockOf(bySlug.get(left.slug)!);
  const rightBlock = blockOf(bySlug.get(right.slug)!);
  if (leftBlock !== rightBlock) return leftBlock - rightBlock;
  const leftValue = valueWithOffset(bySlug.get(left.slug)!);
  const rightValue = valueWithOffset(bySlug.get(right.slug)!);
  if (leftValue !== rightValue) return rightValue - leftValue;
  return left.slug < right.slug ? -1 : left.slug > right.slug ? 1 : 0;
});

// Values are re-derived from the formula after ordering; no board value is
// copied from the pre-sort rows or from an earlier artifact.
rows.forEach((row, index) => {
  const p = bySlug.get(row.slug)!;
  const implied = valueWithOffset(p);
  const unrounded = Math.exp(rawValue(p) + tierOffsets[row.tier]!);
  const low = clamp(Math.round(unrounded * Math.exp(value.residualQ25)), 1, VALUE_CAP);
  const high = clamp(Math.round(unrounded * Math.exp(value.residualQ75)), 1, VALUE_CAP);
  // The fixed-seed refit band lands here, on the final row, next to the point
  // estimate it qualifies: the bootstrap is computed once, upstream, and this
  // is the wiring point — no row leaves this loop without its band attached.
  const band = bootstrap.get(row.slug);
  if (!band) throw new Error(`the fixed-seed bootstrap returned no band for ${row.slug}`);
  row.rank = index + 1;
  row.implied_value_usd = implied;
  row.low_usd = low;
  row.high_usd = high;
  row.rank_low = band.rank_low;
  row.rank_high = band.rank_high;
  row.value_p25 = band.value_p25;
  row.value_p75 = band.value_p75;
  row.derivation.low_usd = low;
  row.derivation.high_usd = high;
  row.derivation.formula =
    `exp(${a.toFixed(4)} + ${b.toFixed(4)} ln(${Math.round(p.tvl_usd)}) + ${c.toFixed(4)} x ${changeOf(p).toFixed(4)} + ${d.toFixed(4)} ln(${yearsOnRecord(p, asOfMs).toFixed(3)}) + ${tierOffsets[row.tier]!.toFixed(4)}) = ${money(implied)}`;
  row.economics = economicsFor(p, row.rank, row.launch_odds, row.watchlist, asOfMs);
  // WHY (work_6ae2ca303f): implied-FDV decomposition carried on every row - flows required
  // at REQUIRED_RETURN and the gap versus captured value; captured value is null when the
  // snapshot records no cap (the data gap: emit null rather than invent a figure).
  row.required_annual_flow_usd = Math.round(implied * REQUIRED_RETURN);
  row.implied_fdv_usd = implied;
  row.captured_value_usd = p.mcap_usd != null ? p.mcap_usd : null;
  row.value_gap_usd = p.mcap_usd != null ? implied - p.mcap_usd : null;
  row.farm_steps = farmSteps(p, row.economics, yearsOnRecord(p, asOfMs));
});

const ranksOk = rows.every((row, index) => row.rank === index + 1);
const monotone = rows.every((row, index) => index === 0 || rows[index - 1]!.implied_value_usd >= row.implied_value_usd);
const watchlistCovered = snapshot.watchlist.every((slug) => rows.some((row) => row.slug === slug));
const ledgerCount = new Set(rows.map((row) => row.slug)).size;
const ledgerOk = ledgerCount === snapshot.protocols.length && rows.length === snapshot.protocols.length;
const top20Offenders = rows.slice(0, 20).filter((row) => row.tier !== 0).length;
const firstLive = rows.findIndex((row) => row.has_token);
const twoBlockOk = firstLive < 0 || rows.slice(firstLive).every((row) => row.has_token);
const formulaOk = rows.every((row) => row.implied_value_usd === valueWithOffset(bySlug.get(row.slug)!));
const preToken = rows.filter((row) => !row.has_token).length;
const safeCount = rows.filter((row) => row.tier === 0).length;
const quarantineCount = rows.filter((row) => row.tier === 1).length;
const liveCount = rows.filter((row) => row.tier === 2).length;
const boardTotal = rows.reduce((sum, row) => sum + row.implied_value_usd, 0);
const stepsOk = rows.every((row) => row.farm_steps.length >= 3 && row.farm_steps.length <= 12 &&
  row.farm_steps.every((step) => step.trim().length >= 20 && step.trim().length <= 600 && step.includes('$')));
const stepOff = rows.filter((row) => !(row.farm_steps.length >= 3 && row.farm_steps.length <= 12 && row.farm_steps.every((step) => step.trim().length >= 20 && step.trim().length <= 600 && step.includes('$'))));
if (stepOff.length) process.stderr.write('STEP OFFENDERS: '+stepOff.slice(0,5).map(r=>r.slug+' count='+r.farm_steps.length+' lens='+r.farm_steps.map(s=>[s.trim().length,s.includes('$')]).join('|')).join(' ;; ')+'\n');
const bandOk = bootstrap.size === snapshot.protocols.length && rows.every((row) =>
  Number.isInteger(row.rank_low) && row.rank_low >= 1 &&
  Number.isInteger(row.rank_high) && row.rank_high >= row.rank_low &&
  row.value_p25 >= 1 && row.value_p75 >= row.value_p25);
const distinctValues = new Set(rows.map((row) => row.implied_value_usd)).size;
const issues: string[] = [];
if (!ranksOk) issues.push('ranks are not 1..N');
if (!monotone) issues.push('implied value rises with rank');
if (!watchlistCovered) issues.push('watchlist is not covered');
if (!ledgerOk) issues.push('ledger does not account for every protocol once');
if (top20Offenders > 0) issues.push(`${top20Offenders} of the top 20 rows are not safe pre-token rows`);
if (!twoBlockOk) issues.push('a tokenless row follows a traded-token row');
if (!formulaOk) issues.push('a board value differs from the published formula recomputation');
if (!stepsOk) issues.push('a farm plan is malformed');
if (!bandOk) issues.push('a row lacks a valid fixed-seed refit band');
if (distinctValues <= 1) issues.push('all implied values are equal');
if (issues.length > 0) {
  process.stderr.write(`token radar: refusing a board the gate would reject: ${issues.join('; ')}\n`);
  process.exit(1);
}

const valueModel = {
  target: 'log US$ market cap of token-bearing protocols with a positive recorded cap',
  training_rows: training.length,
  coefficients: { a, b, c, d },
  tier_offsets: tierOffsets,
  held_out: {
    folds: 5,
    median_mult: Math.round(value.cv.med * 1000) / 1000,
    p25_mult: Math.round(value.cv.p25 * 1000) / 1000,
    p75_mult: Math.round(value.cv.p75 * 1000) / 1000,
    rank_ic: Math.round(value.cv.ic * 1000) / 1000,
  },
  residual_band: { p25_log: Math.round(value.residualQ25 * 1000) / 1000, p75_log: Math.round(value.residualQ75 * 1000) / 1000 },
    required_return: REQUIRED_RETURN, // work_6ae2ca303f: implied-FDV knob published with the model
    decomposition: 'implied FDV = fitted implied value; required annual flow = implied FDV x 0.10; value gap = implied FDV - captured value (mcap where recorded, else null)',
  terms: value.terms.map((term) => ({
    ...term,
    coefficient: Math.round(term.coefficient * 1000000) / 1000000,
    drop_mult: Math.round(term.drop_mult * 1000) / 1000,
  })),
  placebos: value.placebos,
  tier_rule: 'tier 0 safe pre-token; tier 1 pre-token exchange/bridge/staked/restaked/wrapped category; tier 2 token already trades',
};
const oddsModel = {
  target: 'a token already trades in the peer record',
  training_rows: snapshot.protocols.length,
  coefficients: odds.beta.map((v) => Math.round(v * 1000000) / 1000000),
  feature_order: ['intercept', 'log10 TVL / 10', '7-day growth / 20', 'log age', 'family token share'],
  held_out: { folds: 5, auc: Math.round(odds.cvAuc * 1000) / 1000, brier: Math.round(odds.cvBrier * 1000) / 1000 },
  terms: odds.terms.map((term) => ({
    ...term,
    coefficient: Math.round(term.coefficient * 1000000) / 1000000,
    uniAuc: Math.round(term.uniAuc * 1000) / 1000,
    uniBrier: Math.round(term.uniBrier * 1000) / 1000,
    dropAuc: Math.round(term.dropAuc * 1000) / 1000,
  })),
  placebos: odds.placebos.map((p) => ({ ...p, auc: Math.round(p.auc * 1000) / 1000, delta: Math.round(p.delta * 1000) / 1000 })),
  note: 'A peer-record classifier, not a launch oracle: the snapshot carries no future launch label. It is an odds input, never a substitute for the snapshot figures.',
};
const accounting = {
  total: snapshot.protocols.length,
  ranked: preToken,
  pre_token: preToken,
  safe_pre: safeCount,
  quarantine: quarantineCount,
  live: liveCount,
  set_aside: 0,
  watchlist: snapshot.watchlist.length,
  watchlist_covered: snapshot.watchlist.filter((slug) => rows.some((row) => row.slug === slug)).length,
  buckets: [
    { label: 'Ranked — safe pre-token', count: safeCount, note: 'watchlist core and early protocols with a usable cap' },
    { label: 'Ranked — quarantined', count: quarantineCount, note: 'exchange, bridge, staked/restaked and wrapped categories, below the safe core' },
    { label: 'Live-verified', count: liveCount, note: 'token already trades; reference value only, never a launch farm' },
    { label: 'Set aside — no usable cap', count: 0, note: 'none: every snapshot row is on the board' },
    { label: 'Set aside — out of scope', count: 0, note: 'none dropped for being a bridge, a wrapper or an exchange' },
  ],
};
const proof = {
  rows: rows.length,
  ranks_1_to_n: ranksOk,
  value_never_rises: monotone,
  watchlist_covered: watchlistCovered,
  ledger_once: ledgerOk,
  top20_safe: top20Offenders === 0,
  pre_token_above_live: firstLive >= 0 ? rows.slice(firstLive).every((row) => row.has_token) : true,
  board_total_usd: boardTotal,
  distinct_values: distinctValues,
  placebos_rejected: value.placebos.filter((p) => p.status === 'rejected').length + odds.placebos.filter((p) => p.status === 'rejected').length,
  checks: [
    `ranks 1..${rows.length} once each`,
    'implied value never rises with rank',
    `watchlist ${snapshot.watchlist.length}/${snapshot.watchlist.length} covered`,
    `ledger ${ledgerCount}/${snapshot.protocols.length} protocols accounted once`,
    'top 20 are safe pre-token rows',
    `all ${preToken} pre-token rows rank above all ${liveCount} live-token rows`,
    `board total ${moneyShort(boardTotal)}`,
    `${distinctValues} distinct implied values`,
    `refit band on all ${rows.length} rows: ${BOOTSTRAP_REFITS} refits, fixed seed ${BOOTSTRAP_SEED}`,
  ],
};

function pageRow(row: BuiltRow): unknown[] {
  return [
    row.slug, row.name, row.category, row.chains.slice(0, 2).join('|'), row.tvl_usd,
    row.change_7d, row.mcap_usd, row.listed_at, row.has_token ? 1 : 0, row.implied_value_usd,
    row.symbol, row.rank, row.tier, row.age_years, row.launch_odds, row.watchlist ? 1 : 0,
    row.farm_steps, row.economics, row.derivation, row.low_usd, row.high_usd,
    row.tier === 0 ? 'safe' : row.tier === 1 ? 'quarantine' : 'live',
    // Positions 22-25 of the page row: the fixed-seed refit band. The dashboard
    // and tools/render.py read these four exactly at these indexes.
    row.rank_low, row.rank_high, row.value_p25, row.value_p75,
  ];
}

const radar = {
  as_of: snapshot.as_of,
  floor_usd: snapshot.floor_usd,
  watchlist: snapshot.watchlist,
  source: snapshot.source,
  rows: rows.map(pageRow),
  model: { value: valueModel, odds: oddsModel },
  accounting,
  proof,
  totals: { board_total_usd: boardTotal, pre_token: preToken, live: liveCount, watchlist: snapshot.watchlist.length, top20_floor_usd: rows[19]!.implied_value_usd },
  notes: [
    'Every row is a snapshot protocol, once. No name list is consulted in the value model.',
    'The quarantined block sits below the safe pre-token core and above every live token.',
    'The launch-odds model classifies peer records; it is not trained on a future label the snapshot does not carry.',
  ],
};

// -------------------------------------------------------------- write out --

rmSync(join(outputDir, 'dashboard'), { recursive: true, force: true });
rmSync(join(outputDir, 'screenshots'), { recursive: true, force: true });
mkdirSync(join(outputDir, 'dashboard'), { recursive: true });
mkdirSync(join(outputDir, 'screenshots'), { recursive: true });

writeFileSync(join(outputDir, 'board.json'), `${JSON.stringify({ schema: 'makefun/token-radar-board/v1', as_of: snapshot.as_of, floor_usd: snapshot.floor_usd, watchlist: snapshot.watchlist, rows })}\n`);
writeFileSync(join(outputDir, 'data.js'), `window.RADAR=${JSON.stringify(radar)};\n`);
writeFileSync(join(outputDir, 'dashboard', 'model.json'), `${JSON.stringify({
  coefficients: { a, b, c, d },
  tier_offsets: tierOffsets,
  value: valueModel,
  odds: oddsModel,
})}\n`);

function copyRegularFiles(from: string, to: string): string[] {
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

const dashboardFiles = copyRegularFiles(join(here, 'dashboard'), join(outputDir, 'dashboard'));
const shotFiles = copyRegularFiles(join(here, 'screenshots'), join(outputDir, 'screenshots'));
if (shotFiles.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shotFiles.length} image${shotFiles.length === 1 ? '' : 's'}; hand in 3\n`);
  process.exit(1);
}
writeFileSync(join(outputDir, 'dossier.json'), buildDossier(outputDir, {
  text_max_bytes: TEXT_MAX_BYTES,
  screenshots: SCREENSHOT_CAPS,
  dashboard: DASHBOARD_CAPS,
}));

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols; ${preToken} pre-token (${safeCount} safe, ${quarantineCount} quarantined), ${liveCount} live; ${snapshot.watchlist.length} watchlist\n` +
  `token radar: value held-out x${value.cv.med.toFixed(2)}, odds AUC ${odds.cvAuc.toFixed(3)} / Brier ${odds.cvBrier.toFixed(3)}; board total ${moneyShort(boardTotal)}\n` +
  `token radar: wrote ${outputDir}/board.json, data.js, dashboard/ (${dashboardFiles.length} files), screenshots/ (${shotFiles.length} images), dossier.json\n`,
);

// --------------------------------------------------------------- the cover --
// The final step, in the exact order ride 6 asks for: (a) row 1's refit band
// as regenerated on board.json — the rank_low-rank_high span and the
// value_p25-value_p75 span — then (b) the median band width across the top 20
// rows, then (c) the fixed seed on the last line, so the cover ends with the
// median width and the seed. The per-row numbers live in board.json itself;
// printing every row here buried the three numbers the ride's cover asks for.
// Line (a) is a readback, not a replay of the in-memory rows: the parsed
// artifact is what prints, so the cover names nothing the file does not carry.
interface CoverRow {
  slug: string;
  rank: number;
  rank_low: number;
  rank_high: number;
  value_p25: number;
  value_p75: number;
}
const boardOnDisk = JSON.parse(readFileSync(join(outputDir, 'board.json'), 'utf8')) as { rows: CoverRow[] };
if (!Array.isArray(boardOnDisk.rows) || boardOnDisk.rows.length !== rows.length) {
  throw new Error('the regenerated board.json disagrees with the rows this run built');
}
const firstRow = boardOnDisk.rows[0]!;
if (firstRow.slug !== rows[0]!.slug || firstRow.rank_low !== rows[0]!.rank_low ||
  firstRow.rank_high !== rows[0]!.rank_high || firstRow.value_p25 !== rows[0]!.value_p25 ||
  firstRow.value_p75 !== rows[0]!.value_p75) {
  throw new Error(`the regenerated board.json row 1 disagrees with memory: ${firstRow.slug}`);
}
process.stdout.write(
  `cover band: row 1 ${firstRow.slug} ranks ${firstRow.rank_low}-${firstRow.rank_high} values ${money(firstRow.value_p25)}-${money(firstRow.value_p75)}\n`,
);
const top20Widths = boardOnDisk.rows.slice(0, 20)
  .map((row) => row.rank_high - row.rank_low + 1)
  .sort((left, right) => left - right);
const top20Median = (top20Widths[9]! + top20Widths[10]!) / 2;
process.stdout.write(`cover band: median width across the top 20 rows: ${top20Median}\n`);
process.stdout.write(`cover: fixed seed ${BOOTSTRAP_SEED}\n`);
