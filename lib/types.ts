import type { MarketCapTier } from "./market-cap";
import type { CapacityResult, ModelEstimate, OhlcvBar } from "./exit-math";
import type { RiskProfile } from "./risk-profile";

export type PoolEvidence = {
  address: string;
  name: string;
  dex: string;
  /** Total reserve of the pool (both sides), NOT token-side depth. */
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  priceUsd: number | null;
  transactions24h: number | null;
  /** True when the inspected token is the pool's base token. */
  isBaseTokenPool: boolean;
  /** Pool creation time from the provider, or null when not returned. */
  createdAt: string | null;
};

/** One daily OHLCV bar: [timestamp, open, high, low, close, volume]. */
export type { OhlcvBar } from "./exit-math";

export type OhlcvEvidence = {
  poolAddress: string;
  bars: OhlcvBar[];
  /** Sample stdev of daily close-to-close returns, in percent; null when fewer than 3 bars. */
  volatilityPct: number | null;
  /** Coefficient of variation of daily volumes; null when fewer than 2 bars. */
  volumeCv: number | null;
  fetchedAt: string;
  /** Non-null when OHLCV could not be fetched or was unusable. */
  reason: string | null;
};

/** One distinct mint matching a name/symbol search, with its top pool. */
export type SearchCandidate = {
  mint: string;
  name: string;
  symbol: string;
  topPoolAddress: string;
  topPoolName: string;
  dex: string;
  priceUsd: number | null;
  reserveUsd: number | null;
  poolCount: number;
};

export type AuthorityEvidence = {
  state: "live" | "revoked" | "unknown";
  address: string | null;
};

export type TokenInfoEvidence = {
  source: string;
  endpoint: string;
  fetchedAt: string;
  available: boolean;
  holderCount: number | null;
  top10HolderSharePct: number | null;
  holdersUpdatedAt: string | null;
  mintAuthority: AuthorityEvidence;
  freezeAuthority: AuthorityEvidence;
  gtScore: number | null;
  honeypot: boolean | null;
  limitations: string[];
  providerAttributes: Record<string, unknown> | null;
};

export type InspectionData = {
  token: {
    address: string;
    name: string;
    symbol: string;
    decimals: number | null;
    decimalsSource: "token" | "info" | null;
    priceUsd: number | null;
    marketCapUsd: number | null;
    /** Sum of reserves across all pools containing this token (both sides). */
    totalReserveUsd: number | null;
    totalVolume24hUsd: number | null;
  };
  tokenInfo: TokenInfoEvidence;
  pools: PoolEvidence[];
  metrics: {
    poolCount: number;
    baseTokenPoolCount: number;
    /** Largest pool total reserve among base-token pools (fallback: all pools). */
    primaryLiquidityUsd: number | null;
    primaryVolume24hUsd: number | null;
    volumeToLiquidity: number | null;
    /** False when no base-token pool exists, so the primary pool is a quote-side pool. */
    primaryIsBaseTokenPool: boolean;
    tokenTotalReserveUsd: number | null;
    tokenTotalVolume24hUsd: number | null;
  };
};

export type QuoteFailureKind = "no-route" | "timeout-or-unreachable" | "rate-limited" | "missing-sizing-data"
  | "invalid-sizing" | "invalid-response" | "service-rejected" | "not-applicable";

export type ExitQuote = {
  sellUsd: number;
  source: "Jupiter Swap API v2 /order (quote only)";
  status: "available" | "unavailable";
  reason: string | null;
  failureKind: QuoteFailureKind | null;
  inputAmountRaw: string | null;
  inputTokenAmount: number | null;
  /** Rounded-down input valued at the CoinGecko spot; may differ slightly from sellUsd. */
  spotValueUsd: number | null;
  outputUsdc: number | null;
  executionPriceUsd: number | null;
  /** Difference vs CoinGecko spot: (spot - execution) / spot * 100; display absolute value with above/below wording. */
  priceImpactVsSpotPct: number | null;
  router: string | null;
  routeLabels: string[];
  feeBps: number | null;
  feeMint: string | null;
  quotedAt: string | null;
  primaryReserveUsd: number | null;
  sellToReservePct: number | null;
  comparison: string;
};

export type Assessment = {
  status: "INSUFFICIENT DATA" | "OBSERVE" | "ELEVATED ATTENTION";
  headline: string;
  /** Quote availability is a separate conclusion; it never changes the structural status. */
  quoteHealth: { headline: string; details: string[] };
  evidenceDetected: string[];
  interpretation: string;
  observations: string[];
  limitations: string[];
};

export type InspectionEvidence = InspectionData & {
  /** CoinGecko market-cap grouping only, never a liquidity indicator or assessment input. */
  marketCapTier: MarketCapTier;
  exitQuotes: ExitQuote[];
  assessment: Assessment;
  source: string;
  inspectedAt: string;
};

export type SnapshotStorage = {
  status: "queued" | "stored" | "skipped" | "failed";
  reason: string;
};

export type InspectionReport = InspectionEvidence & {
  snapshotStorage: SnapshotStorage;
  cache: { hit: boolean; expiresAt: string };
  /** Reserve-curve proxy estimates for all seven exit sizes (model only, never quotes). */
  modelEstimates: ModelEstimate[];
  /** Largest verified exit size under the 2% cost / 1% slippage caps (model-based). */
  exitCapacity: CapacityResult;
  /** Deterministic heuristic risk profile (0–100). Additive; never changes the assessment status. */
  riskProfile: RiskProfile;
  /** Daily OHLCV for the primary pool, or null when the fetch failed (fail-soft). */
  ohlcv: OhlcvEvidence | null;
};

export type SnapshotPoint = {
  mint: string;
  name: string;
  symbol: string;
  inspectedAt: string;
  primaryPool: string | null;
  poolAddresses: string[];
  primaryReserveUsd: number | null;
  status: Assessment["status"];
  quote1000: "available" | "unavailable" | "not checked";
  quoteReason: string | null;
  /** Optional for historical stored alert points that predate typed failures. */
  quoteFailureKind?: QuoteFailureKind | null;
  assessmentEvidence: string[];
};

export type AlertRule = "RESERVE_DROP" | "STATUS_ELEVATED" | "PRIMARY_POOL_DISAPPEARED" | "QUOTE_UNAVAILABLE";
export type WatchAlert = {
  id: string;
  mint: string;
  rule: AlertRule;
  headline: string;
  evidence: string[];
  interpretation: string;
  previous: SnapshotPoint;
  current: SnapshotPoint;
  createdAt: string;
};

export type SnapshotComparison = {
  previous: SnapshotPoint | null;
  current: SnapshotPoint;
  reserveChangePct: number | null;
  samePool: boolean;
  alerts: WatchAlert[];
};

export type WatchedToken = { mint: string; addedAt: string; active: boolean; lastCheckedAt: string | null };
export type WatchItem = WatchedToken & {
  latest: SnapshotPoint | null;
  comparison: SnapshotComparison | null;
  alertCount: number;
};
export type WatchList = {
  mode: "supabase" | "local fallback";
  notice: string;
  tokens: WatchItem[];
  alerts: WatchAlert[];
  limit: number;
};
export type CheckResult = {
  mode: WatchList["mode"];
  notice: string;
  checkedAt: string;
  cached: boolean;
  results: { mint: string; outcome: "checked" | "cached" | "failed"; comparison: SnapshotComparison | null; error?: string }[];
};
