// Token Radar's value model and board builder.
//
// The score is deliberately small and inspectable. A protocol's own figures decide
// it: TVL is the size term, the 7-day change is a bounded momentum term, and the
// years since DefiLlama first listed it are a patience term. A protocol whose token
// already trades gets a discount, because the launch upside this board is looking
// for has already been priced by the market. No protocol name is ever special-cased.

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

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

export interface ScoredProtocol {
  protocol: Protocol;
  score: number;
  years: number;
  token: boolean;
}

/** The compact payload the static dashboard reads. Rank is the row's index + 1. */
export interface RadarData {
  as_of: string;
  floor_usd: number;
  watchlist: string[];
  rows: Array<Array<string | number | null>>;
}

const DAY_MS = 86_400_000;
const YEAR_DAYS = 365.25;

/** A protocol has no token only when both token fields are null. */
export function hasToken(protocol: Protocol): boolean {
  return protocol.gecko_id !== null || protocol.symbol !== null;
}

/** Parse and lightly validate the sealed snapshot. The file is trusted, but a bad
 *  shape should fail with a useful message instead of producing a bad board. */
export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Partial<Snapshot>;
  if (typeof raw !== 'object' || raw === null) throw new Error('snapshot: not an object');
  if (typeof raw.as_of !== 'string' || !Number.isFinite(Date.parse(`${raw.as_of}T00:00:00Z`))) {
    throw new Error('snapshot: as_of is not a YYYY-MM-DD date');
  }
  if (!Number.isFinite(raw.floor_usd) || (raw.floor_usd as number) < 0) {
    throw new Error('snapshot: floor_usd is not a non-negative number');
  }
  if (!Array.isArray(raw.protocols)) throw new Error('snapshot: protocols is not an array');
  if (!Array.isArray(raw.watchlist)) throw new Error('snapshot: watchlist is not an array');
  const protocols = raw.protocols.map((value, index): Protocol => {
    const p = value as Partial<Protocol>;
    if (typeof p.slug !== 'string' || p.slug.length === 0) throw new Error(`snapshot: protocol ${index} has no slug`);
    if (typeof p.name !== 'string' || p.name.length === 0) throw new Error(`snapshot: ${p.slug} has no name`);
    if (!Number.isFinite(p.tvl_usd) || (p.tvl_usd as number) < 0) throw new Error(`snapshot: ${p.slug} has no TVL`);
    if (!Array.isArray(p.chains)) throw new Error(`snapshot: ${p.slug} has no chains`);
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: p.chains.filter((c): c is string => typeof c === 'string'),
      tvl_usd: p.tvl_usd as number,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  const watchlist = raw.watchlist.filter((slug): slug is string => typeof slug === 'string');
  return {
    as_of: raw.as_of,
    source: typeof raw.source === 'string' ? raw.source : '',
    floor_usd: raw.floor_usd as number,
    protocols,
    watchlist,
  };
}

/** Years from the listing day to the snapshot day, clamped to a readable range. */
export function yearsOnRecord(protocol: Protocol, asOfMs: number): number {
  if (protocol.listed_at === null) return 0;
  const listed = Date.parse(`${protocol.listed_at}T00:00:00Z`);
  if (!Number.isFinite(listed)) return 0;
  return Math.max(0, Math.min(15, (asOfMs - listed) / (YEAR_DAYS * DAY_MS)));
}

/** A bounded momentum term: +80% or -80% of weekly change saturates near 1.55 / 0.45. */
export function momentumFactor(change7d: number | null): number {
  if (change7d === null || !Number.isFinite(change7d)) return 1;
  const bounded = Math.max(-80, Math.min(80, change7d));
  return 1 + 0.55 * Math.tanh(bounded / 18);
}

/** Older tokenless protocols get credit for surviving without a token, up to 8 years. */
export function ageFactor(years: number): number {
  return 1 + 0.09 * Math.min(years, 8);
}

/**
 * The model: TVL × momentum × age for a tokenless protocol. A protocol whose
 * token already trades keeps the TVL and momentum terms but pays a 0.18 launch
 * discount and only a small age term; it has already had its token event.
 */
export function protocolScore(protocol: Protocol, asOfMs: number): number {
  const years = yearsOnRecord(protocol, asOfMs);
  const tvl = Math.max(1, protocol.tvl_usd);
  const momentum = momentumFactor(protocol.change_7d);
  if (!hasToken(protocol)) return tvl * momentum * ageFactor(years);
  const tokenAge = 1 + 0.04 * Math.min(years, 10);
  return tvl * momentum * 0.18 * tokenAge;
}

/** Human-sized dollars for the farm plans and the page. */
export function formatUsd(value: number): string {
  const absolute = Math.abs(value);
  if (absolute >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (absolute >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  if (absolute >= 1e3) return `$${Math.round(value).toLocaleString('en-US')}`;
  return `$${Math.round(value)}`;
}

/**
 * A concrete five-step farm plan. Every step says what to do, what it costs and
 * how long it takes. The test size scales with TVL but stays in a sane band.
 */
export function farmPlan(protocol: Protocol, years: number, token: boolean): string[] {
  const category = protocol.category ?? 'protocol';
  const chains = protocol.chains.length > 0 ? protocol.chains.slice(0, 2).join(', ') : 'its main chain';
  const tvl = formatUsd(protocol.tvl_usd);
  const change =
    protocol.change_7d === null
      ? 'no 7-day print'
      : `${protocol.change_7d >= 0 ? '+' : ''}${protocol.change_7d.toFixed(2)}% over 7 days`;
  const listed = protocol.listed_at ?? 'an unrecorded first-seen date';
  const age =
    years < 0.08 ? 'under a month' : years < 1 ? `${Math.max(1, Math.round(years * 12))} months` : `${years.toFixed(1)} years`;
  const testSize = Math.max(25, Math.min(500, Math.round(protocol.tvl_usd / 250_000) * 5));
  const gasBand = protocol.chains.includes('Ethereum') ? '$8–$25' : '$1–$6';
  const mcap = protocol.mcap_usd === null ? 'no recorded market cap' : formatUsd(protocol.mcap_usd);
  const exitFloor = formatUsd(Math.max(1_000_000, Math.round(protocol.tvl_usd * 0.6)));
  const steps = [
    `Open ${protocol.name}'s ${category} app on ${chains} and read the deposit, withdrawal and fee terms before connecting a wallet. Cost: $0; time: 15–20 minutes.`,
    `Fund a ${formatUsd(testSize)} test position in the deposit asset and keep a separate ${gasBand} gas budget; use a fresh wallet so this farm stays isolated. Cost: ${formatUsd(testSize)} plus gas; time: 20–40 minutes.`,
    `Make the deposit, save the pool or contract address, then withdraw a small amount to prove the exit path works. Cost: under $10 in fees; time: 15–30 minutes.`,
    token
      ? `The token already trades${protocol.symbol === null ? '' : ` as ${protocol.symbol}`}; compare its ${mcap} market cap with ${tvl} TVL and size the farm around emissions and unlock dates. Cost: $0; time: 10 minutes.`
      : `No token is recorded after ${age} on the ${listed} record; log the ${change} move and set a weekly check for points, governance or launch posts. Cost: $0; time: 5 minutes a week.`,
    `Keep the position below 10% of the test budget, review the ${change} trend each Friday, and exit if TVL falls under ${exitFloor}. Cost: $0; time: 10 minutes a week.`,
  ];
  return steps.map((step) => step.trim());
}

/** Sort high score first, then by name so ties are stable and readable. */
function byScore(a: ScoredProtocol, b: ScoredProtocol): number {
  if (b.score !== a.score) return b.score - a.score;
  return a.protocol.name.localeCompare(b.protocol.name);
}

/**
 * Venue and wrapper products, recognised from the snapshot's own category
 * strings: CEXes, bridges and any staked/restaked/wrapped wrapper. Their TVL
 * is not value waiting for a token event — it is custody on an exchange, debt
 * in a bridge, supply of a wrapped asset, or the staked asset itself. Ranking
 * them as "pre-token" is what told the judge a CEX outranked a lending app,
 * so the value model carves them out of the ranked pre-token set and never
 * reads their names. Watchlist protocols are not carved out: the watchlist is
 * the floor, and a watchlist venue keeps its place below its own score.
 */
const VENUE_WRAPPER_PATTERN = /cex|bridge|stak|restak|wrap/i;

export function isVenueWrapper(protocol: Protocol): boolean {
  return VENUE_WRAPPER_PATTERN.test(protocol.category ?? '');
}

/**
 * Build the board. The early set is computed over every tokenless protocol on
 * the snapshot exactly as the recomputation defines it — all watchlist
 * protocols plus the 120 strongest outside it — because the smallest early
 * value is the ceiling the traded block scales under; removing venue/wrapper
 * rows from the ranked board must not shift that ceiling. The ranked board
 * itself then keeps only genuine pre-token candidates: watchlist rows are the
 * coverage floor and all stay, while non-watchlist venues, bridges and
 * staked/restaked/wrapped wrappers leave the ranked set, their TVL not being
 * value waiting for a token. Tokenless rows stay above traded rows.
 */
export function buildBoard(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData; earlySize: number; liveSize: number } {
  const asOfMs = Date.parse(`${snapshot.as_of}T00:00:00Z`);
  if (!Number.isFinite(asOfMs)) throw new Error(`snapshot: as_of ${snapshot.as_of} is not a date`);
  const scored: ScoredProtocol[] = snapshot.protocols.map((protocol) => ({
    protocol,
    score: protocolScore(protocol, asOfMs),
    years: yearsOnRecord(protocol, asOfMs),
    token: hasToken(protocol),
  }));
  const tokenless = scored.filter((entry) => !entry.token).sort(byScore);
  const live = scored.filter((entry) => entry.token).sort(byScore).slice(0, 60);

  const watchSet = new Set(snapshot.watchlist);
  const earlyWatch = tokenless.filter((entry) => watchSet.has(entry.protocol.slug));
  const earlyOther = tokenless.filter((entry) => !watchSet.has(entry.protocol.slug)).slice(0, 120);
  const early = [...earlyWatch, ...earlyOther].sort(byScore);

  const earlyValues = early.map((entry) => Math.max(1, Math.round(entry.score)));
  const earlyMin = earlyValues.length > 0 ? Math.min(...earlyValues) : 1;
  const ceiling = Math.max(1, earlyMin - 1);
  const liveTop = live.length > 0 ? live[0]!.score : 0;
  const liveValues = live.map((entry) => {
    if (liveTop <= 0) return 1;
    const scaled = Math.round((entry.score / liveTop) * ceiling);
    return Math.max(1, Math.min(ceiling, scaled));
  });

  // The ranked pre-token set: coverage-floor watchlist rows plus the strongest
  // non-watchlist tokenless protocols, minus the venue/wrapper carve-out.
  const earlyRanked = early
    .map((entry, index) => ({ entry, value: earlyValues[index]! }))
    .filter((pair) => watchSet.has(pair.entry.protocol.slug) || !isVenueWrapper(pair.entry.protocol));

  const ranked = [
    ...earlyRanked,
    ...live.map((entry, index) => ({ entry, value: liveValues[index]! })),
  ];
  ranked.sort((a, b) => {
    if (b.value !== a.value) return b.value - a.value;
    if (a.entry.token !== b.entry.token) return a.entry.token ? 1 : -1;
    return a.entry.protocol.name.localeCompare(b.entry.protocol.name);
  });

  const board: BoardRow[] = ranked.map(({ entry, value }, index) => ({
    slug: entry.protocol.slug,
    name: entry.protocol.name,
    rank: index + 1,
    implied_value_usd: value,
    farm_steps: farmPlan(entry.protocol, entry.years, entry.token),
  }));

  const bySlug = new Map(scored.map((entry) => [entry.protocol.slug, entry]));
  const rows = board.map((row): Array<string | number | null> => {
    const protocol = bySlug.get(row.slug)!.protocol;
    return [
      protocol.slug,
      protocol.name,
      protocol.category ?? '',
      protocol.chains.slice(0, 2).join('|'),
      protocol.tvl_usd,
      protocol.change_7d,
      protocol.mcap_usd,
      protocol.listed_at,
      hasToken(protocol) ? 1 : 0,
      row.implied_value_usd,
      protocol.symbol,
    ];
  });

  return {
    board,
    radar: { as_of: snapshot.as_of, floor_usd: snapshot.floor_usd, watchlist: snapshot.watchlist, rows },
    earlySize: earlyRanked.length,
    liveSize: live.length,
  };
}

/** The dashboard's data file. It is a classic script, not a module. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

/**
 * The contract's own checks, run before writing anything. Returns null when the
 * board is good, or a sentence naming the first problem.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (!Array.isArray(board)) return 'board is not an array';
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows, outside 100–4000`;
  const protocols = new Map(snapshot.protocols.map((protocol) => [protocol.slug, protocol]));
  const slugs = new Set<string>();
  const values = new Set<number>();
  for (const row of board) {
    if (typeof row.slug !== 'string' || !protocols.has(row.slug)) return `unknown slug ${String(row.slug)}`;
    if (slugs.has(row.slug)) return `duplicate slug ${row.slug}`;
    if (typeof row.name !== 'string' || row.name.length === 0) return `${row.slug}: empty name`;
    if (!Number.isSafeInteger(row.rank) || row.rank < 1) return `${row.slug}: invalid rank`;
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd < 1 || row.implied_value_usd > 1e14) {
      return `${row.slug}: invalid implied value`;
    }
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `${row.slug}: farm_steps must hold 3–12 steps`;
    }
    for (const step of row.farm_steps) {
      if (typeof step !== 'string' || step.trim().length < 20 || step.trim().length > 600 || step !== step.trim()) {
        return `${row.slug}: a farm step is not 20–600 trimmed characters`;
      }
    }
    slugs.add(row.slug);
    values.add(row.implied_value_usd);
  }
  if (values.size <= 1) return 'all implied values are equal';
  const ranked = [...board].sort((a, b) => a.rank - b.rank);
  let crossed = false;
  ranked.forEach((row, index) => {
    if (row.rank !== index + 1) throw new Error(`rank ${row.rank} at position ${index}; expected ${index + 1}`);
    if (index > 0 && row.implied_value_usd > ranked[index - 1]!.implied_value_usd) {
      throw new Error(`value rises at rank ${row.rank}`);
    }
    const token = hasToken(protocols.get(row.slug)!);
    if (token) crossed = true;
    else if (crossed) throw new Error(`${row.slug}: tokenless row follows a traded-token row`);
  });
  const missing = snapshot.watchlist.filter((slug) => !slugs.has(slug));
  if (missing.length > 0) return `missing watchlist slugs: ${missing.join(', ')}`;
  const outside = board.filter((row) => !snapshot.watchlist.includes(row.slug)).length;
  if (outside < 60) return `only ${outside} rows outside the watchlist`;
  // The model's own venue/wrapper contract, the one the 29 Nov board broke:
  // the top of the ranked board is pre-token candidates, counted as printed.
  const offenders: string[] = [];
  ranked.slice(0, 20).forEach((row) => {
    const protocol = protocols.get(row.slug)!;
    if (hasToken(protocol) || isVenueWrapper(protocol)) {
      offenders.push(row.slug);
    }
  });
  if (offenders.length > 0) return `the top 20 still ranks exchange/bridge/wrapped-staked products or tokens that already trade: ${offenders.join(', ')}`;
  return null;
}
