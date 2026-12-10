import "server-only";
import { buildAssessment } from "@/lib/analyzer";
import { startTokenInspection, fetchPoolOhlcv, MARKET_SOURCE } from "@/lib/coingecko";
import { getExitQuotes, withReserveContext } from "@/lib/jupiter";
import { acquireColdSlot, CACHE_MS } from "@/lib/limits";
import { marketCapTier } from "@/lib/market-cap";
import { queueSnapshot } from "@/lib/snapshot";
import { EXIT_SIZES, dailyVolatilityPct, findExitCapacity, modelEstimate, modelQuoteFn, volumeCoefficientOfVariation } from "@/lib/exit-math";
import { buildRiskProfile } from "@/lib/risk-profile";
import type { InspectionReport, OhlcvEvidence } from "@/lib/types";

type Entry = { expires: number; full: boolean; report: InspectionReport };
const globalCache = globalThis as typeof globalThis & { exitCache?: Map<string, Entry> };
const cache = globalCache.exitCache ??= new Map<string, Entry>();

/** Returns the cached full report for a mint, or null when absent/expired. Used by /api/quotes. */
export function cachedReport(address: string): InspectionReport | null {
  const hit = cache.get(address);
  if (!hit || hit.expires <= Date.now()) return null;
  return hit.report;
}

export async function inspect(address: string, signal: AbortSignal, options: { monitor?: boolean; slotHeld?: boolean } = {}): Promise<InspectionReport> {
  signal.throwIfAborted();
  const now = Date.now();
  for (const [mint, value] of cache) if (value.expires <= now) cache.delete(mint);
  const hit = cache.get(address);
  if (hit && (hit.full || options.monitor)) return {
    ...hit.report, cache: { ...hit.report.cache, hit: true },
    snapshotStorage: { status: "skipped", reason: "60-second mint cache hit. No new snapshot was inserted." }
  };
  const release = options.slotHeld ? () => {} : acquireColdSlot(signal);
  try {
    const pending = startTokenInspection(address, signal);
    const quotesPromise = pending.token.then(token => getExitQuotes({ token }, signal, options.monitor ? [1_000] : undefined));
    // The data leg is awaited first; if it rejects (abort/timeout), the
    // quotes leg must already have a handler or its rejection is unhandled.
    quotesPromise.catch(() => {});
    const raw = await pending.data;
    // Daily OHLCV for the primary pool feeds volatility and consistency.
    // It is optional evidence: a failed fetch never fails the inspection,
    // and monitor checks skip it (they only need status and the $1,000 quote).
    const primary = raw.pools.find(pool => pool.isBaseTokenPool) ?? raw.pools[0] ?? null;
    const ohlcvPromise: Promise<OhlcvEvidence | null> = !options.monitor && primary
      ? fetchPoolOhlcv(primary.address, signal).then(
        fetched => {
          const volatility = dailyVolatilityPct(fetched.bars);
          const consistency = volumeCoefficientOfVariation(fetched.bars);
          return {
            poolAddress: fetched.poolAddress,
            bars: fetched.bars,
            volatilityPct: volatility.volatilityPct,
            volumeCv: consistency.cv,
            fetchedAt: fetched.fetchedAt,
            reason: volatility.reason ?? consistency.reason
          };
        },
        () => null
      )
      : Promise.resolve(null);
    const [quotes, ohlcv] = await Promise.all([quotesPromise, ohlcvPromise]);
    const exitQuotes = quotes.map(quote => withReserveContext(quote, raw.metrics.primaryLiquidityUsd));
    signal.throwIfAborted();
    const inspectedAt = new Date().toISOString();
    const spot = raw.token.priceUsd;
    const reserve = raw.metrics.primaryLiquidityUsd;
    const modelEstimates = [...EXIT_SIZES].map(sellUsd => modelEstimate({ sellUsd, spotPriceUsd: spot, reserveUsd: reserve }));
    const exitCapacity = findExitCapacity({
      quote: modelQuoteFn(spot ?? 0, reserve ?? 0),
      expectedExecutionPrice: sellUsd => modelEstimate({ sellUsd, spotPriceUsd: spot, reserveUsd: reserve }).effectivePriceUsd,
      spotPriceUsd: spot ?? 0,
      method: "reserve-curve-proxy"
    });
    const largestImpact = Math.max(
      0,
      ...exitQuotes.filter(quote => quote.status === "available" && quote.priceImpactVsSpotPct !== null)
        .map(quote => Math.abs(quote.priceImpactVsSpotPct!)),
      ...modelEstimates.filter(estimate => estimate.available && estimate.modelImpactPct !== null)
        .map(estimate => estimate.modelImpactPct!)
    );
    const poolAgeMs = primary?.createdAt ? Date.parse(inspectedAt) - Date.parse(primary.createdAt) : null;
    const riskProfile = buildRiskProfile({
      primaryReserveUsd: reserve,
      volume24hUsd: raw.metrics.primaryVolume24hUsd,
      volumeToLiquidity: raw.metrics.volumeToLiquidity,
      volatilityPct: ohlcv?.volatilityPct ?? null,
      poolAgeDays: poolAgeMs === null || !Number.isFinite(poolAgeMs) ? null : poolAgeMs / 86_400_000,
      poolCount: raw.metrics.poolCount,
      baseTokenPoolCount: raw.metrics.baseTokenPoolCount,
      volumeCv: ohlcv?.volumeCv ?? null,
      largestImpactPct: largestImpact,
      inspectedAt
    });
    const evidence = {
      ...raw, marketCapTier: marketCapTier(raw.token.marketCapUsd), exitQuotes,
      assessment: buildAssessment(raw, exitQuotes), inspectedAt,
      source: `${MARKET_SOURCE} + Jupiter Swap API v2 (read-only quotes)`
    };
    const expires = Date.now() + CACHE_MS;
    const report: InspectionReport = {
      ...evidence,
      modelEstimates,
      exitCapacity,
      riskProfile,
      ohlcv,
      // Replaced immediately below; queueSnapshot needs the finished report.
      snapshotStorage: { status: "skipped", reason: "Snapshot storage pending." },
      cache: { hit: false, expiresAt: new Date(expires).toISOString() }
    };
    report.snapshotStorage = options.monitor
      ? { status: "skipped", reason: "Watch check commits the snapshot and alerts together." }
      : queueSnapshot(report);
    signal.throwIfAborted();
    // A monitor result must not become a cache hit before its atomic commit.
    if (!options.monitor) cacheInspection(report, true);
    return report;
  } finally { release(); }
}

export function cacheInspection(report: InspectionReport, full = false) {
  if (cache.size >= 64 && !cache.has(report.token.address)) cache.delete(cache.keys().next().value!);
  cache.set(report.token.address, { report, expires: Date.parse(report.cache.expiresAt), full });
}
