/**
 * EXIT CAPACITY risk profile — deterministic heuristic, 0–100.
 *
 * This is an EXPLICITLY DOCUMENTED heuristic, not a statistically
 * validated risk model. It was built for this entry because the seed
 * deliberately calculated no risk score; the reversal is named, not
 * smuggled in. Higher means higher exit risk. The score NEVER changes
 * the OBSERVE / ELEVATED ATTENTION / INSUFFICIENT DATA status — that
 * status keeps its own rules in lib/analyzer.ts.
 *
 * The score is a pure function of its inputs (plus an explicit `asOfMs`
 * for the freshness factor), so the same evidence always yields the
 * same score. Missing data scores partial penalty points: unknown
 * evidence is treated as risk, never as safety.
 *
 * Weights (sum 100): pool liquidity 20, volume/liquidity 12, 24h volume
 * 10, recent volatility 12, pool age 10, liquidity consistency 10,
 * execution cost 16, data freshness 10.
 * Classification: 0–24 LOW, 25–49 MODERATE, 50–74 ELEVATED, 75–100 SEVERE.
 */

export type RiskClassification = "LOW" | "MODERATE" | "ELEVATED" | "SEVERE";

export type RiskFactor = {
  id: string;
  label: string;
  points: number;
  maxPoints: number;
  detail: string;
  value: string | null;
};

export type RiskProfile = {
  score: number;
  classification: RiskClassification;
  factors: RiskFactor[];
  explanation: string;
  method: string;
  computedAt: string;
};

export type RiskProfileInput = {
  primaryReserveUsd: number | null;
  volume24hUsd: number | null;
  volumeToLiquidity: number | null;
  volatilityPct: number | null;
  poolAgeDays: number | null;
  poolCount: number;
  baseTokenPoolCount: number;
  volumeCv: number | null;
  /** Absolute impact (%) of the largest available exit size, quote or model. */
  largestImpactPct: number | null;
  inspectedAt: string;
  asOfMs?: number;
};

const METHOD =
  "Deterministic heuristic (not a validated risk model). Weights sum to 100. " +
  "Missing data scores partial penalty points; unknown evidence is treated as risk, never as safety. " +
  "The score does not change the OBSERVE / ELEVATED ATTENTION status.";

function usable(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function classification(score: number): RiskClassification {
  if (score >= 75) return "SEVERE";
  if (score >= 50) return "ELEVATED";
  if (score >= 25) return "MODERATE";
  return "LOW";
}

export function buildRiskProfile(input: RiskProfileInput): RiskProfile {
  const factors: RiskFactor[] = [];
  const reserve = input.primaryReserveUsd;
  if (!usable(reserve)) {
    factors.push({ id: "liquidity", label: "Pool liquidity", points: 15, maxPoints: 20, detail: "Primary-pool reserve is missing, so liquidity cannot be confirmed.", value: null });
  } else if (reserve < 10_000) {
    factors.push({ id: "liquidity", label: "Pool liquidity", points: 20, maxPoints: 20, detail: "Primary-pool total reserve (both sides) is below $10,000.", value: `$${reserve.toLocaleString("en-US", { maximumFractionDigits: 2 })}` });
  } else if (reserve < 100_000) {
    factors.push({ id: "liquidity", label: "Pool liquidity", points: 14, maxPoints: 20, detail: "Primary-pool total reserve (both sides) is below $100,000.", value: `$${reserve.toLocaleString("en-US", { maximumFractionDigits: 2 })}` });
  } else if (reserve < 1_000_000) {
    factors.push({ id: "liquidity", label: "Pool liquidity", points: 7, maxPoints: 20, detail: "Primary-pool total reserve (both sides) is below $1,000,000.", value: `$${reserve.toLocaleString("en-US", { maximumFractionDigits: 2 })}` });
  } else {
    factors.push({ id: "liquidity", label: "Pool liquidity", points: 0, maxPoints: 20, detail: "Primary-pool total reserve (both sides) is at least $1,000,000. This is context, not executable depth.", value: `$${reserve.toLocaleString("en-US", { maximumFractionDigits: 2 })}` });
  }

  const ratio = input.volumeToLiquidity;
  const thinOrFew = (usable(reserve) && reserve < 100_000) || input.poolCount <= 2;
  // A negative ratio is nonsense data, not a low ratio: score the unknown
  // penalty (6) instead of the safest branch (round-2 audit L1).
  if (!usable(ratio) || ratio < 0) {
    factors.push({ id: "turnover", label: "Volume / liquidity", points: 6, maxPoints: 12, detail: "Turnover cannot be calculated because volume or reserve data is missing.", value: null });
  } else if (ratio > 5) {
    factors.push({ id: "turnover", label: "Volume / liquidity", points: thinOrFew ? 12 : 4, maxPoints: 12, detail: thinOrFew ? "Turnover is above 5× with thin reserves or few returned pools." : "Turnover is above 5×, but reserves are deep and more than 2 pools were returned, so it scores less.", value: `${ratio.toFixed(2)}×` });
  } else if (ratio > 2) {
    factors.push({ id: "turnover", label: "Volume / liquidity", points: 2, maxPoints: 12, detail: "Turnover is above 2×.", value: `${ratio.toFixed(2)}×` });
  } else {
    factors.push({ id: "turnover", label: "Volume / liquidity", points: 0, maxPoints: 12, detail: "Turnover is at most 2×.", value: `${ratio.toFixed(2)}×` });
  }

  const volume = input.volume24hUsd;
  if (!usable(volume)) {
    factors.push({ id: "volume", label: "24h volume", points: 6, maxPoints: 10, detail: "24h volume is missing.", value: null });
  } else if (volume < 10_000) {
    factors.push({ id: "volume", label: "24h volume", points: 10, maxPoints: 10, detail: "24h volume is below $10,000.", value: `$${volume.toLocaleString("en-US", { maximumFractionDigits: 2 })}` });
  } else if (volume < 100_000) {
    factors.push({ id: "volume", label: "24h volume", points: 6, maxPoints: 10, detail: "24h volume is below $100,000.", value: `$${volume.toLocaleString("en-US", { maximumFractionDigits: 2 })}` });
  } else if (volume < 1_000_000) {
    factors.push({ id: "volume", label: "24h volume", points: 3, maxPoints: 10, detail: "24h volume is below $1,000,000.", value: `$${volume.toLocaleString("en-US", { maximumFractionDigits: 2 })}` });
  } else {
    factors.push({ id: "volume", label: "24h volume", points: 0, maxPoints: 10, detail: "24h volume is at least $1,000,000.", value: `$${volume.toLocaleString("en-US", { maximumFractionDigits: 2 })}` });
  }

  const volatility = input.volatilityPct;
  if (!usable(volatility)) {
    factors.push({ id: "volatility", label: "Recent volatility", points: 6, maxPoints: 12, detail: "Daily volatility is unavailable (fewer than 3 OHLCV bars).", value: null });
  } else if (volatility > 15) {
    factors.push({ id: "volatility", label: "Recent volatility", points: 12, maxPoints: 12, detail: "Daily close-to-close volatility is above 15%. Observed history, not a forecast.", value: `${volatility.toFixed(2)}% / day` });
  } else if (volatility > 8) {
    factors.push({ id: "volatility", label: "Recent volatility", points: 8, maxPoints: 12, detail: "Daily close-to-close volatility is above 8%. Observed history, not a forecast.", value: `${volatility.toFixed(2)}% / day` });
  } else if (volatility > 4) {
    factors.push({ id: "volatility", label: "Recent volatility", points: 4, maxPoints: 12, detail: "Daily close-to-close volatility is above 4%. Observed history, not a forecast.", value: `${volatility.toFixed(2)}% / day` });
  } else {
    factors.push({ id: "volatility", label: "Recent volatility", points: 0, maxPoints: 12, detail: "Daily close-to-close volatility is at most 4%. Observed history, not a forecast.", value: `${volatility.toFixed(2)}% / day` });
  }

  const age = input.poolAgeDays;
  if (!usable(age)) {
    factors.push({ id: "pool-age", label: "Pool age", points: 5, maxPoints: 10, detail: "Primary-pool creation time was not returned, so pool age is unknown.", value: null });
  } else if (age < 7) {
    factors.push({ id: "pool-age", label: "Pool age", points: 10, maxPoints: 10, detail: "Primary pool is less than 7 days old.", value: `${age.toFixed(1)} days` });
  } else if (age < 30) {
    factors.push({ id: "pool-age", label: "Pool age", points: 7, maxPoints: 10, detail: "Primary pool is less than 30 days old.", value: `${age.toFixed(1)} days` });
  } else if (age < 90) {
    factors.push({ id: "pool-age", label: "Pool age", points: 3, maxPoints: 10, detail: "Primary pool is less than 90 days old.", value: `${age.toFixed(1)} days` });
  } else {
    factors.push({ id: "pool-age", label: "Pool age", points: 0, maxPoints: 10, detail: "Primary pool is at least 90 days old.", value: `${age.toFixed(1)} days` });
  }

  const cv = input.volumeCv;
  if (usable(cv)) {
    if (cv > 1) factors.push({ id: "consistency", label: "Liquidity consistency", points: 10, maxPoints: 10, detail: "Daily pool volumes vary widely (coefficient of variation above 1).", value: `CV ${cv.toFixed(2)}` });
    else if (cv > 0.6) factors.push({ id: "consistency", label: "Liquidity consistency", points: 6, maxPoints: 10, detail: "Daily pool volumes vary noticeably (coefficient of variation above 0.6).", value: `CV ${cv.toFixed(2)}` });
    else if (cv > 0.3) factors.push({ id: "consistency", label: "Liquidity consistency", points: 3, maxPoints: 10, detail: "Daily pool volumes vary moderately (coefficient of variation above 0.3).", value: `CV ${cv.toFixed(2)}` });
    else factors.push({ id: "consistency", label: "Liquidity consistency", points: 0, maxPoints: 10, detail: "Daily pool volumes are comparatively steady (coefficient of variation at most 0.3).", value: `CV ${cv.toFixed(2)}` });
  } else if (input.poolCount <= 2) {
    factors.push({ id: "consistency", label: "Liquidity consistency", points: 6, maxPoints: 10, detail: "OHLCV history is unavailable, so route diversity stands in: at most 2 pools were returned.", value: `${input.poolCount} pool(s)` });
  } else if (input.poolCount <= 5) {
    factors.push({ id: "consistency", label: "Liquidity consistency", points: 3, maxPoints: 10, detail: "OHLCV history is unavailable, so route diversity stands in: at most 5 pools were returned.", value: `${input.poolCount} pool(s)` });
  } else {
    factors.push({ id: "consistency", label: "Liquidity consistency", points: 0, maxPoints: 10, detail: "OHLCV history is unavailable, so route diversity stands in: more than 5 pools were returned.", value: `${input.poolCount} pool(s)` });
  }

  const impact = input.largestImpactPct;
  if (!usable(impact)) {
    factors.push({ id: "execution-cost", label: "Execution cost", points: 10, maxPoints: 16, detail: "No exit size could be quoted or modelled, so execution cost is unknown.", value: null });
  } else if (impact > 5) {
    factors.push({ id: "execution-cost", label: "Execution cost", points: 16, maxPoints: 16, detail: "The largest available exit loses more than 5% to execution cost.", value: `${impact.toFixed(2)}%` });
  } else if (impact > 2) {
    factors.push({ id: "execution-cost", label: "Execution cost", points: 11, maxPoints: 16, detail: "The largest available exit loses more than 2% to execution cost.", value: `${impact.toFixed(2)}%` });
  } else if (impact > 1) {
    factors.push({ id: "execution-cost", label: "Execution cost", points: 6, maxPoints: 16, detail: "The largest available exit loses more than 1% to execution cost.", value: `${impact.toFixed(2)}%` });
  } else if (impact > 0.5) {
    factors.push({ id: "execution-cost", label: "Execution cost", points: 3, maxPoints: 16, detail: "The largest available exit loses more than 0.5% to execution cost.", value: `${impact.toFixed(2)}%` });
  } else {
    factors.push({ id: "execution-cost", label: "Execution cost", points: 0, maxPoints: 16, detail: "The largest available exit loses at most 0.5% to execution cost.", value: `${impact.toFixed(2)}%` });
  }

  const inspectedMs = Date.parse(input.inspectedAt);
  const asOfMs = input.asOfMs ?? Date.now();
  const ageMinutes = Number.isFinite(inspectedMs) ? Math.max(0, (asOfMs - inspectedMs) / 60_000) : null;
  if (ageMinutes === null) {
    factors.push({ id: "freshness", label: "Data freshness", points: 5, maxPoints: 10, detail: "Inspection time is invalid, so data freshness is unknown.", value: null });
  } else if (ageMinutes > 10) {
    factors.push({ id: "freshness", label: "Data freshness", points: 10, maxPoints: 10, detail: "This observation is more than 10 minutes old; re-inspect before relying on it.", value: `${ageMinutes.toFixed(0)} min old` });
  } else if (ageMinutes > 5) {
    factors.push({ id: "freshness", label: "Data freshness", points: 5, maxPoints: 10, detail: "This observation is more than 5 minutes old.", value: `${ageMinutes.toFixed(0)} min old` });
  } else {
    factors.push({ id: "freshness", label: "Data freshness", points: 0, maxPoints: 10, detail: "This observation is at most 5 minutes old.", value: `${ageMinutes.toFixed(0)} min old` });
  }

  const score = factors.reduce((sum, factor) => sum + factor.points, 0);
  const top = [...factors].sort((a, b) => b.points - a.points).slice(0, 3).filter(factor => factor.points > 0);
  const explanation = top.length
    ? `Highest contributions: ${top.map(factor => `${factor.label} (${factor.points}/${factor.maxPoints})`).join(", ")}. ${METHOD}`
    : `No factor contributed points. ${METHOD}`;
  return {
    score,
    classification: classification(score),
    factors,
    explanation,
    method: METHOD,
    computedAt: new Date(asOfMs).toISOString()
  };
}
