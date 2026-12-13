import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { POST as inspectPost } from "../app/api/inspect/route";
import { buildAssessment } from "../lib/analyzer";
import { withBudget } from "../lib/budget";
import { inspect } from "../lib/inspection";
import { marketCapTier, MARKET_CAP_GROUPING_NOTE, MARKET_CAP_TIERS } from "../lib/market-cap";
import type { InspectionReport } from "../lib/types";
import { evidence, inspection } from "./fixtures";

const originalFetch = globalThis.fetch;
const originalKey = process.env.COINGECKO_API_KEY;
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = originalKey;
});

const boundaries = [
  { cut: 100_000, below: "<$100K", at: "$100K–$500K", above: "$100K–$500K" },
  { cut: 500_000, below: "$100K–$500K", at: "$500K–$1M", above: "$500K–$1M" },
  { cut: 1_000_000, below: "$500K–$1M", at: "$1M–$5M", above: "$1M–$5M" },
  { cut: 5_000_000, below: "$1M–$5M", at: "$5M–$10M", above: "$5M–$10M" },
  { cut: 10_000_000, below: "$5M–$10M", at: "$10M–$50M", above: "$10M–$50M" },
  { cut: 50_000_000, below: "$10M–$50M", at: "$10M–$50M", above: ">$50M" }
];
for (const { cut, below, at, above } of boundaries) {
  test(`FOLLOWUP: market-cap tier just below, at, and just above $${cut}`, () => {
    assert.equal(marketCapTier(cut - 0.01), below);
    assert.equal(marketCapTier(cut), at);
    assert.equal(marketCapTier(cut + 0.01), above);
  });
}

test("FOLLOWUP: missing/invalid market cap stays unknown; zero is a reported small-cap value", () => {
  for (const cap of [null, NaN, Infinity, -Infinity, -0.01]) assert.equal(marketCapTier(cap), "unknown");
  assert.equal(marketCapTier(0), "<$100K");
});

test("FOLLOWUP: API and cache retain known and unknown tiers without extra reads", async () => {
  process.env.COINGECKO_API_KEY = "dummy";
  for (const [index, cap] of [500_000, null].entries()) {
    const mint = (index ? "V" : "U").repeat(32);
    const expectedTier = index ? "unknown" : "$500K–$1M";
    let marketReads = 0;
    globalThis.fetch = async (input) => {
      const url = new URL(String(input));
      if (url.pathname.includes("/ohlcv/")) return Response.json({ data: [] });
      assert.match(url.pathname, new RegExp(`/tokens/${mint}(/info|/pools)?$`));
      marketReads++;
      if (url.pathname.endsWith("/info")) return Response.json({ data: { attributes: { mint_authority: "no", freeze_authority: "no" } } });
      if (url.pathname.endsWith("/pools")) return Response.json({ data: [{ attributes: { address: "known-reserve-pool", reserve_in_usd: "120000", volume_usd: { h24: "120000" } }, relationships: { base_token: { data: { id: `solana_${mint}` } } } }] });
      // Known spot, FDV and reserve must never stand in for a missing market cap.
      return Response.json({ data: { attributes: { name: "Offline tier fixture", symbol: "TIER", price_usd: "1", market_cap_usd: cap === null ? null : String(cap), fdv_usd: "900000000" } } });
    };
    const response = await inspectPost(new Request("http://test/api/inspect", {
      method: "POST", headers: { "x-forwarded-for": `followup-tier-${index}` }, body: JSON.stringify({ address: mint })
    }));
    assert.equal(response.status, 200);
    const report = await response.json() as InspectionReport;
    assert.equal(report.token.marketCapUsd, cap);
    assert.equal(report.marketCapTier, expectedTier);
    assert.equal(report.exitQuotes.length, 3);
    assert.equal(marketReads, 3);
    const cached = await withBudget(signal => inspect(mint, signal));
    assert.equal(cached.marketCapTier, expectedTier); assert.equal(cached.cache.hit, true);
    assert.equal(cached.inspectedAt, report.inspectedAt);
    assert.equal(marketReads, 3);
  }
});

test("FOLLOWUP: inspections carry the tier for a large market cap", async () => {
  process.env.COINGECKO_API_KEY = "dummy";
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    assert.match(url.pathname, /\/tokens\/W{32}(\/pools|\/info)?$/);
    return Response.json(url.pathname.endsWith("/pools") ? { data: [] }
      : { data: { attributes: { market_cap_usd: "50000001" } } });
  };
  const report = await withBudget(signal => inspect("W".repeat(32), signal));
  assert.equal(report.marketCapTier, ">$50M");
});

test("FOLLOWUP: category changes alone cannot change assessment", () => {
  const previous = evidence(); const current = evidence(120_000, "2026-12-08T12:02:00.000Z");
  previous.token.marketCapUsd = 99_999; previous.marketCapTier = marketCapTier(previous.token.marketCapUsd);
  current.token.marketCapUsd = 100_000_000; current.marketCapTier = marketCapTier(current.token.marketCapUsd);
  assert.deepEqual(buildAssessment(previous, previous.exitQuotes), buildAssessment(current, current.exitQuotes));
});

type Rendered = { home: string; dossier: string; quotes: string; assessment: string };
function render(report: InspectionReport): Rendered {
  const result = spawnSync(process.execPath, ["--import", "tsx", "tests/render-followup.tsx"], {
    cwd: fileURLToPath(new URL("../", import.meta.url)), input: JSON.stringify(report), encoding: "utf8", timeout: 20_000
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return JSON.parse(result.stdout) as Rendered;
}

const uiReport = inspection();
uiReport.token.marketCapUsd = 750_000; uiReport.marketCapTier = "$500K–$1M";
uiReport.tokenInfo.holderCount = 1234; uiReport.tokenInfo.top10HolderSharePct = 12.34;
uiReport.tokenInfo.gtScore = 73.25;
uiReport.tokenInfo.limitations = ["Fixture holder limitation", "Fixture provider limitation"];
uiReport.pools = Array.from({ length: 8 }, (_, index) => ({ ...uiReport.pools[0], address: `pool-${index}`, name: `Fixture pool ${index}`, dex: `DEX ${index}`, liquidityUsd: 120_000 - index, volume24hUsd: 5_000 + index }));
uiReport.metrics.poolCount = 8; uiReport.metrics.baseTokenPoolCount = 8;
uiReport.exitQuotes = [100, 1_000, 10_000].map((sellUsd, index) => ({ ...uiReport.exitQuotes[0], sellUsd,
  status: index === 2 ? "unavailable" : "available", reason: index === 2 ? "Fixture larger route unavailable" : null,
  failureKind: index === 2 ? "no-route" : null,
  priceImpactVsSpotPct: index ? 0.8 : -0.8, router: `fixture-router-${index}` }));
uiReport.assessment = buildAssessment(uiReport, uiReport.exitQuotes);
const rendered = () => renderedCache ??= render(uiReport);
let renderedCache: Rendered | undefined;

test("FOLLOWUP: rendered page preserves five ordered trader steps and the exit-sizing identity", () => {
  const { home } = rendered();
  // 13 Dec 2026 redesign: evidence demoted to its own fifth section, and the
  // EXIT PROTOCOL identity (field-console eyebrow, shared tagline) removed.
  assert.deepEqual([...home.matchAll(/<section id="([^"]+)"/g)].map(match => match[1]), ["find", "size-exit", "stress", "risk", "evidence"]);
  for (const label of ["SEVEN EXIT SIZES", "actually sell", "FIND", "SIZE THE EXIT", "STRESS", "RISK", "EVIDENCE", "Jupiter"]) assert.ok(home.includes(label), label);
  for (const gone of ["FIELD CONSOLE", "KNOW YOUR EXIT", "INSPECT TOKEN"]) assert.ok(!home.includes(gone), `${gone} must not return`);
  // Guard the integration points: replacing Home with a Phase-1 skin must fail this check.
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  for (const component of ["InspectionDossier", "ExitQuotes", "AssessmentPanel"]) assert.match(page, new RegExp(`<${component}[^>]*report=\\{report\\}`));
  for (const component of ["EstimateVsQuoteTable", "CapacityPanel", "StressPanel", "RiskProfilePanel"]) assert.ok(page.includes(`<${component}`), component);
});

test("FOLLOWUP: rendered dossier retains provider evidence, all mobile pool cards, accessible tabs and point-in-time note", () => {
  const { dossier, quotes, assessment } = rendered();
  assert.equal((dossier.match(/role="tab"/g) ?? []).length, 3);
  assert.equal((dossier.match(/role="tabpanel"/g) ?? []).length, 3);
  assert.equal((dossier.match(/aria-selected="true"/g) ?? []).length, 1);
  assert.equal((dossier.match(/ hidden=""/g) ?? []).length, 2);
  const tabs = [...dossier.matchAll(/role="tab"[^>]*aria-controls="([^"]+)"/g)].map(match => match[1]);
  for (const panelId of tabs) assert.ok(dossier.includes(`id="${panelId}" role="tabpanel"`));
  for (const text of ["OVERVIEW", "POOL EVIDENCE", "DATA NOTES", "Holder count", "Top-10 holder share", "12.34%", "Mint authority", "Freeze authority", "Honeypot flag", "73.25 / 100", "Fixture holder limitation", "Fixture provider limitation", "Nothing is stored between inspections"]) assert.ok(dossier.includes(text), text);
  assert.equal((dossier.match(/class="pool-card"/g) ?? []).length, 8);
  assert.equal((dossier.match(/<tbody>[\s\S]*?<\/tbody>/)?.[0].match(/<tr>/g) ?? []).length, 8);
  assert.ok(dossier.includes("Fixture pool 7")); assert.ok(dossier.includes("DEX 7")); assert.ok(dossier.includes("$119,993")); assert.ok(dossier.includes("$5,007"));
  assert.equal((quotes.match(/class="quote-panel"/g) ?? []).length, 3);
  for (const text of ["$100", "$1,000", "$10,000", "Fixture larger route unavailable", "0.8000% above spot", "0.8000% below spot", "Difference vs CoinGecko spot", "fixture-router-0"]) assert.ok(quotes.includes(text), text);
  for (const text of ["Evidence detected", "Interpretation", "numbered-observations", "Assessment rules, observations &amp; limitations"]) assert.ok(assessment.includes(text), text);
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.report-tabs\{position:sticky/);
  assert.match(css, /@media\(max-width:699px\)\{\s*\.pool-table\{display:none\}\s*\.pool-cards\{display:grid/);
  assert.match(css, /\.compact-facts\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});

test("FOLLOWUP: seven-tier strip highlights only the current category and never guesses an unknown category", () => {
  const { dossier } = rendered();
  assert.ok(dossier.includes("Test-category distribution")); assert.ok(dossier.includes("Other categories have no test history shown"));
  assert.ok(dossier.includes(MARKET_CAP_GROUPING_NOTE));
  const strip = dossier.match(/<ol class="tier-strip"[^>]*>[\s\S]*?<\/ol>/)![0];
  assert.equal((strip.match(/<li/g) ?? []).length, 7);
  assert.equal((strip.match(/aria-current="true"/g) ?? []).length, 1);
  assert.match(strip, /aria-current="true"><span>\$500K–\$1M<\/span>/);
  for (const tier of MARKET_CAP_TIERS) assert.ok(strip.includes(tier.replaceAll("<", "&lt;").replaceAll(">", "&gt;")), tier);
  const unknown = render(inspection()).dossier;
  assert.match(unknown, /TIER: unknown/); assert.match(unknown, /no category is highlighted/);
  assert.equal((unknown.match(/aria-current="true"/g) ?? []).length, 0);
});
