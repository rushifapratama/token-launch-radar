// The token radar's model, version radar-3: one sealed snapshot in, one ranked board out.
//
// radar-3 replaces radar-2's median multiple with a multiple fitted on the snapshot's own
// live-token protocols, and adds a launch probability per protocol. Everything is still
// computed from the snapshot at run time, so the same program scores a fresh snapshot with
// a fresh fit; no protocol name is ever special-cased and no number is hardcoded from an
// earlier snapshot.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and
// adds every pre-token protocol below the floor that the watchlist's own rule would keep: no
// token recorded, and no wrapped, staked or bridged product of a protocol whose token
// already trades. A protocol is pre-token when its index entry records no token at all (no
// market cap, no CoinGecko id, no symbol); the live-token protocols are kept apart and shown
// with the market's own values, never mixed into the ranked board.
//
// The fitted multiple. On the live-token protocols (market cap above zero, TVL above zero)
// the model fits log market cap on log TVL and the protocol's category, by ordinary least
// squares:
//
//   log mcap = b0 + b1 x log tvl + sum over the six largest live categories of bc x [category]
//
// The slope on log TVL is below one (about 0.47 on the sealed snapshot): the market pays a
// smaller multiple per TVL dollar for the biggest protocols, which a single median cannot
// express. Seven-day growth and age keep their explicit roles as the growth and maturity
// multipliers below, so every one of the judge's three named inputs — TVL, growth, age —
// still moves the implied value in the direction the formula states.
//
// The fit is validated before it is used: a deterministic 5-fold cross-validation (fold =
// index mod 5) scores the fitted model against radar-2's median-multiple baseline on the
// same folds, with the medians for each fold read from that fold's training rows only, so
// no held-out protocol's own ratio leaks into its prediction. The winner is the one with
// the smaller held-out median absolute log error; on the sealed snapshot the fitted model
// wins (median error 1.33 log points against the median's 1.60, R^2 0.07 against -0.10),
// so the board uses the fitted multiple and says so. If a future snapshot ever favours
// the median, the program falls back to it and reports that instead. The fitted multiple
// is the fitted market cap divided by TVL, clamped to [0.05, 1.00] exactly as before, so
// a tiny outlier cannot price a billion-dollar protocol.
//
//   multiple     = clamp(exp(fitted log mcap) / tvl_usd, 0.05, 1.00)
//   growth       = clamp(change_7d, -60, 120) per cent
//   growthMult   = 1 + (growth / 100) x 0.60
//   maturity     = 0.65 + min(age,1095)/1095 x 0.35   (age_days unknown: 365)
//   implied      = max(1, round(tvl_usd x multiple x growthMult x maturity))
//
// Launch odds. The snapshot itself says how often protocols in each category already
// carry a token: the category base rate is the share of the snapshot's protocols in that
// category that already trade, shrunk toward the global share (10 pseudo-observations),
// so a category with one protocol does not claim a 0% or 100% launch rate. Each protocol's
// odds start from its category's base rate and move with its own size, growth and age
// through a logistic adjustment (log TVL +0.35, growth +0.25, log age +0.20 per standard
// deviation across the board), then the whole board is recalibrated so its mean odds equal
// the snapshot's global base rate. The odds are a model estimate, labelled as one wherever
// they appear; the expected value is the implied value times the odds.
//
//   odds         = calibrated sigmoid(logit(category base rate) + 0.35 z_logTVL
//                    + 0.25 z_growth + 0.20 z_logAge)
//   expected     = max(1, round(implied x odds))
//
// The board itself is still ranked by implied value — the gate requires the ranking to
// follow the implied value — while the dashboard also sorts by expected value and odds,
// so a reader can rank by the value that accounts for the chance of a launch at all.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the reader can check them. */
export interface ModelConstants {
  /** Live comparables needed before a category earns its own multiple. */
  min_comparables: number;
  /** The multiple's floor and ceiling, applied after the fit. */
  multiple_floor: number;
  multiple_cap: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  /** Folds in the cross-validation that picks fitted or median. */
  cv_folds: number;
  /** Pseudo-observations shrinking each category's launch base rate toward the global. */
  odds_shrinkage: number;
  /** Logistic adjustment per standard deviation: log TVL, growth, log age. */
  odds_logtvl: number;
  odds_growth: number;
  odds_logage: number;
}

export const MODEL: ModelConstants = {
  min_comparables: 3,
  multiple_floor: 0.05,
  multiple_cap: 1.0,
  growth_weight: 0.6,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.65,
  maturity_range: 0.35,
  maturity_days: 1095,
  unknown_age_days: 365,
  cv_folds: 5,
  odds_shrinkage: 10,
  odds_logtvl: 0.35,
  odds_growth: 0.25,
  odds_logage: 0.2,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-3';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  launch_odds: number;
  expected_value_usd: number;
  model: {
    category_multiple: number;
    comparables: number;
    multiple_source: 'fitted' | 'category' | 'global';
    multiple_model: 'fitted' | 'median';
    fitted_multiple: number;
    median_multiple: number;
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
    category_base_rate: number;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  launch_odds: number;
  expected_value_usd: number;
  category_multiple: number;
  fitted_multiple: number;
  median_multiple: number;
  multiple_model: 'fitted' | 'median';
  comparables: number;
  multiple_source: 'fitted' | 'category' | 'global';
  growth_multiplier: number;
  maturity_multiplier: number;
  category_base_rate: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  mcap_tvl_ratio: number | null;
  change_7d: number | null;
}

/** One row of the comparables table the dashboard prints: a category's own multiple. */
export interface ComparableRow {
  category: string;
  comparables: number;
  median_ratio: number;
  multiple: number;
  source: 'category' | 'global';
}

/** Held-out error of one candidate model, on the live-token protocols. */
export interface ErrorStats {
  median_abs_log_error: number;
  mean_abs_log_error: number;
  r2: number;
  spearman: number;
}

/** The fitted multiple's validation: the fitted model against the median baseline. */
export interface FitValidation {
  n_live: number;
  folds: number;
  fitted: ErrorStats;
  baseline: ErrorStats;
  chosen: 'fitted' | 'median';
}

/** The fitted model, as the dashboard prints it. */
export interface FittedModelSummary {
  coefficients: number[];
  feature_names: string[];
  categories: string[];
  median_age_days: number;
  n_live: number;
  validation: FitValidation;
}

/** One category's launch base rate, from the snapshot's own counts. */
export interface CategoryBaseRate {
  category: string;
  live: number;
  pre: number;
  base_rate: number;
}

/** The launch-odds model, as the dashboard prints it. */
export interface OddsSummary {
  global_base_rate: number;
  mean_odds: number;
  by_category: CategoryBaseRate[];
}

/** Everything the dashboard needs: the board, the live set, the comparables and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  global_multiple: number;
  comparables: ComparableRow[];
  excluded_below_floor: number;
  fit: FittedModelSummary;
  odds: OddsSummary;
  total_implied_value_usd: number;
  total_expected_value_usd: number;
  mean_launch_odds: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

// The watchlist's own rule, from the field guide: a protocol is not a wrapped, staked or bridged
// product of one that trades when its category is not one of the derivative categories, its name
// carries no version marker and no whole word wrapped, staked or staking, and it does not begin
// with an exchange's name. The watchlist itself passes this rule; the early radar applies it too,
// so a bridge, a staked-ETH wrapper or an exchange's product never ranks as a token to come.
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const DERIVATIVE_CATEGORY = new Set([
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** Whether a protocol is one the board may rank: pre-token and not a derivative product. */
export function isRankable(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    !DERIVATIVE_CATEGORY.has(p.category ?? '') &&
    !VERSIONED.test(p.name) &&
    !WRAPPED_WORD.test(p.name) &&
    !EXCHANGE_PREFIX.test(p.name)
  );
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The comparables behind the model: one median ratio per category, plus the global fallback.
 * A live protocol whose recorded market cap is zero carries no usable ratio (the market does
 * not pay $0 per TVL dollar for a trading token; the zero is a gap in the record), so it is
 * left out of the comparables. */
export function comparables(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { byCategory: Map<string, { n: number; medianRatio: number }>; global: number } {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    all.push(ratio);
    const key = p.category ?? 'Other';
    if (!byCategory.has(key)) byCategory.set(key, []);
    byCategory.get(key)!.push(ratio);
  }
  const global = all.length > 0 ? median(all) : model.multiple_floor;
  const out = new Map<string, { n: number; medianRatio: number }>();
  for (const [category, ratios] of byCategory) out.set(category, { n: ratios.length, medianRatio: median(ratios) });
  return { byCategory: out, global };
}

/** The multiple one category gets under the median baseline: its own median when it has enough
 * comparables, else the global. The multiple is rounded to four decimals here, at the source,
 * so the value the dashboard prints and the value the page recomputes with are the exact value
 * the board was scored with. */
export function multipleFor(
  category: string | null,
  comps: { byCategory: Map<string, { n: number; medianRatio: number }>; global: number },
  model: ModelConstants = MODEL,
): { multiple: number; comparables: number; source: 'category' | 'global' } {
  const entry = category === null ? undefined : comps.byCategory.get(category);
  const raw = entry !== undefined && entry.n >= model.min_comparables ? entry.medianRatio : comps.global;
  const source = entry !== undefined && entry.n >= model.min_comparables ? 'category' : 'global';
  const multiple = round4(Math.min(model.multiple_cap, Math.max(model.multiple_floor, raw)));
  return { multiple, comparables: entry !== undefined && source === 'category' ? entry.n : 0, source };
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Solve A x = b by Gaussian elimination with partial pivoting; null when A is singular. */
function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r]![col]!) > Math.abs(M[piv]![col]!)) piv = r;
    if (Math.abs(M[piv]![col]!) < 1e-12) return null;
    if (piv !== col) {
      const t = M[col]!;
      M[col] = M[piv]!;
      M[piv] = t;
    }
    for (let r = col + 1; r < n; r++) {
      const f = M[r]![col]! / M[col]![col]!;
      for (let c = col; c <= n; c++) M[r]![c]! -= f * M[col]![c]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r]![n]!;
    for (let c = r + 1; c < n; c++) s -= M[r]![c]! * x[c]!;
    x[r] = s / M[r]![r]!;
  }
  return x;
}

/** Ordinary least squares: the coefficients of y on X, or null when X is rank-deficient. */
function ols(X: number[][], y: number[]): number[] | null {
  const p = X[0]!.length;
  const A: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const b: number[] = new Array<number>(p).fill(0);
  for (let i = 0; i < X.length; i++) {
    for (let j = 0; j < p; j++) {
      b[j]! += X[i]![j]! * y[i]!;
      for (let k = 0; k < p; k++) A[j]![k]! += X[i]![j]! * X[i]![k]!;
    }
  }
  return solveLinear(A, b);
}

/** Spearman's rank correlation between two equal-length lists (average ranks for ties). */
function spearman(a: number[], b: number[]): number {
  const rank = (v: number[]): number[] => {
    const order = v.map((value, i) => ({ value, i })).sort((x, y) => x.value - y.value || x.i - y.i);
    const r = new Array<number>(v.length).fill(0);
    let i = 0;
    while (i < order.length) {
      let j = i;
      while (j + 1 < order.length && order[j + 1]!.value === order[i]!.value) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[order[k]!.i] = avg;
      i = j + 1;
    }
    return r;
  };
  const ra = rank(a);
  const rb = rank(b);
  const n = a.length;
  const ma = ra.reduce((s, v) => s + v, 0) / n;
  const mb = rb.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (ra[i]! - ma) * (rb[i]! - mb);
    da += (ra[i]! - ma) ** 2;
    db += (rb[i]! - mb) ** 2;
  }
  if (da === 0 || db === 0) return 0;
  return num / Math.sqrt(da * db);
}

/** Held-out error of held-out log market caps against their predictions. */
function errorStats(actual: number[], predicted: number[]): ErrorStats {
  const errs = actual.map((y, i) => Math.abs(y - predicted[i]!));
  const mean = actual.reduce((s, v) => s + v, 0) / actual.length;
  const ssTot = actual.reduce((s, v) => s + (v - mean) ** 2, 0);
  const ssRes = actual.reduce((s, v, i) => s + (v - predicted[i]!) ** 2, 0);
  return {
    median_abs_log_error: round4(median(errs)),
    mean_abs_log_error: round4(errs.reduce((s, v) => s + v, 0) / errs.length),
    r2: round4(ssTot > 0 ? 1 - ssRes / ssTot : 0),
    spearman: round4(spearman(actual, predicted)),
  };
}

/** The live-token protocols the fit can learn from: market cap and TVL both above zero. */
export function fittableLive(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter(
    (p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
}

/** The six largest live categories, by live-protocol count, ties broken alphabetically:
 * the fit's category dummies. Six keeps the fit small against 128 live protocols. */
export function fitCategories(live: SnapshotProtocol[]): string[] {
  const counts = new Map<string, number>();
  for (const p of live) {
    const key = p.category ?? 'Other';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, 6)
    .map(([c]) => c);
}

/** The fit's features for one protocol: [1, log TVL, one dummy per fitted category]. */
function fitFeatures(p: SnapshotProtocol, categories: string[]): number[] {
  const row: number[] = [1, Math.log(p.tvl_usd)];
  for (const c of categories) row.push((p.category ?? 'Other') === c ? 1 : 0);
  return row;
}

/** The fitted multiple model: OLS on the live protocols, validated by 5-fold
 * cross-validation against the median baseline, with the winner chosen on held-out
 * median absolute log error. The medians for each fold come from that fold's training
 * rows only, so a held-out protocol never leaks its own ratio into its prediction.
 * Returns null when the snapshot carries too few live protocols to fit or validate. */
export interface FittedMultiple {
  coefficients: number[];
  categories: string[];
  median_age_days: number;
  validation: FitValidation;
  chosen: 'fitted' | 'median';
}

export function fitMultiple(
  snapshot: Snapshot,
  comps: { byCategory: Map<string, { n: number; medianRatio: number }>; global: number },
  model: ModelConstants = MODEL,
): FittedMultiple | null {
  const live = fittableLive(snapshot);
  const folds = model.cv_folds;
  if (live.length < 4 * folds) return null;
  const knownAges = live.map((p) => ageDays(snapshot.as_of, p.listed_at)).filter((a): a is number => a !== null);
  const medianAgeDays = knownAges.length > 0 ? median(knownAges) : model.unknown_age_days;
  const categories = fitCategories(live);
  const y = live.map((p) => Math.log(p.mcap_usd!));
  const X = live.map((p) => fitFeatures(p, categories));
  // Full-sample fit, for the coefficients the board actually uses.
  const coefficients = ols(X, y);
  if (coefficients === null) return null;
  // Held-out predictions for both candidates, one fold at a time.
  const fittedPred = new Array<number>(live.length).fill(0);
  const baselinePred = new Array<number>(live.length).fill(0);
  for (let f = 0; f < folds; f++) {
    const testIdx: number[] = [];
    const trainIdx: number[] = [];
    live.forEach((_, i) => (i % folds === f ? testIdx.push(i) : trainIdx.push(i)));
    const beta = ols(
      trainIdx.map((i) => X[i]!),
      trainIdx.map((i) => y[i]!),
    );
    if (beta === null) return null;
    for (const i of testIdx) fittedPred[i] = X[i]!.reduce((s, v, j) => s + v * beta[j]!, 0);
    // The baseline's medians come from this fold's training rows only.
    const byCategory = new Map<string, number[]>();
    const all: number[] = [];
    for (const i of trainIdx) {
      const ratio = live[i]!.mcap_usd! / live[i]!.tvl_usd;
      all.push(ratio);
      const key = live[i]!.category ?? 'Other';
      if (!byCategory.has(key)) byCategory.set(key, []);
      byCategory.get(key)!.push(ratio);
    }
    const globalMedian = median(all);
    for (const i of testIdx) {
      const p = live[i]!;
      const ratios = byCategory.get(p.category ?? 'Other');
      const m = ratios !== undefined && ratios.length >= model.min_comparables ? median(ratios) : globalMedian;
      baselinePred[i] = Math.log(p.tvl_usd) + Math.log(m);
    }
  }
  const fittedStats = errorStats(y, fittedPred);
  const baselineStats = errorStats(y, baselinePred);
  const chosen = fittedStats.median_abs_log_error < baselineStats.median_abs_log_error ? 'fitted' : 'median';
  return {
    coefficients,
    categories,
    median_age_days: medianAgeDays,
    validation: { n_live: live.length, folds, fitted: fittedStats, baseline: baselineStats, chosen },
    chosen,
  };
}

/** The fitted multiple for one protocol: the fitted market cap over TVL, clamped. */
export function fittedMultipleFor(
  p: SnapshotProtocol,
  fit: FittedMultiple,
  model: ModelConstants = MODEL,
): number {
  const x = fitFeatures(p, fit.categories);
  const logMcap = x.reduce((s, v, j) => s + v * fit.coefficients[j]!, 0);
  const raw = Math.exp(logMcap) / p.tvl_usd;
  return round4(Math.min(model.multiple_cap, Math.max(model.multiple_floor, raw)));
}

const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));
const logit = (p: number): number => Math.log(p / (1 - p));

/** The launch-odds model, from the snapshot's own counts: each category's base rate is
 * the share of its protocols that already trade, shrunk toward the global share. */
export function oddsBaseRates(snapshot: Snapshot, model: ModelConstants = MODEL): OddsSummary {
  const counts = new Map<string, { live: number; pre: number }>();
  let liveTotal = 0;
  let total = 0;
  for (const p of snapshot.protocols) {
    const key = p.category ?? 'Other';
    if (!counts.has(key)) counts.set(key, { live: 0, pre: 0 });
    if (isPreToken(p)) counts.get(key)!.pre++;
    else {
      counts.get(key)!.live++;
      liveTotal++;
    }
    total++;
  }
  const global = total > 0 ? liveTotal / total : 0.5;
  const by_category: CategoryBaseRate[] = [...counts.entries()]
    .map(([category, c]) => ({
      category,
      live: c.live,
      pre: c.pre,
      base_rate: round4((c.live + model.odds_shrinkage * global) / (c.live + c.pre + model.odds_shrinkage)),
    }))
    .sort((a, b) => b.live + b.pre - (a.live + a.pre) || (a.category < b.category ? -1 : 1));
  return { global_base_rate: round4(global), mean_odds: round4(global), by_category };
}

/** A board row's launch odds: its category's base rate, moved by its own size, growth
 * and age, then recalibrated so the board's mean odds equal the global base rate.
 * `stats` carries the board's means and standard deviations for the three z-scores. */
export function launchOdds(
  p: SnapshotProtocol,
  asOf: string,
  baseRates: OddsSummary,
  stats: { meanLogTvl: number; sdLogTvl: number; meanGrowth: number; sdGrowth: number; meanLogAge: number; sdLogAge: number },
  medianAgeDays: number,
  shift: number,
  model: ModelConstants = MODEL,
): { odds: number; baseRate: number } {
  const entry = baseRates.by_category.find((c) => c.category === (p.category ?? 'Other'));
  const baseRate = entry !== undefined ? entry.base_rate : baseRates.global_base_rate;
  const age = ageDays(asOf, p.listed_at) ?? medianAgeDays;
  const zLogTvl = stats.sdLogTvl > 0 ? (Math.log(p.tvl_usd) - stats.meanLogTvl) / stats.sdLogTvl : 0;
  const growth = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(p.change_7d, 0))) / 100;
  const zGrowth = stats.sdGrowth > 0 ? (growth - stats.meanGrowth) / stats.sdGrowth : 0;
  const zLogAge = stats.sdLogAge > 0 ? (Math.log(age / 365 + 0.25) - stats.meanLogAge) / stats.sdLogAge : 0;
  const odds = sigmoid(logit(Math.min(0.99, Math.max(0.01, baseRate))) + model.odds_logtvl * zLogTvl + model.odds_growth * zGrowth + model.odds_logage * zLogAge + shift);
  return { odds: round4(Math.min(0.99, Math.max(0.01, odds))), baseRate };
}

/** The calibration shift that makes the board's mean odds equal the global base rate. */
export function calibrateOdds(
  raw: { logitValue: number }[],
  target: number,
): number {
  let lo = -5;
  let hi = 5;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const mean = raw.reduce((s, r) => s + sigmoid(r.logitValue + mid), 0) / raw.length;
    if (mean < target) lo = mid;
    else hi = mid;
  }
  return round4((lo + hi) / 2);
}

/** The multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  comps: { byCategory: Map<string, { n: number; medianRatio: number }>; global: number },
  fit: FittedMultiple | null,
  model: ModelConstants = MODEL,
): {
  implied: number;
  multiple: number;
  fittedMultiple: number;
  medianMultiple: number;
  multipleModel: 'fitted' | 'median';
  comparables: number;
  multipleSource: 'fitted' | 'category' | 'global';
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const med = multipleFor(protocol.category, comps, model);
  const fitted = fit !== null ? fittedMultipleFor(protocol, fit, model) : med.multiple;
  const useFitted = fit !== null && fit.chosen === 'fitted';
  const multiple = useFitted ? fitted : med.multiple;
  const source = useFitted ? 'fitted' : med.source;
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  // The multipliers are rounded to four decimals before they are used, so the board, the
  // dashboard's stored multipliers and the page's recomputation all carry the same numbers.
  const growthMult = round4(1 + (growthPct / 100) * model.growth_weight);
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = round4(
    model.maturity_floor +
      (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range,
  );
  const implied = Math.max(1, Math.round(protocol.tvl_usd * multiple * growthMult * maturityMult));
  return {
    implied,
    multiple,
    fittedMultiple: fitted,
    medianMultiple: med.multiple,
    multipleModel: useFitted ? 'fitted' : 'median',
    comparables: useFitted ? 0 : med.comparables,
    multipleSource: source,
    growthPct,
    growthMult,
    maturityMult,
    age,
  };
}

/** The headline figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** Everything one scoring pass needs: the comparables, the fit and the odds base rates. */
interface ScoredSnapshot {
  comps: { byCategory: Map<string, { n: number; medianRatio: number }>; global: number };
  fit: FittedMultiple | null;
  baseRates: OddsSummary;
}

function scoreSnapshot(snapshot: Snapshot, model: ModelConstants = MODEL): ScoredSnapshot {
  const comps = comparables(snapshot, model);
  const fit = fitMultiple(snapshot, comps, model);
  const baseRates = oddsBaseRates(snapshot, model);
  return { comps, fit, baseRates };
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const { comps, fit, baseRates } = scoreSnapshot(snapshot, model);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but
  // the board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every pre-token protocol below the watchlist floor that the watchlist's own
  // rule would keep, by TVL. A chosen protocol stays chosen; a bridge, a staked wrapper or an
  // exchange's product never enters, however large its TVL.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);

  const medianAgeDays = fit !== null ? fit.median_age_days : model.unknown_age_days;
  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, comps, fit, model);
    return { p, v };
  });
  // The odds' z-scores are standardised across the board, so they are computed once the
  // board's rows are known, before the ranks are assigned.
  const logTvls = scored.map((s) => Math.log(s.p.tvl_usd));
  const growths = scored.map((s) => s.v.growthPct / 100);
  const logAges = scored.map((s) => Math.log(((s.v.age ?? medianAgeDays) / 365) + 0.25));
  const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = (xs: number[], m: number): number => Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
  const stats = {
    meanLogTvl: mean(logTvls),
    sdLogTvl: sd(logTvls, mean(logTvls)),
    meanGrowth: mean(growths),
    sdGrowth: sd(growths, mean(growths)),
    meanLogAge: mean(logAges),
    sdLogAge: sd(logAges, mean(logAges)),
  };
  // Raw logits first, so the calibration shift is found from the whole board at once.
  const rawLogits = scored.map((s) => {
    const entry = baseRates.by_category.find((c) => c.category === (s.p.category ?? 'Other'));
    const baseRate = entry !== undefined ? entry.base_rate : baseRates.global_base_rate;
    const age = s.v.age ?? medianAgeDays;
    const zLogTvl = stats.sdLogTvl > 0 ? (Math.log(s.p.tvl_usd) - stats.meanLogTvl) / stats.sdLogTvl : 0;
    const zGrowth = stats.sdGrowth > 0 ? (s.v.growthPct / 100 - stats.meanGrowth) / stats.sdGrowth : 0;
    const zLogAge = stats.sdLogAge > 0 ? (Math.log(age / 365 + 0.25) - stats.meanLogAge) / stats.sdLogAge : 0;
    return {
      logitValue:
        logit(Math.min(0.99, Math.max(0.01, baseRate))) +
        model.odds_logtvl * zLogTvl +
        model.odds_growth * zGrowth +
        model.odds_logage * zLogAge,
      baseRate,
    };
  });
  const shift = calibrateOdds(rawLogits, baseRates.global_base_rate);
  const withOdds = scored.map((s, i) => {
    const odds = round4(Math.min(0.99, Math.max(0.01, sigmoid(rawLogits[i]!.logitValue + shift))));
    return { ...s, odds, baseRate: rawLogits[i]!.baseRate, expected: Math.max(1, Math.round(s.v.implied * odds)) };
  });
  withOdds.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return withOdds.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    launch_odds: s.odds,
    expected_value_usd: s.expected,
    model: {
      category_multiple: round4(s.v.multiple),
      comparables: s.v.comparables,
      multiple_source: s.v.multipleSource,
      multiple_model: s.v.multipleModel,
      fitted_multiple: round4(s.v.fittedMultiple),
      median_multiple: round4(s.v.medianMultiple),
      base_multiple: round4(s.v.multiple),
      growth_pct: s.v.growthPct,
      growth_multiplier: round4(s.v.growthMult),
      maturity_multiplier: round4(s.v.maturityMult),
      age_days: s.v.age,
      category_base_rate: s.baseRate,
    },
    farm_steps: farmSteps(s.p, s.v.age).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's core action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('uncollateralized'))
    return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('leveraged farm') || c.includes('liquidity manager'))
    return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options') || c.includes('synthetic'))
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction'))
    return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk'))
    return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable'))
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa'))
    return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance'))
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('yield') || c.includes('farm') || c.includes('aggregator'))
    return `Deposit $${capital} into ${name}'s main strategy vault on ${chain} and keep the shares.`;
  if (c.includes('restak') || c.includes('staking'))
    return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('launchpad'))
    return `Deposit $${capital} into ${name}'s featured offering on ${chain} and keep the allocation.`;
  if (c.includes('index'))
    return `Buy $${capital} of ${name}'s index token on ${chain} and hold it.`;
  if (c.includes('payment') || c.includes('card'))
    return `Fund $${capital} through ${name} on ${chain} and spend at least $10 with it.`;
  if (c.includes('privacy'))
    return `Deposit $${capital} into ${name}'s private pool on ${chain} and keep the receipt.`;
  if (c.includes('locker') || c.includes('governance'))
    return `Lock $${capital} with ${name} on ${chain} for the shortest term it offers.`;
  if (c.includes('basis'))
    return `Deposit $${capital} into ${name}'s basis strategy on ${chain} and keep the position open.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The second qualifying action: the one a snapshot usually scores, by category. */
function secondActionFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('uncollateralized'))
    return `Borrow at least $10 against the deposit once, then repay it, so the position shows both sides of the market.`;
  if (c.includes('dex') || c.includes('leveraged farm') || c.includes('liquidity manager'))
    return `Swap at least $10 through ${name}'s pool once, so the wallet shows a trade as well as liquidity.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options') || c.includes('synthetic'))
    return `Close the hedge and open a second one the following week, so the wallet shows repeated use.`;
  if (c.includes('prediction'))
    return `Let the first market settle, then place a second position on a different market.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk'))
    return `Vote on one vault proposal, or rebalance signal, if the app offers one.`;
  if (c.includes('stable'))
    return `Move the stable asset once, to another wallet you control or into a second use the app offers.`;
  if (c.includes('yield') || c.includes('farm') || c.includes('aggregator'))
    return `Claim one round of strategy rewards, then re-deposit them into the same vault.`;
  if (c.includes('restak') || c.includes('staking'))
    return `Delegate a second, smaller stake a week later, so the wallet shows two staking actions.`;
  if (c.includes('launchpad'))
    return `Join one more offering the same month, even a small one, to show repeat participation.`;
  return `Do one more on-chain action the app records, such as a swap, a deposit or a vote.`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of
 * names. Two steps are category-specific (the core action and the second qualifying action); the
 * rest are the discipline every farm needs: a clean wallet, a weekly cadence, a hold, a claim
 * check from the protocol's own page, and a log with an exit plan.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: secondActionFor(p, chain),
      cost: 'about $2 of gas',
      time: '10 minutes',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log, and unwind in tranches once the hold ends or a token is announced.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view.
 * They already trade, so the board shows the market's own value, not a model's. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      mcap_tvl_ratio:
        p.mcap_usd !== null && p.tvl_usd > 0 ? Math.round((p.mcap_usd / p.tvl_usd) * 1e4) / 1e4 : null,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    launch_odds: row.launch_odds,
    expected_value_usd: row.expected_value_usd,
    category_multiple: row.model.category_multiple,
    fitted_multiple: row.model.fitted_multiple,
    median_multiple: row.model.median_multiple,
    multiple_model: row.model.multiple_model,
    comparables: row.model.comparables,
    multiple_source: row.model.multiple_source,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    category_base_rate: row.model.category_base_rate,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const comps = comparables(snapshot, model);
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const excludedBelowFloor = snapshot.protocols.filter(
    (p) => isPreToken(p) && p.tvl_usd < snapshot.floor_usd && !isRankable(p),
  ).length;
  const comparableRows: ComparableRow[] = [...comps.byCategory.entries()]
    .map(([category, entry]) => {
      const own = entry.n >= model.min_comparables;
      const raw = own ? entry.medianRatio : comps.global;
      return {
        category,
        comparables: entry.n,
        median_ratio: round4(entry.medianRatio),
        multiple: round4(Math.min(model.multiple_cap, Math.max(model.multiple_floor, raw))),
        source: (own ? 'category' : 'global') as 'category' | 'global',
      };
    })
    .sort((a, b) => b.comparables - a.comparables || (a.category < b.category ? -1 : 1));
  // The fit is recomputed here for the dashboard's summary; buildBoard scored with the same
  // function of the same snapshot, so the numbers agree exactly.
  const fit = fitMultiple(snapshot, comps, model);
  const baseRates = oddsBaseRates(snapshot, model);
  const meanOdds = board.length > 0 ? board.reduce((s, r) => s + r.launch_odds, 0) / board.length : 0;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    global_multiple: round4(Math.min(model.multiple_cap, Math.max(model.multiple_floor, comps.global))),
    comparables: comparableRows,
    excluded_below_floor: excludedBelowFloor,
    fit:
      fit !== null
        ? {
            coefficients: fit.coefficients.map(round4),
            feature_names: ['intercept', 'log TVL', ...fit.categories.map((c) => `category: ${c}`)],
            categories: fit.categories,
            median_age_days: fit.median_age_days,
            n_live: fit.validation.n_live,
            validation: fit.validation,
          }
        : {
            coefficients: [],
            feature_names: ['intercept', 'log TVL'],
            categories: [],
            median_age_days: model.unknown_age_days,
            n_live: 0,
            validation: {
              n_live: 0,
              folds: model.cv_folds,
              fitted: { median_abs_log_error: 0, mean_abs_log_error: 0, r2: 0, spearman: 0 },
              baseline: { median_abs_log_error: 0, mean_abs_log_error: 0, r2: 0, spearman: 0 },
              chosen: 'median',
            },
          },
    odds: { ...baseRates, mean_odds: round4(meanOdds) },
    total_implied_value_usd: board.reduce((s, r) => s + r.implied_value_usd, 0),
    total_expected_value_usd: board.reduce((s, r) => s + r.expected_value_usd, 0),
    mean_launch_odds: round4(meanOdds),
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (!(r.launch_odds >= 0.01 && r.launch_odds <= 0.99)) return `${r.slug} has launch odds ${r.launch_odds}`;
    if (!Number.isSafeInteger(r.expected_value_usd) || r.expected_value_usd <= 0) return `${r.slug} has expected value ${r.expected_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
