import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compareSize,
  dailyVolatilityPct,
  effectivePriceRatio,
  executionCostUsd,
  feeUsd,
  findExitCapacity,
  modelEstimate,
  modelQuoteFn,
  applyStress,
  priceImpactPct,
  slippagePct,
  volumeCoefficientOfVariation,
  type OhlcvBar
} from "../lib/exit-math";

const approx = (actual: number | null, expected: number, tolerance = 1e-9) => {
  assert.notEqual(actual, null, `expected ${expected}, got null`);
  assert.ok(Math.abs(actual! - expected) <= tolerance, `expected ${expected} ± ${tolerance}, got ${actual}`);
};

// Reference case used across tests: $100 sell, spot $100, reserve $120,000.
// CPMM 50/50 proxy: token-side value = quote-side value = $60,000.
// output = 60000 * 100 / (60000 + 100) = 99.833610648...
// impact = cost = 100 / 60100 * 100 = 0.166389351...

test("ENGINE: effective price ratio is input USD / output USD; zero or missing output is unavailable", () => {
  approx(effectivePriceRatio(100, 99), 100 / 99);
  approx(effectivePriceRatio(100, 100), 1);
  assert.equal(effectivePriceRatio(100, 0), null);
  assert.equal(effectivePriceRatio(100, -5), null);
  assert.equal(effectivePriceRatio(null, 99), null);
  assert.equal(effectivePriceRatio(100, null), null);
  assert.equal(effectivePriceRatio(100, Number.NaN), null);
});

test("ENGINE: execution cost is reference output value minus actual output value; above-spot stays negative", () => {
  approx(executionCostUsd(100, 98.5), 1.5);
  approx(executionCostUsd(100, 101), -1);
  assert.equal(executionCostUsd(100, 100), 0);
  assert.equal(executionCostUsd(null, 98.5), null);
  assert.equal(executionCostUsd(100, null), null);
  assert.equal(executionCostUsd(100, Number.POSITIVE_INFINITY), null);
});

test("ENGINE: price impact is (reference - execution) / reference; zero reference is unavailable", () => {
  approx(priceImpactPct(100, 99), 1);
  approx(priceImpactPct(100, 101), -1);
  assert.equal(priceImpactPct(100, 100), 0);
  assert.equal(priceImpactPct(0, 99), null);
  assert.equal(priceImpactPct(null, 99), null);
  assert.equal(priceImpactPct(100, null), null);
  assert.equal(priceImpactPct(-50, 99), null);
});

test("ENGINE: slippage is (expected - actual) / expected; zero expected is unavailable", () => {
  approx(slippagePct(100, 99.5), 0.5);
  approx(slippagePct(100, 100.5), -0.5);
  assert.equal(slippagePct(100, 100), 0);
  assert.equal(slippagePct(0, 99), null);
  assert.equal(slippagePct(null, 99), null);
  assert.equal(slippagePct(100, null), null);
});

test("ENGINE: fee is output * feeBps / 10000; missing or negative feeBps is unavailable", () => {
  approx(feeUsd(1000, 10), 1);
  approx(feeUsd(500.31, 10), 0.50031);
  assert.equal(feeUsd(1000, 0), 0);
  assert.equal(feeUsd(1000, null), null);
  assert.equal(feeUsd(1000, -10), null);
  assert.equal(feeUsd(null, 10), null);
});

test("ENGINE: model estimate matches the hand-computed CPMM 50/50 proxy for the reference case", () => {
  const result = modelEstimate({ sellUsd: 100, spotPriceUsd: 100, reserveUsd: 120_000 });
  assert.equal(result.available, true);
  assert.equal(result.reason, null);
  assert.equal(result.method, "reserve-curve-proxy");
  approx(result.tokensSold, 1);
  approx(result.spotValueUsd, 100);
  approx(result.modelOutputUsd, 6_000_000 / 60_100);
  approx(result.executionCostUsd, 100 - 6_000_000 / 60_100);
  approx(result.modelImpactPct, 100 / 60_100 * 100);
  approx(result.effectivePriceUsd, 6_000_000 / 60_100);
  approx(result.effectivePriceRatio, 100 / (6_000_000 / 60_100));
});

test("ENGINE: model estimate is unavailable, never invented, for zero/missing inputs", () => {
  for (const args of [
    { sellUsd: 0, spotPriceUsd: 100, reserveUsd: 120_000 },
    { sellUsd: -100, spotPriceUsd: 100, reserveUsd: 120_000 },
    { sellUsd: 100, spotPriceUsd: 0, reserveUsd: 120_000 },
    { sellUsd: 100, spotPriceUsd: null, reserveUsd: 120_000 },
    { sellUsd: 100, spotPriceUsd: 100, reserveUsd: 0 },
    { sellUsd: 100, spotPriceUsd: 100, reserveUsd: null },
    { sellUsd: 100, spotPriceUsd: 100, reserveUsd: -50 },
    { sellUsd: Number.NaN, spotPriceUsd: 100, reserveUsd: 120_000 }
  ]) {
    const result = modelEstimate(args);
    assert.equal(result.available, false, JSON.stringify(args));
    assert.equal(result.modelOutputUsd, null);
    assert.equal(result.modelImpactPct, null);
    assert.equal(result.executionCostUsd, null);
    assert.ok(typeof result.reason === "string" && result.reason.length > 0);
  }
});

test("ENGINE: model estimate stays finite for a sell far larger than the reserve", () => {
  const result = modelEstimate({ sellUsd: 10_000, spotPriceUsd: 100, reserveUsd: 1_000 });
  assert.equal(result.available, true);
  // Output approaches the $500 quote-side value but never reaches it.
  assert.ok(result.modelOutputUsd! > 400 && result.modelOutputUsd! < 500);
  assert.ok(result.modelImpactPct! > 90 && result.modelImpactPct! < 100);
});

test("ENGINE: daily volatility is the sample stdev of close-to-close returns; too few bars is unavailable", () => {
  const bars: OhlcvBar[] = [
    { timestamp: 1, open: 100, high: 101, low: 99, close: 100, volume: 100 },
    { timestamp: 2, open: 100, high: 103, low: 100, close: 102, volume: 200 },
    { timestamp: 3, open: 102, high: 102, low: 100, close: 101, volume: 150 },
    { timestamp: 4, open: 101, high: 104, low: 101, close: 103, volume: 300 },
    { timestamp: 5, open: 103, high: 106, low: 103, close: 105, volume: 250 }
  ];
  const returns = [0.02, 101 / 102 - 1, 103 / 101 - 1, 105 / 103 - 1];
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((a, r) => a + (r - mean) ** 2, 0) / (returns.length - 1);
  const expected = Math.sqrt(variance) * 100;
  const result = dailyVolatilityPct(bars);
  assert.equal(result.barsUsed, 5);
  assert.equal(result.reason, null);
  approx(result.volatilityPct, expected, 1e-9);
  assert.deepEqual(dailyVolatilityPct(bars.slice(0, 2)), { volatilityPct: null, barsUsed: 2, reason: "At least 3 daily bars are needed for volatility." });
  assert.deepEqual(dailyVolatilityPct([]), { volatilityPct: null, barsUsed: 0, reason: "At least 3 daily bars are needed for volatility." });
  const bad = dailyVolatilityPct([
    { timestamp: 1, open: 100, high: 100, low: 100, close: 100, volume: 10 },
    { timestamp: 2, open: 100, high: 100, low: 100, close: 0, volume: 10 },
    { timestamp: 3, open: 100, high: 100, low: 100, close: 100, volume: 10 }
  ]);
  assert.equal(bad.volatilityPct, null);
  assert.ok(bad.reason !== null);
});

test("ENGINE: volume consistency is the coefficient of variation of daily volumes", () => {
  const bars: OhlcvBar[] = [
    { timestamp: 1, open: 1, high: 1, low: 1, close: 1, volume: 100 },
    { timestamp: 2, open: 1, high: 1, low: 1, close: 1, volume: 200 },
    { timestamp: 3, open: 1, high: 1, low: 1, close: 1, volume: 300 }
  ];
  // mean 200, sample stdev 100 -> CV 0.5
  const result = volumeCoefficientOfVariation(bars);
  approx(result.cv, 0.5);
  assert.equal(result.barsUsed, 3);
  assert.deepEqual(volumeCoefficientOfVariation(bars.slice(0, 1)), { cv: null, barsUsed: 1, reason: "At least 2 daily bars are needed for volume consistency." });
  const zero = volumeCoefficientOfVariation([
    { timestamp: 1, open: 1, high: 1, low: 1, close: 1, volume: 0 },
    { timestamp: 2, open: 1, high: 1, low: 1, close: 1, volume: 0 }
  ]);
  assert.equal(zero.cv, null);
});

test("ENGINE: reserve stress matches hand computation; volume and volatility scenarios are labelled proxies", () => {
  const base = applyStress({ sellUsd: 100, spotPriceUsd: 100, reserveUsd: 120_000, scenario: "baseline", volatilityPct: 2 });
  approx(base.stressed.stressedOutputUsd, 6_000_000 / 60_100);
  assert.equal(base.stressed.outputChangePct, 0);
  assert.equal(base.stressed.reserveFactor, 1);

  const stressed25 = applyStress({ sellUsd: 100, spotPriceUsd: 100, reserveUsd: 120_000, scenario: "reserve-25", volatilityPct: 2 });
  // Reserve $90,000 -> side $45,000: output = 45000*100/45100.
  approx(stressed25.stressed.stressedOutputUsd, 4_500_000 / 45_100);
  approx(stressed25.stressed.stressedImpactPct, 100 / 45_100 * 100);
  assert.equal(stressed25.stressed.reserveFactor, 0.75);
  approx(stressed25.stressed.outputChangePct, (4_500_000 / 45_100 - 6_000_000 / 60_100) / (6_000_000 / 60_100) * 100);
  assert.match(stressed25.stressed.assumption, /proxy/i);

  const stressed50 = applyStress({ sellUsd: 100, spotPriceUsd: 100, reserveUsd: 120_000, scenario: "reserve-50", volatilityPct: 2 });
  approx(stressed50.stressed.stressedOutputUsd, 3_000_000 / 30_100);
  assert.equal(stressed50.stressed.reserveFactor, 0.5);

  const volume = applyStress({ sellUsd: 100, spotPriceUsd: 100, reserveUsd: 120_000, scenario: "volume-50", volatilityPct: 2 });
  assert.equal(volume.stressed.reserveFactor, 0.5);
  assert.match(volume.stressed.assumption, /50% volume fall.*50% effective-reserve haircut/);
  assert.match(volume.stressed.assumption, /stated proxy assumption, not a measured relationship/);

  const vol = applyStress({ sellUsd: 100, spotPriceUsd: 100, reserveUsd: 120_000, scenario: "volatility-1sigma", volatilityPct: 2 });
  approx(vol.stressed.stressedOutputUsd, (6_000_000 / 60_100) * 0.98);
  assert.equal(vol.stressed.reserveFactor, null);
  assert.match(vol.stressed.assumption, /adverse 1σ price move/);

  const volMissing = applyStress({ sellUsd: 100, spotPriceUsd: 100, reserveUsd: 120_000, scenario: "volatility-1sigma", volatilityPct: null });
  assert.equal(volMissing.stressed.available, false);
  assert.equal(volMissing.stressed.stressedOutputUsd, null);
  assert.match(volMissing.stressed.reason ?? "", /volatility/);

  const noData = applyStress({ sellUsd: 100, spotPriceUsd: 100, reserveUsd: null, scenario: "reserve-25", volatilityPct: 2 });
  assert.equal(noData.baseline.available, false);
  assert.equal(noData.stressed.available, false);
});

test("ENGINE: volatility stress above 100% clamps stressed output at zero, never negative", () => {
  // A memecoin with +200% days can have daily volatility above 100%.
  // A 1σ adverse move cannot lose more than the sale itself.
  const result = applyStress({ sellUsd: 100, spotPriceUsd: 100, reserveUsd: 120_000, scenario: "volatility-1sigma", volatilityPct: 150 });
  assert.equal(result.stressed.available, true);
  assert.equal(result.stressed.stressedOutputUsd, 0);
  assert.equal(result.stressed.stressedCostUsd, 100);
  assert.equal(result.stressed.stressedImpactPct, 100);
  assert.equal(result.stressed.outputChangePct, -100);
});

test("ENGINE: model-vs-model capacity never binds on slippage (round-2 audit M-NEW-1)", () => {
  // When quote and expected price come from the same model, slippage is
  // identically 0 on every probe, so the search reduces to the cost cap.
  // "slippage" as bindingConstraint is only reachable with an independent
  // quote function (see the live-quote slippage test below).
  for (const reserve of [1_000, 10_000, 120_000, 1_000_000, 10_000_000]) {
    const quote = modelQuoteFn(100, reserve);
    const expected = (sellUsd: number) => modelEstimate({ sellUsd, spotPriceUsd: 100, reserveUsd: reserve }).effectivePriceUsd;
    const result = findExitCapacity({ quote, expectedExecutionPrice: expected, spotPriceUsd: 100, method: "reserve-curve-proxy" });
    assert.notEqual(result.bindingConstraint, "slippage", `reserve ${reserve} bound on slippage`);
    assert.ok(result.bindingConstraint === "execution-cost" || result.bindingConstraint === "max-size" || result.bindingConstraint === null, `reserve ${reserve}: ${result.bindingConstraint}`);
  }
});

test("ENGINE: capacity search finds the cost-bound size for the reference case (hand-computed ≈ $1,224)", () => {
  // Cost% at size X = X / (60000 + X) * 100 <= 2  ->  X <= 1224.49.
  const quote = modelQuoteFn(100, 120_000);
  const expected = (sellUsd: number) => modelEstimate({ sellUsd, spotPriceUsd: 100, reserveUsd: 120_000 }).effectivePriceUsd;
  const result = findExitCapacity({ quote, expectedExecutionPrice: expected, spotPriceUsd: 100, method: "reserve-curve-proxy" });
  assert.equal(result.available, true);
  assert.equal(result.method, "reserve-curve-proxy");
  assert.equal(result.bindingConstraint, "execution-cost");
  assert.equal(result.probes, 8);
  // 8 probes verify $1,182 (true value ≈ $1,224); the search reports the
  // verified lower bound plus the smallest known violating size.
  assert.ok(result.capacityUsd !== null && result.capacityUsd >= 1170 && result.capacityUsd <= 1230, `capacity ${result.capacityUsd}`);
  assert.equal(result.upperBoundUsd, 1337);
});

test("ENGINE: capacity search is unavailable when the quote function returns nothing", () => {
  const result = findExitCapacity({
    quote: () => null,
    expectedExecutionPrice: () => 100,
    spotPriceUsd: 100,
    method: "live-quote"
  });
  assert.equal(result.available, false);
  assert.equal(result.capacityUsd, null);
  assert.match(result.reason ?? "", /[Qq]uote unavailable/);
});

test("ENGINE: capacity is below the minimum size when even $100 breaks the caps", () => {
  const quote = modelQuoteFn(100, 1_000); // $100 sell into a $1,000 reserve: ~16.7% cost.
  const expected = (sellUsd: number) => modelEstimate({ sellUsd, spotPriceUsd: 100, reserveUsd: 1_000 }).effectivePriceUsd;
  const result = findExitCapacity({ quote, expectedExecutionPrice: expected, spotPriceUsd: 100, method: "reserve-curve-proxy" });
  assert.equal(result.available, false);
  assert.equal(result.capacityUsd, null);
  assert.match(result.reason ?? "", /smallest size/);
});

test("ENGINE: capacity hits the search bound when the pool is deep enough", () => {
  const quote = modelQuoteFn(100, 10_000_000);
  const expected = (sellUsd: number) => modelEstimate({ sellUsd, spotPriceUsd: 100, reserveUsd: 10_000_000 }).effectivePriceUsd;
  const result = findExitCapacity({ quote, expectedExecutionPrice: expected, spotPriceUsd: 100, method: "reserve-curve-proxy" });
  assert.equal(result.available, true);
  assert.equal(result.capacityUsd, 10_000);
  assert.equal(result.bindingConstraint, "max-size");
});

test("ENGINE: capacity binds on slippage when the quote deviates from the model as size grows", () => {
  // Deep reserve keeps model cost tiny; the quote's execution price drifts
  // from the model by size/5000 percent, so slippage hits 1% near $5,000.
  const quote = (sellUsd: number) => {
    const model = modelEstimate({ sellUsd, spotPriceUsd: 100, reserveUsd: 10_000_000 });
    if (!model.available || model.effectivePriceUsd === null) return null;
    const exec = model.effectivePriceUsd * (1 - sellUsd / 500_000);
    return { outputUsd: exec * (sellUsd / 100), executionPriceUsd: exec };
  };
  const expected = (sellUsd: number) => modelEstimate({ sellUsd, spotPriceUsd: 100, reserveUsd: 10_000_000 }).effectivePriceUsd;
  const result = findExitCapacity({ quote, expectedExecutionPrice: expected, spotPriceUsd: 100, method: "live-quote" });
  assert.equal(result.available, true);
  assert.equal(result.bindingConstraint, "slippage");
  assert.ok(result.capacityUsd !== null && result.capacityUsd >= 4800 && result.capacityUsd <= 5200, `capacity ${result.capacityUsd}`);
});

test("ENGINE: capacity search honours custom caps and probe limits", () => {
  const quote = modelQuoteFn(100, 120_000);
  const expected = (sellUsd: number) => modelEstimate({ sellUsd, spotPriceUsd: 100, reserveUsd: 120_000 }).effectivePriceUsd;
  const strict = findExitCapacity({ quote, expectedExecutionPrice: expected, spotPriceUsd: 100, maxCostPct: 0.5, maxSlippagePct: 0.5, maxProbes: 4, method: "reserve-curve-proxy" });
  assert.equal(strict.available, true);
  assert.equal(strict.probes, 4);
  assert.equal(strict.maxCostPct, 0.5);
  // Cost 0.5% -> X <= ~301.5, so a 4-probe search lands near or below it.
  assert.ok(strict.capacityUsd !== null && strict.capacityUsd <= 400, `capacity ${strict.capacityUsd}`);
});

test("ENGINE: size comparison separates model estimate, quote cost, slippage vs model, and fee", () => {
  const row = compareSize({
    sellUsd: 100, spotPriceUsd: 100, reserveUsd: 120_000,
    quote: { outputUsd: 99.5, executionPriceUsd: 99.5, feeBps: 10 }
  });
  assert.equal(row.quoteAvailable, true);
  approx(row.model.modelOutputUsd, 6_000_000 / 60_100);
  approx(row.executionCostUsd, 0.5); // spot value $100 - quoted $99.50
  approx(row.slippageVsModelPct, (6_000_000 / 60_100 - 99.5) / (6_000_000 / 60_100) * 100);
  approx(row.feeUsd, 0.0995);
  approx(row.netOutputUsd, 99.5 - 0.0995);
  assert.equal(row.quoteReason, null);

  const missing = compareSize({ sellUsd: 100, spotPriceUsd: 100, reserveUsd: 120_000, quote: null });
  assert.equal(missing.quoteAvailable, false);
  assert.equal(missing.executionCostUsd, null);
  assert.equal(missing.slippageVsModelPct, null);
  assert.equal(missing.feeUsd, null);
  assert.equal(missing.quoteReason, "No Jupiter quote returned for this size.");
});
