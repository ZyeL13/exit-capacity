import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRiskProfile, type RiskProfileInput } from "../lib/risk-profile";

const AT = "2026-12-10T12:00:00.000Z";
const AT_MS = Date.parse(AT);

function input(overrides: Partial<RiskProfileInput> = {}): RiskProfileInput {
  return {
    primaryReserveUsd: 14_320_000,
    volume24hUsd: 79_900_000,
    volumeToLiquidity: 5.59,
    volatilityPct: 3,
    poolAgeDays: 1000,
    poolCount: 20,
    baseTokenPoolCount: 5,
    volumeCv: 0.4,
    largestImpactPct: 0.1,
    inspectedAt: AT,
    asOfMs: AT_MS,
    ...overrides
  };
}

test("RISK: deep liquid wSOL-like token scores LOW with only turnover + consistency contributing", () => {
  const result = buildRiskProfile(input());
  // turnover >5x but deep + many pools: 4. Consistency CV 0.4: 3. Everything else 0.
  assert.equal(result.score, 7);
  assert.equal(result.classification, "LOW");
  assert.equal(result.factors.length, 8);
  assert.equal(result.factors.reduce((sum, f) => sum + f.maxPoints, 0), 100);
  assert.match(result.explanation, /Highest contributions: Volume \/ liquidity \(4\/12\), Liquidity consistency \(3\/10\)/);
  assert.match(result.method, /not a validated risk model/);
});

test("RISK: thin young token with no quote scores ELEVATED", () => {
  const result = buildRiskProfile(input({
    primaryReserveUsd: 5_000,
    volume24hUsd: 500,
    volumeToLiquidity: 0.1,
    volatilityPct: null,
    poolAgeDays: 3,
    poolCount: 1,
    baseTokenPoolCount: 1,
    volumeCv: null,
    largestImpactPct: null
  }));
  // 20 + 0 + 10 + 6 + 10 + 6 (few-pool fallback) + 10 + 0 = 62.
  assert.equal(result.score, 62);
  assert.equal(result.classification, "ELEVATED");
});

test("RISK: completely missing evidence scores partial penalties, never zero", () => {
  const result = buildRiskProfile(input({
    primaryReserveUsd: null,
    volume24hUsd: null,
    volumeToLiquidity: null,
    volatilityPct: null,
    poolAgeDays: null,
    poolCount: 0,
    baseTokenPoolCount: 0,
    volumeCv: null,
    largestImpactPct: null
  }));
  // 15 + 6 + 6 + 6 + 5 + 6 + 10 + 0 = 54.
  assert.equal(result.score, 54);
  assert.equal(result.classification, "ELEVATED");
});

test("RISK: classification boundaries are 25 / 50 / 75", () => {
  const at24 = buildRiskProfile(input({
    primaryReserveUsd: 50_000, // 14
    volume24hUsd: 50_000, // 6
    volumeToLiquidity: 5.59, // thin reserve -> 12... use deep instead below
    volatilityPct: 3, poolAgeDays: 1000, poolCount: 20, baseTokenPoolCount: 5,
    volumeCv: 0.2, largestImpactPct: 0.1
  }));
  // reserve 14 + turnover 12 (thin) + volume 6 = 32, not 24. Recompute below.
  assert.equal(at24.score, 32);
  assert.equal(at24.classification, "MODERATE");

  const low24 = buildRiskProfile(input({
    primaryReserveUsd: 50_000, // 14
    volume24hUsd: 50_000, // 6
    volumeToLiquidity: 1.5, // ratio <= 2 scores 0
    volatilityPct: 3, poolAgeDays: 1000, poolCount: 20, baseTokenPoolCount: 5,
    volumeCv: 0.2, largestImpactPct: 0.1
  }));
  // 14 + 0 + 6 + 0 + 0 + 0 + 0 + 0 = 20 -> LOW. Add volatility 4-8% (+4) -> 24.
  assert.equal(low24.score, 20);
  const atBoundary = buildRiskProfile(input({
    primaryReserveUsd: 50_000,
    volume24hUsd: 50_000,
    volumeToLiquidity: 1.5,
    volatilityPct: 6,
    poolAgeDays: 1000, poolCount: 20, baseTokenPoolCount: 5,
    volumeCv: 0.2, largestImpactPct: 0.1
  }));
  assert.equal(atBoundary.score, 24);
  assert.equal(atBoundary.classification, "LOW");
  const overBoundary = buildRiskProfile(input({
    primaryReserveUsd: 50_000,
    volume24hUsd: 50_000,
    volumeToLiquidity: 1.5,
    volatilityPct: 9,
    poolAgeDays: 1000, poolCount: 20, baseTokenPoolCount: 5,
    volumeCv: 0.2, largestImpactPct: 0.1
  }));
  // volatility >8% scores 8 instead of 4 -> 28.
  assert.equal(overBoundary.score, 28);
  assert.equal(overBoundary.classification, "MODERATE");
});

test("RISK: exact scores 50 and 75 land on ELEVATED and SEVERE", () => {
  const at50 = buildRiskProfile(input({
    primaryReserveUsd: 50_000, // 14
    volume24hUsd: 5_000, // 10
    volumeToLiquidity: 3, // 2
    volatilityPct: 10, // 8
    poolAgeDays: 20, // 7
    poolCount: 20, baseTokenPoolCount: 5,
    volumeCv: 0.7, // 6
    largestImpactPct: 0.7 // 3
  }));
  // 14 + 10 + 2 + 8 + 7 + 6 + 3 + 0 = 50.
  assert.equal(at50.score, 50);
  assert.equal(at50.classification, "ELEVATED");

  const at75 = buildRiskProfile(input({
    primaryReserveUsd: null, // 15
    volume24hUsd: 5_000, // 10
    volumeToLiquidity: 6, // 12 (thin: poolCount 2)
    volatilityPct: 20, // 12
    poolAgeDays: 3, // 10
    poolCount: 2, baseTokenPoolCount: 1,
    volumeCv: 1.5, // 10
    largestImpactPct: 1.5 // 6
  }));
  // 15 + 12 + 10 + 12 + 10 + 10 + 6 + 0 = 75.
  assert.equal(at75.score, 75);
  assert.equal(at75.classification, "SEVERE");
});

test("RISK: execution-cost bands follow the largest available impact", () => {
  assert.equal(buildRiskProfile(input({ largestImpactPct: 6 })).factors.find(f => f.id === "execution-cost")!.points, 16);
  assert.equal(buildRiskProfile(input({ largestImpactPct: 3 })).factors.find(f => f.id === "execution-cost")!.points, 11);
  assert.equal(buildRiskProfile(input({ largestImpactPct: 1.5 })).factors.find(f => f.id === "execution-cost")!.points, 6);
  assert.equal(buildRiskProfile(input({ largestImpactPct: 0.7 })).factors.find(f => f.id === "execution-cost")!.points, 3);
  assert.equal(buildRiskProfile(input({ largestImpactPct: 0.1 })).factors.find(f => f.id === "execution-cost")!.points, 0);
});

test("RISK: stale observations add freshness points; fresh ones add none", () => {
  assert.equal(buildRiskProfile(input({ asOfMs: AT_MS + 3 * 60_000 })).factors.find(f => f.id === "freshness")!.points, 0);
  assert.equal(buildRiskProfile(input({ asOfMs: AT_MS + 7 * 60_000 })).factors.find(f => f.id === "freshness")!.points, 5);
  assert.equal(buildRiskProfile(input({ asOfMs: AT_MS + 20 * 60_000 })).factors.find(f => f.id === "freshness")!.points, 10);
  assert.equal(buildRiskProfile(input({ inspectedAt: "not-a-date" })).factors.find(f => f.id === "freshness")!.points, 5);
});

test("RISK: same inputs always yield the same profile (deterministic)", () => {
  const first = buildRiskProfile(input({ volatilityPct: 12.5 }));
  const second = buildRiskProfile(input({ volatilityPct: 12.5 }));
  assert.deepEqual(first, second);
});

test("RISK: volume consistency uses OHLCV CV when present, pool-count fallback otherwise", () => {
  assert.equal(buildRiskProfile(input({ volumeCv: 1.5 })).factors.find(f => f.id === "consistency")!.points, 10);
  assert.equal(buildRiskProfile(input({ volumeCv: 0.8 })).factors.find(f => f.id === "consistency")!.points, 6);
  assert.equal(buildRiskProfile(input({ volumeCv: null, poolCount: 2 })).factors.find(f => f.id === "consistency")!.points, 6);
  assert.equal(buildRiskProfile(input({ volumeCv: null, poolCount: 4 })).factors.find(f => f.id === "consistency")!.points, 3);
  assert.equal(buildRiskProfile(input({ volumeCv: null, poolCount: 20 })).factors.find(f => f.id === "consistency")!.points, 0);
});

test("RISK: a negative volume/liquidity ratio scores the unknown penalty, never safety", () => {
  assert.equal(buildRiskProfile(input({ volumeToLiquidity: -3 })).factors.find(f => f.id === "turnover")!.points, 6);
});
