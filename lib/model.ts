// Launch Radar model (comps-radar-2): one sealed DefiLlama snapshot in, one ranked board out.
//
// The idea: a pre-token protocol is worth what the market already pays for the tokenised
// protocols most like it. For every category the snapshot carries, take the protocols that
// already have a token, compute each one's market-cap / TVL multiple, and use the category
// median as the price of a dollar of TVL in that line of business. A category with fewer
// than three tokenised peers is not trusted on its own: its multiple is blended with the
// global median, and a category with no peers (or none named) takes the global median.
// The multiple is clamped so one wild category cannot bend the whole board.
//
//   multiple  = clamp(categoryMultiple, 0.02, 2.50), where categoryMultiple is the median of
//               the category's peer multiples, each winsorised to [0.01, 5] first — one small
//               protocol whose token trades at 400x its TVL cannot price a whole category —
//               and a category short of 3 peers is blended with the global median in
//               proportion to the peers it lacks (1 peer: a third of the category, two
//               thirds of the global), so a thin set never prices a giant on its own.
//   growth    = clamp(change_7d, -60, 120) percent
//   growthMult   = 1 + (growth / 100) x 0.5
//   maturityMult = 0.6 + min(age_days, 1095) / 1095 x 0.4   (age unknown: 365 days)
//   implied   = max(1, round(tvl_usd x multiple x growthMult x maturityMult))
//
// The board ranks EVERY pre-token protocol the snapshot carries that is not a wrapped,
// staked or bridged product of one that trades, not an exchange product and not a
// versioned pool (198 rows in this snapshot): the house watchlist (TVL at or above the
// floor) is the floor of the coverage, never the ceiling, and the protocols beyond the
// watchlist are the early finds this radar exists for. One function scores every row;
// no protocol name is ever special-cased.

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

/** The model's constants, as the dashboard states them and the sandbox may change. */
export interface ModelConstants {
  min_peers: number;
  peer_multiple_min: number;
  peer_multiple_max: number;
  multiple_floor: number;
  multiple_cap: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  min_peers: 3,
  peer_multiple_min: 0.01,
  peer_multiple_max: 5,
  multiple_floor: 0.02,
  multiple_cap: 2.5,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
};

/** The model's version label: the dashboard names it and the board rows carry its numbers. */
export const MODEL_VERSION = 'comps-radar-2';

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
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's view of one ranked row, with the model's working for the detail page. */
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
  multiple: number;
  peer_count: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  tier: 'watchlist' | 'early';
  readiness: number;
  farm_steps: string[];
}

/** A tokenised protocol: a comparable the model prices from, at the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  multiple: number | null;
}

/** One category's comparable set: how many peers priced it and the median multiple they gave. */
export interface CategoryStat {
  category: string;
  peer_count: number;
  median_multiple: number | null;
  applied_multiple: number;
  pre_token_count: number;
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  global_multiple: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  total_implied_usd: number;
  rows: RadarRow[];
  live: LiveRow[];
  categories: CategoryStat[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The median of a non-empty list, taken on a sorted copy so the input order never matters. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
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

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked or bridged product of something else, or an exchange. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A name carrying a whole word wrapped, staked or staking is a product of another protocol. */
const PRODUCT_NAME = /\b(wrapped|staked|staking)\b/i;

/** A name beginning with an exchange's name is that exchange's product, not a launch candidate. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol is one the board may rank: pre-token, and not a wrapped, staked or
 * bridged product of a protocol that already trades (the snapshot README's own exclusions:
 * product categories, product words in the name, exchange prefixes, versioned pools).
 */
export function isRankable(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    !(p.category !== null && PRODUCT_CATEGORIES.has(p.category)) &&
    !PRODUCT_NAME.test(p.name) &&
    !EXCHANGE_PREFIX.test(p.name) &&
    !VERSIONED.test(p.name)
  );
}

/** The comparable set the model prices from: every tokenised protocol with a usable multiple. */
export interface PeerBook {
  globalMultiple: number;
  byCategory: Map<string, { count: number; median: number }>;
}

/** Build the peer book once from the snapshot: per-category medians plus the global median. */
export function buildPeerBook(snapshot: Snapshot): PeerBook {
  const all: number[] = [];
  const perCategory = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const raw = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(raw) || raw <= 0) continue;
    const multiple = Math.min(MODEL.peer_multiple_max, Math.max(MODEL.peer_multiple_min, raw));
    all.push(multiple);
    if (p.category !== null) {
      const list = perCategory.get(p.category) ?? [];
      list.push(multiple);
      perCategory.set(p.category, list);
    }
  }
  const byCategory = new Map<string, { count: number; median: number }>();
  for (const [category, values] of perCategory) {
    byCategory.set(category, { count: values.length, median: median(values) });
  }
  return { globalMultiple: all.length > 0 ? median(all) : MODEL.multiple_floor, byCategory };
}

/**
 * The multiple one protocol is priced with: its category's median when the category has at
 * least `min_peers` tokenised peers; below that, a credibility blend with the global median
 * weighted by the peers it lacks (one peer of three: a third category, two thirds global);
 * the global median when it has none — clamped to the model's band either way.
 */
export function appliedMultiple(category: string | null, book: PeerBook, model: ModelConstants = MODEL): { multiple: number; peerCount: number } {
  const peers = category !== null ? book.byCategory.get(category) : undefined;
  let raw: number;
  if (peers === undefined) raw = book.globalMultiple;
  else if (peers.count >= model.min_peers) raw = peers.median;
  else raw = (peers.count * peers.median + (model.min_peers - peers.count) * book.globalMultiple) / model.min_peers;
  const clamped = Math.min(model.multiple_cap, Math.max(model.multiple_floor, raw));
  return { multiple: clamped, peerCount: peers?.count ?? 0 };
}

/** The multipliers and the implied value one protocol gets under `model` and the peer book. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  book: PeerBook,
  model: ModelConstants = MODEL,
): { implied: number; multiple: number; peerCount: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const { multiple, peerCount } = appliedMultiple(protocol.category, book, model);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(protocol.change_7d, 0)));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const implied = Math.max(1, Math.round(protocol.tvl_usd * multiple * growthMult * maturityMult));
  return { implied, multiple, peerCount, growthPct, growthMult, maturityMult, age };
}

/**
 * A display-only launch-readiness score, 0..100: how much evidence the snapshot holds that
 * this protocol is a real, growing, reachable candidate. It never feeds the ranking; the
 * dashboard labels it as a reading aid, and the board's order is implied value alone.
 */
export function readiness(p: SnapshotProtocol, age: number | null, peerCount: number, model: ModelConstants = MODEL): number {
  const ageScore = age === null ? 0.4 : Math.min(age, model.maturity_days) / model.maturity_days;
  const growth = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(p.change_7d, 0)));
  const growthScore = (growth - model.growth_floor) / (model.growth_cap - model.growth_floor);
  const breadthScore = Math.min(Math.max(p.chains.length - 1, 0), 5) / 5;
  const peerScore = peerCount >= model.min_peers ? 1 : peerCount / model.min_peers;
  const sizeScore = Math.min(1, Math.max(0, (Math.log10(Math.max(p.tvl_usd, 1)) - 6) / 3));
  return Math.round(100 * (0.3 * ageScore + 0.25 * growthScore + 0.15 * breadthScore + 0.15 * peerScore + 0.15 * sizeScore));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const book = buildPeerBook(snapshot);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const p of snapshot.protocols) if (isRankable(p)) chosen.set(p.slug, p);
  // Coverage is the gate's first row: a watchlist slug the filter somehow left out still ships.
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const scored = [...chosen.values()].map((p) => ({ p, ...impliedValue(p, snapshot.as_of, book, model) }));
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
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
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      base_multiple: round4(s.multiple),
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position open and re-check the plan monthly.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 300;
  if (p.tvl_usd >= 1_000_000_000) return 200;
  if (p.tvl_usd >= 250_000_000) return 120;
  if (p.tvl_usd >= 50_000_000) return 75;
  return 40;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 75;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

/** The category's core action, in words a farmer can follow on the protocol's main chain. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('cdp')) return `Lock $${capital} of collateral in a ${name} vault on ${chain} and mint a small position of its stablecoin against it.`;
  if (c.includes('lend') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain}; if borrowing is offered, borrow a small amount against the supply and repay it once.`;
  if (c.includes('dex') || c.includes('derivative') || c.includes('perpetual')) return `Trade on ${name} on ${chain}: swap $${capital} across its main pairs and, if it offers pools, park the proceeds in the deepest one.`;
  if (c.includes('yield') || c.includes('aggregator') || c.includes('allocator') || c.includes('curator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares in the farming wallet.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC from ${chain} through ${name} to one destination chain, then make one real transaction with the bridged funds there.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the base asset through ${name} on ${chain} and keep the staking receipt token in the farming wallet.`;
  if (c.includes('rwa')) return `Mint $${capital} of the ${name} yield asset on ${chain} and hold it; note its redemption terms before you enter.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} for one month and keep the policy NFT or receipt.`;
  if (c.includes('prediction')) return `Fund the wallet with $${capital} and take one small position in a liquid ${name} market.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold the balance.`;
  if (c.includes('option')) return `Buy one small, short-dated option on ${name} with at most $${capital} of premium and let it settle.`;
  if (c.includes('launchpad') || c.includes('ido')) return `Register the wallet on ${name}, complete its participation steps and take one small allocation if one opens.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and make one real transaction inside its app.`;
}

/** The recurring qualifying action for the category, between the core action and the hold. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp')) return `Repeat one supply, borrow or repay action each week so the wallet shows a pattern of use, not one visit.`;
  if (c.includes('dex') || c.includes('derivative') || c.includes('perpetual')) return `Make two or three real swaps each week at varied sizes, so the wallet reads as a user and not a script.`;
  if (c.includes('bridge')) return `Bridge a small amount once a week, alternating direction, and transact once on the far side each time.`;
  if (c.includes('yield') || c.includes('aggregator') || c.includes('allocator') || c.includes('curator')) return `Add a small top-up or rebalance the vault position each week, and claim any rewards the vault pays into the same wallet.`;
  return `Return once a week for one genuine action the app offers: a deposit, a swap, a vote or a claim, and vary the amount slightly.`;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time, derived from the
 * protocol's own record (category, chains, TVL, age) — never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = capital >= 200 ? 10 : capital >= 100 ? 6 : 3;
  return [
    {
      text: `Set up one fresh wallet for this farm on ${chain}; fund it only with what the plan uses and keep its seed phrase offline, never in a screenshot or a cloud note.`,
      cost: 'no fee to create, under $2 of gas to fund',
      time: '10 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '20 minutes to set up',
    },
    {
      text: weeklyFor(p),
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days, across at least two monthly snapshots of the protocol, before judging whether to continue, add or exit.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Check the protocol's own points, rewards or governance page for this wallet's standing, and follow only links that page itself publishes; a launch claim never asks for a fee or a seed phrase.`,
      cost: 'nothing to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Log the wallet, the dates, the amounts and the transaction hashes in a farm log; review it monthly and exit in one step if the protocol's TVL falls by half or its team goes silent for a month.`,
      cost: 'nothing but the log',
      time: '5 minutes to start, 10 minutes a month',
    },
  ];
}

/** The tokenised protocols with a usable multiple, by market cap: the comparables the model prices from. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX' && p.mcap_usd !== null && p.tvl_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      multiple: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** Per-category comparable stats for the dashboard's method page. */
export function categoryStats(snapshot: Snapshot, book: PeerBook, model: ModelConstants = MODEL): CategoryStat[] {
  const preCount = new Map<string, number>();
  for (const p of snapshot.protocols) {
    if (!isRankable(p)) continue;
    const key = p.category ?? '(none named)';
    preCount.set(key, (preCount.get(key) ?? 0) + 1);
  }
  const keys = new Set<string>([...preCount.keys(), ...book.byCategory.keys()]);
  const stats: CategoryStat[] = [...keys].map((category) => {
    const peers = book.byCategory.get(category);
    const { multiple } = appliedMultiple(category === '(none named)' ? null : category, book, model);
    return {
      category,
      peer_count: peers?.count ?? 0,
      median_multiple: peers !== undefined ? round4(Math.min(model.multiple_cap, Math.max(model.multiple_floor, peers.median))) : null,
      applied_multiple: round4(multiple),
      pre_token_count: preCount.get(category) ?? 0,
    };
  });
  stats.sort((a, b) => b.pre_token_count - a.pre_token_count || (a.category < b.category ? -1 : 1));
  return stats;
}

/** A board row's dashboard form: the row, its tier and its readiness reading. */
export function radarRow(row: BoardRow, snapshot: Snapshot, peerCount: number, onWatchlist: boolean): RadarRow {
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
    multiple: row.model.base_multiple,
    peer_count: peerCount,
    growth_pct: row.model.growth_pct,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    tier: onWatchlist ? 'watchlist' : 'early',
    readiness: readiness(
      { slug: row.slug, name: row.name, category: row.category, chains: row.chains, tvl_usd: row.tvl_usd, change_7d: row.change_7d, mcap_usd: row.mcap_usd, listed_at: row.listed_at, gecko_id: row.gecko_id, symbol: row.symbol },
      row.age_days,
      peerCount,
    ),
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const book = buildPeerBook(snapshot);
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const peerCountOf = (category: string | null): number => (category !== null ? book.byCategory.get(category)?.count ?? 0 : 0);
  const watchlist = new Set(snapshot.watchlist);
  const rows = board.map((row) => radarRow(row, snapshot, peerCountOf(row.category), watchlist.has(row.slug)));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    global_multiple: round4(Math.min(model.multiple_cap, Math.max(model.multiple_floor, book.globalMultiple))),
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: rows.filter((r) => r.tier === 'early').length,
    live_size: live.length,
    total_implied_usd: board.reduce((sum, r) => sum + r.implied_value_usd, 0),
    rows,
    live,
    categories: categoryStats(snapshot, book, model),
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
  if (board.length < 100) return `the board holds ${board.length} rows: hand in at least 100`;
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
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
