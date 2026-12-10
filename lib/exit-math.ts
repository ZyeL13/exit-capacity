/**
 * EXIT CAPACITY calculation engine — isolated, pure, no I/O.
 *
 * Every function here is a pure function of its inputs: no fetch, no
 * environment, no clock, no randomness. React components and API routes
 * call these functions; they contain no business logic of their own.
 *
 * Definitions (all in USD unless stated):
 * - Reference output value for a $X sell is $X valued at the CoinGecko spot.
 * - Effective execution price (per token) = output USD / tokens sold.
 * - Effective price ratio = input USD value / output USD value (> 1 loses value).
 * - Execution cost (USD) = reference output value - actual output value.
 * - Price impact (%) = (reference price - execution price) / reference price * 100.
 * - Slippage (%) = (expected execution price - actual execution price)
 *   / expected execution price * 100. Price impact is measured against a
 *   reference price; slippage is measured against an expected execution
 *   price (here: the model estimate). They are different numbers and are
 *   never conflated. Network fees and platform fees are separate fields.
 * - Model estimate: a constant-product (x*y=k) reserve-curve proxy that
 *   assumes the primary pool is split 50/50 by value at the spot price.
 *   It is a PROXY, not a quote and not executable depth. It exists so a
 *   CoinGecko-derived estimate can be compared with the live Jupiter quote.
 *   Pool reserve_in_usd is the total of both sides; token-side depth is
 *   not published by the provider, so the 50/50 split is a stated
 *   assumption, visible in every result's `method` field.
 */

/** All seven exit sizes in USD, smallest first. */
export const EXIT_SIZES = [100, 250, 500, 1_000, 2_500, 5_000, 10_000] as const;
/** The three sizes quoted inside /api/inspect (kept: seven sequential quotes exceed the 10s response budget). */
export const CORE_SIZES = [100, 1_000, 10_000] as const;
/** The four sizes fetched progressively, one per request, via /api/quotes. */
export const EXTRA_SIZES = [250, 500, 2_500, 5_000] as const;

export type ModelEstimate = {
  sellUsd: number;
  available: boolean;
  reason: string | null;
  method: "reserve-curve-proxy";
  tokensSold: number | null;
  spotValueUsd: number | null;
  modelOutputUsd: number | null;
  executionCostUsd: number | null;
  modelImpactPct: number | null;
  effectivePriceUsd: number | null;
  effectivePriceRatio: number | null;
};

export type OhlcvBar = {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type StressScenarioId =
  | "baseline"
  | "reserve-10"
  | "reserve-25"
  | "reserve-50"
  | "volume-50"
  | "volatility-1sigma";

export const STRESS_SCENARIOS: { id: StressScenarioId; label: string; assumption: string }[] = [
  { id: "baseline", label: "Current conditions", assumption: "No stress applied. Live Jupiter quote and model estimate as observed." },
  { id: "reserve-10", label: "Reserve −10%", assumption: "Hypothetical: primary-pool total reserve falls 10%. Modelled as a 10% effective-reserve haircut in the reserve-curve proxy. Not a quote and not a market event." },
  { id: "reserve-25", label: "Reserve −25%", assumption: "Hypothetical: primary-pool total reserve falls 25%. Modelled as a 25% effective-reserve haircut in the reserve-curve proxy. Not a quote and not a market event." },
  { id: "reserve-50", label: "Reserve −50%", assumption: "Hypothetical: primary-pool total reserve falls 50%. Modelled as a 50% effective-reserve haircut in the reserve-curve proxy. Not a quote and not a market event." },
  { id: "volume-50", label: "Volume −50%", assumption: "Hypothetical: 24h volume falls 50%. A 50% volume fall is modelled as a 50% effective-reserve haircut (stated proxy assumption, not a measured relationship). Not a quote and not a market event." },
  { id: "volatility-1sigma", label: "Volatility stress (1σ)", assumption: "Hypothetical adverse 1σ price move: the price moves against the seller by one daily standard deviation before execution. Stressed output is the baseline model output reduced by 1σ. Not a quote and not a market event." }
];

export type StressResult = {
  scenario: StressScenarioId;
  label: string;
  assumption: string;
  available: boolean;
  reason: string | null;
  /** Effective-reserve multiplier applied; null for the volatility scenario (adverse price move, not a reserve haircut). */
  reserveFactor: number | null;
  stressedOutputUsd: number | null;
  stressedCostUsd: number | null;
  stressedImpactPct: number | null;
  /** (stressed output - baseline output) / baseline output * 100. */
  outputChangePct: number | null;
  /** (stressed cost - baseline cost) / baseline cost * 100; null when the baseline cost is not positive. */
  costChangePct: number | null;
};

export type CapacityQuote = { outputUsd: number; executionPriceUsd: number } | null;

export type CapacityResult = {
  available: boolean;
  reason: string | null;
  /** Largest whole-dollar size verified to satisfy both caps, or null. */
  capacityUsd: number | null;
  /** Smallest whole-dollar size known to violate a cap, or null when the search bound itself satisfied the caps. */
  upperBoundUsd: number | null;
  bindingConstraint: "execution-cost" | "slippage" | "max-size" | null;
  probes: number;
  maxCostPct: number;
  maxSlippagePct: number;
  method: "reserve-curve-proxy" | "live-quote";
};

export type SizeComparison = {
  sellUsd: number;
  model: ModelEstimate;
  quoteAvailable: boolean;
  quoteOutputUsd: number | null;
  quoteExecutionPriceUsd: number | null;
  /** Spot value minus quoted output; null without a quote. Negative means the quote came back above spot. */
  executionCostUsd: number | null;
  /** (model execution price - quoted execution price) / model execution price * 100; null without a quote or model. */
  slippageVsModelPct: number | null;
  feeUsd: number | null;
  netOutputUsd: number | null;
  quoteReason: string | null;
};

function usable(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Input USD value / output USD value. Null when the output is missing or not positive. */
export function effectivePriceRatio(inputUsdValue: number | null, outputUsdValue: number | null): number | null {
  if (!usable(inputUsdValue) || !usable(outputUsdValue) || outputUsdValue <= 0) return null;
  return inputUsdValue / outputUsdValue;
}

/** Reference output value minus actual output value. May be negative (above-spot quote). */
export function executionCostUsd(referenceValueUsd: number | null, actualOutputUsd: number | null): number | null {
  if (!usable(referenceValueUsd) || !usable(actualOutputUsd)) return null;
  return referenceValueUsd - actualOutputUsd;
}

/** (reference price - execution price) / reference price * 100. */
export function priceImpactPct(referencePriceUsd: number | null, executionPriceUsd: number | null): number | null {
  if (!usable(referencePriceUsd) || referencePriceUsd <= 0 || !usable(executionPriceUsd)) return null;
  return (referencePriceUsd - executionPriceUsd) / referencePriceUsd * 100;
}

/** (expected execution price - actual execution price) / expected execution price * 100. */
export function slippagePct(expectedExecutionPriceUsd: number | null, actualExecutionPriceUsd: number | null): number | null {
  if (!usable(expectedExecutionPriceUsd) || expectedExecutionPriceUsd <= 0 || !usable(actualExecutionPriceUsd)) return null;
  return (expectedExecutionPriceUsd - actualExecutionPriceUsd) / expectedExecutionPriceUsd * 100;
}

/** Fee in USD for an output at a given fee in basis points. */
export function feeUsd(outputUsd: number | null, feeBps: number | null): number | null {
  if (!usable(outputUsd) || !usable(feeBps) || feeBps < 0) return null;
  return outputUsd * feeBps / 10_000;
}

/**
 * Constant-product reserve-curve proxy for a sell of `sellUsd` at the
 * CoinGecko spot, against a pool whose total reserve is `reserveUsd`.
 * Assumes a 50/50 split by value at spot (see the module header). The
 * result is a proxy estimate, never a quote and never executable depth.
 */
export function modelEstimate(args: { sellUsd: number; spotPriceUsd: number | null; reserveUsd: number | null }): ModelEstimate {
  const { sellUsd, spotPriceUsd, reserveUsd } = args;
  const base: ModelEstimate = {
    sellUsd, available: false, reason: null, method: "reserve-curve-proxy",
    tokensSold: null, spotValueUsd: null, modelOutputUsd: null,
    executionCostUsd: null, modelImpactPct: null, effectivePriceUsd: null, effectivePriceRatio: null
  };
  if (!usable(sellUsd) || sellUsd <= 0) return { ...base, reason: "Sell size must be a positive dollar amount." };
  if (!usable(spotPriceUsd) || spotPriceUsd <= 0) return { ...base, reason: "CoinGecko spot price is missing or non-positive; no model estimate was computed." };
  if (!usable(reserveUsd) || reserveUsd <= 0) return { ...base, reason: "Primary-pool reserve is missing or non-positive; no model estimate was computed." };
  const side = reserveUsd / 2;
  const tokensSold = sellUsd / spotPriceUsd;
  const modelOutputUsd = side * sellUsd / (side + sellUsd);
  return {
    ...base,
    available: true,
    tokensSold,
    spotValueUsd: sellUsd,
    modelOutputUsd,
    executionCostUsd: sellUsd - modelOutputUsd,
    modelImpactPct: (sellUsd - modelOutputUsd) / sellUsd * 100,
    effectivePriceUsd: modelOutputUsd / tokensSold,
    effectivePriceRatio: sellUsd / modelOutputUsd
  };
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function sampleStddev(values: number[]): number {
  const avg = mean(values);
  return Math.sqrt(values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (values.length - 1));
}

/** Sample standard deviation of daily close-to-close returns, in percent. Needs at least 3 bars. */
export function dailyVolatilityPct(bars: OhlcvBar[]): { volatilityPct: number | null; barsUsed: number; reason: string | null } {
  const barsUsed = bars.length;
  if (bars.length < 3) return { volatilityPct: null, barsUsed, reason: "At least 3 daily bars are needed for volatility." };
  const closes = bars.map(bar => bar.close);
  if (closes.some(close => !usable(close) || close <= 0)) return { volatilityPct: null, barsUsed, reason: "OHLCV bars contain a non-positive or non-finite close." };
  const returns: number[] = [];
  for (let i = 1; i < closes.length; i++) returns.push(closes[i] / closes[i - 1] - 1);
  return { volatilityPct: sampleStddev(returns) * 100, barsUsed, reason: null };
}

/** Coefficient of variation (sample stdev / mean) of daily volumes. Needs at least 2 bars. */
export function volumeCoefficientOfVariation(bars: OhlcvBar[]): { cv: number | null; barsUsed: number; reason: string | null } {
  const barsUsed = bars.length;
  if (bars.length < 2) return { cv: null, barsUsed, reason: "At least 2 daily bars are needed for volume consistency." };
  const volumes = bars.map(bar => bar.volume);
  if (volumes.some(volume => !usable(volume) || volume < 0)) return { cv: null, barsUsed, reason: "OHLCV bars contain a negative or non-finite volume." };
  const avg = mean(volumes);
  if (avg <= 0) return { cv: null, barsUsed, reason: "Daily volumes are all zero." };
  return { cv: sampleStddev(volumes) / avg, barsUsed, reason: null };
}

function unavailableStress(scenario: StressScenarioId, reason: string): StressResult {
  const meta = STRESS_SCENARIOS.find(item => item.id === scenario)!;
  return {
    scenario, label: meta.label, assumption: meta.assumption,
    available: false, reason, reserveFactor: null,
    stressedOutputUsd: null, stressedCostUsd: null, stressedImpactPct: null,
    outputChangePct: null, costChangePct: null
  };
}

/**
 * Applies one hypothetical stress scenario to the reserve-curve proxy.
 * Returns the unstressed baseline estimate alongside the stressed result
 * so callers can show baseline vs stressed side by side. Jupiter cannot
 * quote a hypothetical world, so stressed numbers are proxy outputs and
 * are labelled as such in every scenario's `assumption`.
 */
export function applyStress(args: {
  sellUsd: number;
  spotPriceUsd: number | null;
  reserveUsd: number | null;
  scenario: StressScenarioId;
  volatilityPct: number | null;
}): { baseline: ModelEstimate; stressed: StressResult } {
  const { sellUsd, spotPriceUsd, reserveUsd, scenario, volatilityPct } = args;
  const baseline = modelEstimate({ sellUsd, spotPriceUsd, reserveUsd });
  const meta = STRESS_SCENARIOS.find(item => item.id === scenario)!;
  if (!baseline.available) return { baseline, stressed: unavailableStress(scenario, baseline.reason ?? "Model estimate unavailable.") };
  const baselineOutput = baseline.modelOutputUsd!;
  const baselineCost = baseline.executionCostUsd!;
  const finish = (output: number, reserveFactor: number | null): StressResult => {
    const cost = sellUsd - output;
    return {
      scenario, label: meta.label, assumption: meta.assumption,
      available: true, reason: null, reserveFactor,
      stressedOutputUsd: output,
      stressedCostUsd: cost,
      stressedImpactPct: (sellUsd - output) / sellUsd * 100,
      outputChangePct: (output - baselineOutput) / baselineOutput * 100,
      costChangePct: baselineCost > 0 ? (cost - baselineCost) / baselineCost * 100 : null
    };
  };
  switch (scenario) {
    case "baseline":
      return { baseline, stressed: finish(baselineOutput, 1) };
    case "reserve-10":
    case "reserve-25":
    case "reserve-50": {
      const factor = scenario === "reserve-10" ? 0.9 : scenario === "reserve-25" ? 0.75 : 0.5;
      const stressed = modelEstimate({ sellUsd, spotPriceUsd, reserveUsd: reserveUsd! * factor });
      if (!stressed.available || stressed.modelOutputUsd === null) return { baseline, stressed: unavailableStress(scenario, stressed.reason ?? "Stressed model estimate unavailable.") };
      return { baseline, stressed: finish(stressed.modelOutputUsd, factor) };
    }
    case "volume-50": {
      // Stated proxy assumption (see STRESS_SCENARIOS): the volume fall is
      // modelled as a 50% effective-reserve haircut. This is not a measured
      // relationship between volume and reserve.
      const stressed = modelEstimate({ sellUsd, spotPriceUsd, reserveUsd: reserveUsd! * 0.5 });
      if (!stressed.available || stressed.modelOutputUsd === null) return { baseline, stressed: unavailableStress(scenario, stressed.reason ?? "Stressed model estimate unavailable.") };
      return { baseline, stressed: finish(stressed.modelOutputUsd, 0.5) };
    }
    case "volatility-1sigma": {
      if (!usable(volatilityPct) || volatilityPct < 0) {
        return { baseline, stressed: unavailableStress(scenario, "Daily volatility is unavailable (fewer than 3 OHLCV bars), so the volatility stress cannot be computed.") };
      }
      // Clamp at zero: a daily volatility above 100% (possible for
      // memecoins) would otherwise produce a negative stressed output
      // (round-2 audit L-NEW-1). A 1σ move cannot lose more than the sale.
      return { baseline, stressed: finish(Math.max(0, baselineOutput * (1 - volatilityPct / 100)), null) };
    }
  }
}

/** Builds a quote function from the reserve-curve proxy (instant, no network). */
export function modelQuoteFn(spotPriceUsd: number, reserveUsd: number): (sellUsd: number) => CapacityQuote {
  return (sellUsd: number) => {
    const estimate = modelEstimate({ sellUsd, spotPriceUsd, reserveUsd });
    if (!estimate.available || estimate.modelOutputUsd === null || estimate.effectivePriceUsd === null) return null;
    return { outputUsd: estimate.modelOutputUsd, executionPriceUsd: estimate.effectivePriceUsd };
  };
}

/**
 * Binary search for the largest whole-dollar sell size satisfying both
 * caps, over any quote function. The search is capped at `maxProbes`
 * (default 8): the result reports the largest size VERIFIED to satisfy
 * the caps, plus the smallest size known to violate one (`upperBoundUsd`).
 * Returns `available: false` when the quote function cannot answer, or
 * when even the smallest size breaks a cap.
 *
 * Honesty note (round-2 audit M-NEW-1): when `quote` and
 * `expectedExecutionPrice` come from the same model (the production
 * wiring: `modelQuoteFn` + `modelEstimate`), slippage is identically 0
 * on every probe, so the search reduces to the execution-cost cap and
 * `bindingConstraint` can only be "execution-cost" or "max-size". The 1%
 * slippage cap binds only when the quote function is independent of the
 * expected price (e.g. a live Jupiter quote). Callers must not describe
 * model-based capacity as verified against both caps.
 */
export function findExitCapacity(args: {
  quote: (sellUsd: number) => CapacityQuote;
  expectedExecutionPrice: (sellUsd: number) => number | null;
  spotPriceUsd: number;
  minUsd?: number;
  maxUsd?: number;
  maxCostPct?: number;
  maxSlippagePct?: number;
  maxProbes?: number;
  method: CapacityResult["method"];
}): CapacityResult {
  const minUsd = args.minUsd ?? 100;
  const maxUsd = args.maxUsd ?? 10_000;
  const maxCostPct = args.maxCostPct ?? 2;
  const maxSlippagePct = args.maxSlippagePct ?? 1;
  const maxProbes = args.maxProbes ?? 8;
  const base: CapacityResult = {
    available: false, reason: null, capacityUsd: null, upperBoundUsd: null,
    bindingConstraint: null, probes: 0, maxCostPct, maxSlippagePct, method: args.method
  };
  if (!usable(args.spotPriceUsd) || args.spotPriceUsd <= 0) {
    return { ...base, reason: "Spot price is missing or non-positive; exit capacity cannot be computed." };
  }
  let probes = 0;
  const evaluate = (size: number): { costPct: number; slippagePct: number; satisfies: boolean } | null => {
    probes++;
    const quote = args.quote(size);
    if (quote === null) return null;
    const expected = args.expectedExecutionPrice(size);
    if (!usable(expected) || expected <= 0) return null;
    const costPct = (size - quote.outputUsd) / size * 100;
    const slip = slippagePct(expected, quote.executionPriceUsd);
    if (slip === null) return null;
    return { costPct, slippagePct: slip, satisfies: costPct <= maxCostPct && slip <= maxSlippagePct };
  };
  const smallest = evaluate(minUsd);
  if (smallest === null) return { ...base, probes, reason: "Quote unavailable during capacity search; no capacity was computed." };
  if (!smallest.satisfies) {
    return { ...base, probes, upperBoundUsd: minUsd, reason: `Even the smallest size ($${minUsd.toLocaleString("en-US")}) exceeds the ${maxCostPct}% execution-cost / ${maxSlippagePct}% slippage limits.` };
  }
  const largest = evaluate(maxUsd);
  if (largest === null) return { ...base, probes, reason: "Quote unavailable during capacity search; no capacity was computed." };
  if (largest.satisfies) {
    return { ...base, available: true, capacityUsd: maxUsd, upperBoundUsd: null, bindingConstraint: "max-size", probes };
  }
  let lo = minUsd;
  let hi = maxUsd;
  let atCapacity = smallest;
  while (probes < maxProbes && hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    const result = evaluate(mid);
    if (result === null) return { ...base, probes, reason: "Quote unavailable during capacity search; no capacity was computed." };
    if (result.satisfies) { lo = mid; atCapacity = result; } else hi = mid;
  }
  const costUtil = atCapacity.costPct / maxCostPct;
  const slipUtil = atCapacity.slippagePct / maxSlippagePct;
  return {
    ...base, available: true, capacityUsd: lo, upperBoundUsd: hi,
    bindingConstraint: costUtil >= slipUtil ? "execution-cost" : "slippage", probes
  };
}

/** One estimate-vs-quote comparison row for a single exit size. */
export function compareSize(args: {
  sellUsd: number;
  spotPriceUsd: number | null;
  reserveUsd: number | null;
  quote: { outputUsd: number | null; executionPriceUsd: number | null; feeBps: number | null } | null;
}): SizeComparison {
  const model = modelEstimate({ sellUsd: args.sellUsd, spotPriceUsd: args.spotPriceUsd, reserveUsd: args.reserveUsd });
  const quote = args.quote;
  if (quote === null || quote.outputUsd === null || quote.executionPriceUsd === null) {
    return {
      sellUsd: args.sellUsd, model, quoteAvailable: false,
      quoteOutputUsd: quote?.outputUsd ?? null, quoteExecutionPriceUsd: quote?.executionPriceUsd ?? null,
      executionCostUsd: null, slippageVsModelPct: null, feeUsd: null, netOutputUsd: null,
      quoteReason: "No Jupiter quote returned for this size."
    };
  }
  const fee = feeUsd(quote.outputUsd, quote.feeBps);
  return {
    sellUsd: args.sellUsd, model, quoteAvailable: true,
    quoteOutputUsd: quote.outputUsd, quoteExecutionPriceUsd: quote.executionPriceUsd,
    executionCostUsd: executionCostUsd(args.sellUsd, quote.outputUsd),
    slippageVsModelPct: model.effectivePriceUsd === null ? null : slippagePct(model.effectivePriceUsd, quote.executionPriceUsd),
    feeUsd: fee,
    netOutputUsd: fee === null ? quote.outputUsd : quote.outputUsd - fee,
    quoteReason: null
  };
}
