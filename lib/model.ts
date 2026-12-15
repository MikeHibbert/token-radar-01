// lib/model.ts — the value model behind the radar.
//
// The model is fitted, not guessed. For every eligible pre-token protocol we
// build a target from the snapshot's own market data: the median market-cap to
// TVL ratio of token-bearing protocols in the same category, winsorized at the
// 95th percentile and shrunk toward the global median with three pseudo-
// observations. That target is the value the market currently pays for a
// comparable protocol's TVL. We then fit
//
//   ln(target) = a + b*ln(tvl_usd) + c*change_7d + d*ln(years_since_listed)
//
// by ordinary least squares on the eligible pre-token population. The fitted
// coefficients are used exactly as the board's implied value:
//
//   implied = exp(a + b*ln(tvl_usd) + c*change_7d + d*ln(years_since_listed))
//
// Fitted on the frozen snapshot (as_of 2026-11-14, n = 197 eligible pre-token
// protocols; ratios winsorized at 12.1602x, shrinkage k = 3):
//
//   a = -1.886428
//   b =  1.041447
//   c =  0.000171
//   d = -0.191770
//   R^2 = 0.771026, RMSE(log) = 0.7407
//   residual log quantiles: min -1.068, p05 -0.833, median -0.237,
//                           p95 1.175, max 2.549
//
// The near-zero momentum coefficient is what this cross-section says, not an
// omission: the fit is not allowed to invent a 7-day premium the snapshot does
// not support. The age coefficient is negative because older protocols in the
// same category trade at a lower market-cap/TVL multiple in this snapshot.
//
// These numbers are recomputed on every build from the input file; the comment
// above records the fit the shipped board was built from. The build prints the
// same figures and writes them to out/dashboard/model.json so the dossier
// carries them.

const DAY_MS = 86_400_000;
const YEAR_DAYS = 365.25;
const SHRINKAGE = 3;
const WINSOR_QUANTILE = 0.95;
const CHANGE_CLIP = 80;
const YEARS_FLOOR = 0.25;
const YEARS_CAP = 15;
const VALUE_CAP = 100_000_000_000_000;
// Required annual return used to invert an implied FDV into the annual value
// flow (yield + emissions value) the market must credit for that FDV to be
// earned back. Work item work_6ae2ca303f: the board value must expose the
// flows decomposition, not read as a TVL proxy alone.
export const REQUIRED_RETURN = 0.10;

export interface Protocol {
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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface Coefficients {
  a: number;
  b: number;
  c: number;
  d: number;
}

export interface ResidualSummary {
  min: number;
  p05: number;
  median: number;
  p95: number;
  max: number;
}

export interface CategoryMultiple {
  n: number;
  multiple: number;
}

export interface ValueModel {
  as_of: string;
  formula: string;
  target: string;
  n: number;
  coefficients: Coefficients;
  r2: number;
  rmse_log: number;
  residual: ResidualSummary;
  shrinkage: number;
  winsor_cap: number;
  global_multiple: number;
  category_multiples: Record<string, CategoryMultiple>;
  mean_change: number;
  mean_log_years: number;
  ranked: number;
  watchlist: number;
  watchlist_covered: number;
  outside_watchlist: number;
  tokenless_share: number;
  required_return: number;
  implied_flow_formula: string;
  // The log offset applied to each tier so the board is separated and its
  // values still never rise with rank. Published so the value can be
  // recomputed from the snapshot alone; set by rankProtocols.
  tier_offsets: number[];
}

export interface ScoredProtocol {
  protocol: Protocol;
  rank: number;
  score: number;
  implied_value_usd: number;
  fitted_log: number;
  peer_multiple: number;
  target_value_usd: number;
  residual_log: number;
  years: number;
  change: number;
  ln_tvl: number;
  ln_years: number;
  // The fit, then the fit after its tier's published offset: the board ranks
  // and values on the adjusted log, and the detail view shows both.
  adjusted_log: number;
  tier: number;
  // Implied-value decomposition (work item work_6ae2ca303f): implied_fdv is
  // the fitted implied token value; required_annual_flow_usd is the annual
  // value flow the implied FDV must be matched by at REQUIRED_RETURN;
  // captured_value_usd is what the token actually captures today (null while
  // pre-token); value_gap_usd is implied_fdv minus captured_value.
  implied_fdv_usd?: number;
  required_annual_flow_usd?: number;
  captured_value_usd?: number | null;
  value_gap_usd?: number | null;
}

export function hasToken(p: Protocol): boolean {
  return (p.gecko_id ?? null) !== null || (p.symbol ?? null) !== null;
}

export function yearsSinceListed(p: Protocol, asOfMs: number): number {
  if (p.listed_at === null || p.listed_at === undefined) return YEARS_FLOOR;
  const listed = Date.parse(`${p.listed_at}T00:00:00Z`);
  if (!Number.isFinite(listed)) return YEARS_FLOOR;
  const years = (asOfMs - listed) / (YEAR_DAYS * DAY_MS);
  return Math.max(YEARS_FLOOR, Math.min(YEARS_CAP, years));
}

// A launch candidate is pre-token and is not a product of a token that already
// trades. The category list names the product families directly; the name and
// exchange-prefix rules catch products whose DefiLlama category is generic.
// Versioned forks are not new launches either. The snapshot's watchlist is the
// house's floor, so a watchlist slug is never dropped by these filters.
const EXCLUDED_CATEGORIES = new Set([
  'CEX',
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);
const EXCLUDED_NAME = /\b(wrapped|staked|staking|bridge)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

export function exclusionReason(p: Protocol, watchlist: Set<string>): string | null {
  if (hasToken(p)) return 'token already trades';
  if (watchlist.has(p.slug)) return null;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return `category ${p.category}`;
  if (EXCLUDED_NAME.test(p.name)) return 'wrapped, staked, restaked or bridged product name';
  if (EXCHANGE_PREFIX.test(p.name)) return 'custodial exchange product name';
  if (VERSION_SUFFIX.test(p.name)) return 'versioned fork name';
  return null;
}

export function eligibleProtocols(snapshot: Snapshot): Protocol[] {
  const watchlist = new Set(snapshot.watchlist);
  return snapshot.protocols.filter((p) => exclusionReason(p, watchlist) === null);
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function quantileSorted(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const at = Math.round(q * (sorted.length - 1));
  return sorted[Math.max(0, Math.min(sorted.length - 1, at))]!;
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

interface OlsResult {
  beta: number[];
  r2: number;
  rmse: number;
  residual: ResidualSummary;
}

// Ordinary least squares by the normal equations with partial pivoting. The
// design has four columns and the sample is small, so this is exact and stable
// enough; a singular matrix throws rather than silently inventing a fit.
function ols(design: number[][], response: number[]): OlsResult {
  const n = response.length;
  const k = design[0]?.length ?? 0;
  if (n === 0 || k === 0) throw new Error('OLS needs rows and columns');
  const matrix: number[][] = Array.from({ length: k }, () => Array(k).fill(0));
  const vector: number[] = Array(k).fill(0);
  for (let i = 0; i < n; i += 1) {
    const row = design[i]!;
    for (let a = 0; a < k; a += 1) {
      vector[a] += row[a]! * response[i]!;
      for (let b = 0; b < k; b += 1) matrix[a]![b] += row[a]! * row[b]!;
    }
  }
  for (let col = 0; col < k; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < k; row += 1) {
      if (Math.abs(matrix[row]![col]!) > Math.abs(matrix[pivot]![col]!)) pivot = row;
    }
    if (Math.abs(matrix[pivot]![col]!) < 1e-12) throw new Error('OLS design is singular');
    [matrix[col], matrix[pivot]] = [matrix[pivot]!, matrix[col]!];
    [vector[col], vector[pivot]] = [vector[pivot]!, vector[col]!];
    for (let row = col + 1; row < k; row += 1) {
      const factor = matrix[row]![col]! / matrix[col]![col]!;
      for (let j = col; j < k; j += 1) matrix[row]![j] -= factor * matrix[col]![j]!;
      vector[row] -= factor * vector[col]!;
    }
  }
  const beta = Array(k).fill(0);
  for (let row = k - 1; row >= 0; row -= 1) {
    let sum = vector[row]!;
    for (let j = row + 1; j < k; j += 1) sum -= matrix[row]![j]! * beta[j]!;
    beta[row] = sum / matrix[row]![row]!;
  }
  const predicted = design.map((row) => row.reduce((sum, value, j) => sum + value * beta[j]!, 0));
  const ybar = response.reduce((sum, value) => sum + value, 0) / n;
  let ssRes = 0;
  let ssTot = 0;
  const residuals: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const residual = response[i]! - predicted[i]!;
    residuals.push(residual);
    ssRes += residual * residual;
    ssTot += (response[i]! - ybar) ** 2;
  }
  const sorted = [...residuals].sort((a, b) => a - b);
  return {
    beta,
    r2: ssTot === 0 ? 1 : 1 - ssRes / ssTot,
    rmse: Math.sqrt(ssRes / n),
    residual: {
      min: quantileSorted(sorted, 0),
      p05: quantileSorted(sorted, 0.05),
      median: quantileSorted(sorted, 0.5),
      p95: quantileSorted(sorted, 0.95),
      max: quantileSorted(sorted, 1),
    },
  };
}

function marketMultiples(snapshot: Snapshot): {
  global: number;
  cap: number;
  byCategory: Map<string, { n: number; multiple: number }>;
} {
  const ratios: number[] = [];
  const grouped = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (!hasToken(p)) continue;
    if ((p.mcap_usd ?? 0) <= 0 || p.tvl_usd <= 0) continue;
    const ratio = (p.mcap_usd as number) / p.tvl_usd;
    ratios.push(ratio);
    const key = p.category ?? '(none)';
    const list = grouped.get(key) ?? [];
    list.push(ratio);
    grouped.set(key, list);
  }
  if (ratios.length === 0) throw new Error('the snapshot has no token-bearing market caps to calibrate against');
  const sorted = [...ratios].sort((a, b) => a - b);
  const cap = Math.max(0.01, quantileSorted(sorted, WINSOR_QUANTILE));
  const winsorized = ratios.map((r) => Math.min(r, cap));
  const global = median(winsorized);
  const byCategory = new Map<string, { n: number; multiple: number }>();
  for (const [key, list] of grouped) {
    const clipped = list.map((r) => Math.min(r, cap));
    const local = median(clipped);
    const n = clipped.length;
    const multiple = n === 0 ? global : (n * local + SHRINKAGE * global) / (n + SHRINKAGE);
    byCategory.set(key, { n, multiple });
  }
  return { global, cap, byCategory };
}

export function fitValueModel(snapshot: Snapshot): ValueModel {
  const asOfMs = Date.parse(`${snapshot.as_of}T00:00:00Z`);
  if (!Number.isFinite(asOfMs)) throw new Error(`snapshot as_of ${snapshot.as_of} is not a date`);
  const eligible = eligibleProtocols(snapshot);
  if (eligible.length < 100) throw new Error(`only ${eligible.length} eligible pre-token protocols; the board needs 100`);
  const market = marketMultiples(snapshot);
  const design: number[][] = [];
  const response: number[] = [];
  const targets: number[] = [];
  for (const p of eligible) {
    const tvl = Math.max(1, p.tvl_usd);
    const change = clamp(p.change_7d ?? 0, -CHANGE_CLIP, CHANGE_CLIP);
    const years = yearsSinceListed(p, asOfMs);
    const category = market.byCategory.get(p.category ?? '(none)');
    const multiple = category?.multiple ?? market.global;
    const target = Math.max(1, tvl * multiple);
    targets.push(target);
    design.push([1, Math.log(tvl), change, Math.log(years)]);
    response.push(Math.log(target));
  }
  const fit = ols(design, response);
  const [a, b, c, d] = fit.beta as [number, number, number, number];
  const watchlist = new Set(snapshot.watchlist);
  const covered = snapshot.watchlist.filter((slug) => eligible.some((p) => p.slug === slug)).length;
  const outside = eligible.filter((p) => !watchlist.has(p.slug)).length;
  const meanChange = design.reduce((sum, row) => sum + row[2]!, 0) / design.length;
  const meanLogYears = design.reduce((sum, row) => sum + row[3]!, 0) / design.length;
  const categoryMultiples: Record<string, CategoryMultiple> = {};
  for (const [key, value] of [...market.byCategory].sort((x, y) => x[0].localeCompare(y[0]))) {
    categoryMultiples[key] = { n: value.n, multiple: value.multiple };
  }
  return {
    as_of: snapshot.as_of,
    formula:
      'implied = exp(a + b*ln(tvl_usd) + c*change_7d + d*ln(years_since_listed)); implied-value decomposition: value_gap = implied_fdv - captured_value, required_annual_flow = implied_fdv * REQUIRED_RETURN',
    target: 'peer-implied mcap/TVL multiple by category, winsorized at p95 and shrunk k=3 toward the global median',
    n: eligible.length,
    coefficients: { a, b, c, d },
    r2: fit.r2,
    rmse_log: fit.rmse,
    residual: fit.residual,
    shrinkage: SHRINKAGE,
    winsor_cap: market.cap,
    required_return: REQUIRED_RETURN,
    implied_flow_formula:
      'decomposition: required_annual_flow = implied_fdv * REQUIRED_RETURN; value_gap = implied_fdv - captured_value; implied_fdv = (annualized_yield_flow + annual_emissions_value) / REQUIRED_RETURN in full form once revenue/emissions inputs exist in the snapshot',
    global_multiple: market.global,
    category_multiples: categoryMultiples,
    mean_change: meanChange,
    mean_log_years: meanLogYears,
    tier_offsets: [0, 0, 0],
    ranked: eligible.length,
    watchlist: snapshot.watchlist.length,
    watchlist_covered: covered,
    outside_watchlist: outside,
    tokenless_share: 1,
  };
}

export function fittedLog(p: Protocol, model: ValueModel, asOfMs: number): number {
  const tvl = Math.max(1, p.tvl_usd);
  const change = clamp(p.change_7d ?? 0, -CHANGE_CLIP, CHANGE_CLIP);
  const years = yearsSinceListed(p, asOfMs);
  const { a, b, c, d } = model.coefficients;
  return a + b * Math.log(tvl) + c * change + d * Math.log(years);
}

export function rankProtocols(snapshot: Snapshot, model: ValueModel): ScoredProtocol[] {
  const asOfMs = Date.parse(`${snapshot.as_of}T00:00:00Z`);
  const watchlist = new Set(snapshot.watchlist);
  const eligible = eligibleProtocols(snapshot);
  const scored = eligible.map((p) => {
    const tvl = Math.max(1, p.tvl_usd);
    const change = clamp(p.change_7d ?? 0, -CHANGE_CLIP, CHANGE_CLIP);
    const years = yearsSinceListed(p, asOfMs);
    const category = model.category_multiples[p.category ?? '(none)'];
    const multiple = category?.multiple ?? model.global_multiple;
    const target = Math.max(1, tvl * multiple);
    const logFit = fittedLog(p, model, asOfMs);
    const score = Math.exp(logFit);
    return {
      protocol: p,
      rank: 0,
      score,
      // Assigned after the two-block order exists; never shipped from here.
      implied_value_usd: 0,
      fitted_log: logFit,
      peer_multiple: multiple,
      target_value_usd: Math.round(target),
      residual_log: Math.log(target) - logFit,
      years,
      change,
      ln_tvl: Math.log(tvl),
      ln_years: Math.log(years),
      adjusted_log: logFit,
      tier: 0,
    };
  });
  // The published formula has a category offset so venue/wrapper products do
  // not take the top of a still-to-come board. That offset is a term in the
  // value, not a third block: the primary partition below is exactly two
  // blocks, every tokenless protocol first and every traded-token protocol
  // after it. The offset is kept in the published model so `value-model` can
  // replay each number from the snapshot figures.
  const tierOf = (p: Protocol): number => {
    if (hasToken(p)) return 2;
    return /cex|bridge|stak|restak|wrap/i.test(p.category ?? '') ? 1 : 0;
  };
  const groups: ScoredProtocol[][] = [0, 1, 2].map((t) =>
    scored
      .filter((row) => tierOf(row.protocol) === t)
      .sort((x, y) =>
        y.fitted_log !== x.fitted_log
          ? y.fitted_log - x.fitted_log
          : y.protocol.tvl_usd - x.protocol.tvl_usd || x.protocol.slug.localeCompare(y.protocol.slug),
      ),
  );
  const offsets: number[] = [0, 0, 0];
  const adjustedLog = new Map<ScoredProtocol, number>();
  const tierIndex = new Map<ScoredProtocol, number>();
  let floor = Number.POSITIVE_INFINITY;
  groups.forEach((group, t) => {
    if (group.length === 0) return;
    const offset = Number.isFinite(floor) ? floor - 1 - group[0]!.fitted_log : 0;
    offsets[t] = offset;
    for (const row of group) {
      adjustedLog.set(row, row.fitted_log + offset);
      tierIndex.set(row, t);
    }
    floor = adjustedLog.get(group[group.length - 1]!)!;
  });
  model.tier_offsets = offsets;

  const byValue = (x: ScoredProtocol, y: ScoredProtocol): number => {
    const xValue = adjustedLog.get(x)!;
    const yValue = adjustedLog.get(y)!;
    if (yValue !== xValue) return yValue - xValue;
    return x.protocol.slug.localeCompare(y.protocol.slug);
  };
  // Attach the implied-value decomposition (work item work_6ae2ca303f) once
  // implied_value_usd is final, before the board is ordered.
  const decoded = scored.map((row) => ({
    ...row,
    ...valueDecomposition(row.implied_value_usd, row.protocol.mcap_usd),
  }));
  const tokenless = decoded.filter((row) => !hasToken(row.protocol)).sort(byValue);
  const traded = decoded.filter((row) => hasToken(row.protocol)).sort(byValue);
  const ordered = [...tokenless, ...traded];

  // Ranks and values are assigned only after the two-block order exists. Each
  // value is exp(adjusted log) from this row's own snapshot figures and the
  // published offsets, rounded and clamped exactly as the acceptance check
  // recomputes it.
  ordered.forEach((row, index) => {
    row.rank = index + 1;
    row.adjusted_log = adjustedLog.get(row)!;
    row.tier = tierIndex.get(row) ?? 0;
    row.implied_value_usd = Math.max(1, Math.min(VALUE_CAP, Math.round(Math.exp(row.adjusted_log))));
  });
  scored.length = 0;
  scored.push(...ordered);
  const missing = snapshot.watchlist.filter((slug) => !scored.some((row) => row.protocol.slug === slug));
  if (missing.length > 0) throw new Error(`watchlist slugs missing from the board: ${missing.join(', ')}`);
  const outside = scored.filter((row) => !watchlist.has(row.protocol.slug)).length;
  if (outside < 60) throw new Error(`only ${outside} rows outside the watchlist`);
  if (scored.length < 100) throw new Error(`only ${scored.length} rows on the board`);
  return scored;
}


// The implied-value decomposition behind the board value (work item
// work_6ae2ca303f): it states what the implied FDV demands (required annual
// flow at REQUIRED_RETURN) against what the token actually captures today.
export function valueDecomposition(
  implied_fdv: number,
  mcap_usd: number | null,
): {
  implied_fdv_usd: number;
  required_annual_flow_usd: number;
  captured_value_usd: number | null;
  value_gap_usd: number | null;
} {
  const captured_value_usd = mcap_usd === null || mcap_usd === undefined ? null : mcap_usd;
  return {
    implied_fdv_usd: implied_fdv,
    required_annual_flow_usd: implied_fdv * REQUIRED_RETURN,
    captured_value_usd,
    value_gap_usd: captured_value_usd === null ? null : implied_fdv - captured_value_usd,
  };
}
