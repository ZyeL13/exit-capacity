import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { POST as inspectPost } from "../app/api/inspect/route";

// The eleven-request test below pins the Vercel-trusted-header path:
// VERCEL=1 makes clientIp trust x-vercel-forwarded-for, so that test's
// requests share one bucket. Other files run in separate processes.
process.env.VERCEL = "1";
import { buildAssessment } from "../lib/analyzer";
import { withBudget } from "../lib/budget";
import { InspectionTimeoutError, ServiceError } from "../lib/errors";
import { inspect } from "../lib/inspection";
import { getExitQuotes, USDC_MINT } from "../lib/jupiter";
import { chargeRequest, RateLimitError } from "../lib/limits";
import type { InspectionReport } from "../lib/types";
import { evidence, inspection } from "./fixtures";

const originalFetch = globalThis.fetch;
const keys = ["COINGECKO_API_KEY"] as const;
const originalEnv = keys.map(key => process.env[key]);
afterEach(() => {
  globalThis.fetch = originalFetch;
  keys.forEach((key, index) => {
    if (originalEnv[index] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[index];
  });
});

test("PHASE5: fixed-window reset, 2,000-IP capacity, existing-IP access, and expiry are bounded", () => {
  const now = Date.now();
  for (let i = 0; i < 10; i++) chargeRequest("phase5-window", 1, now);
  assert.throws(() => chargeRequest("phase5-window", 1, now + 59_999),
    error => error instanceof RateLimitError && error.retryAfter === 1);
  for (let i = 0; i < 10; i++) chargeRequest("phase5-window", 1, now + 60_000);
  assert.throws(() => chargeRequest("phase5-window", 1, now + 60_000), RateLimitError);
  const mapTime = now + 120_000;
  for (let i = 0; i < 2_000; i++) chargeRequest(`phase5-map-${i}`, 1, mapTime);
  assert.throws(() => chargeRequest("phase5-new-ip", 1, mapTime), RateLimitError);
  chargeRequest("phase5-map-0", 1, mapTime);
  chargeRequest("phase5-new-ip", 1, mapTime + 60_000);
});

test("PHASE5: eleven offline HTTP requests charge invalid bodies and return Retry-After on the eleventh", async t => {
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Offline limit test must not fetch."); });
  for (let i = 0; i < 11; i++) {
    const response = await inspectPost(new Request("http://test/api/inspect", {
      method: "POST", headers: { "x-vercel-forwarded-for": "phase5-http-limit" }, body: "not-json"
    }));
    assert.equal(response.status, i < 10 ? 400 : 429);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    if (i === 10) assert.equal(response.headers.get("Retry-After"), "60");
  }
});

test("PHASE5: cache replay preserves the whole report, skips reads, and expires at 60s", async t => {
  process.env.COINGECKO_API_KEY = "dummy";
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  let reads = 0;
  t.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input));
    reads++;
    return Response.json(url.pathname.endsWith("/pools") ? { data: [] }
      : { data: { attributes: { name: "Offline cache fixture", symbol: "CACHE", market_cap_usd: "32203538.88" } } });
  });
  const mint = "a".repeat(32);
  const fresh = await withBudget(signal => inspect(mint, signal));
  const cached = await withBudget(signal => inspect(mint, signal));
  assert.deepEqual(cached, { ...fresh, cache: { ...fresh.cache, hit: true } });
  assert.equal(reads, 3);
  now += 60_000;
  const expired = await withBudget(signal => inspect(mint, signal));
  assert.equal(expired.cache.hit, false); assert.equal(reads, 6);
});

test("PHASE5: parent deadline cancels a paced quote sequence and the queue accepts the next request", async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  let requests = 0;
  t.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0]) => {
    requests++;
    const url = new URL(String(input));
    return Response.json({ inputMint: url.searchParams.get("inputMint"), outputMint: USDC_MINT,
      inAmount: url.searchParams.get("amount"), outAmount: "999000000" });
  });
  await assert.rejects(withBudget(signal => getExitQuotes(evidence(), signal, [100, 1_000]), 30), InspectionTimeoutError);
  assert.equal(requests, 1, "the aborted pacing wait must not start a second fetch");
  now += 2_101;
  const [quote] = await getExitQuotes(evidence(), undefined, [1_000]);
  assert.equal(quote.status, "available"); assert.equal(requests, 2);
});

type Rendered = { home: string; dossier: string; quotes: string; assessment: string };
function render(report: InspectionReport): Rendered {
  const result = spawnSync(process.execPath, ["--import", "tsx", "tests/render-followup.tsx"], {
    cwd: fileURLToPath(new URL("../", import.meta.url)), input: JSON.stringify(report), encoding: "utf8", timeout: 20_000
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return JSON.parse(result.stdout) as Rendered;
}

test("PHASE5: token-total reserve is labelled as a provider field rather than a computed pool sum", () => {
  const report = inspection();
  report.token.totalReserveUsd = 1_250;
  report.assessment = buildAssessment(report, report.exitQuotes);
  const note = report.assessment.observations.find(item => item.includes("token-total reserve"));
  assert.ok(note, "identify the token-total field without inferring a pool sum");
  assert.match(note, /\$1,250/);
  assert.doesNotMatch(note, /both-sides sum/);
  const { dossier, assessment } = render(report);
  assert.match(dossier, /Token-total reserve \(provider\)/);
  assert.ok(assessment.includes(note));
});

test("PHASE5: status, quote health, evidence, limitations and next action remain distinct in all three verdicts", () => {
  for (const state of ["observe", "elevated", "insufficient"] as const) {
    const report = inspection(evidence(state === "elevated" ? 4_622.02 : 120_000));
    report.exitQuotes = [100, 1_000, 10_000].map(sellUsd => ({ ...report.exitQuotes[0], sellUsd }));
    if (state === "elevated") Object.assign(report.exitQuotes[1], { status: "unavailable", failureKind: "rate-limited",
      reason: "Controlled HTTP 429.", outputUsdc: null });
    if (state === "insufficient") { report.pools = []; report.metrics.poolCount = 0; report.metrics.primaryLiquidityUsd = null; }
    report.assessment = buildAssessment(report, report.exitQuotes);
    const { home, assessment } = render(report);
    assert.equal(report.assessment.status, state === "observe" ? "OBSERVE" : state === "elevated" ? "ELEVATED ATTENTION" : "INSUFFICIENT DATA");
    const summary = assessment.split("<details>")[0];
    assert.match(summary, /Status uses reserve, turnover and authority rules/);
    assert.match(summary, /Read QUOTE HEALTH for each exit size/);
    assert.ok(summary.indexOf(report.assessment.headline) < summary.indexOf("QUOTE HEALTH</h4>"));
    assert.ok(summary.indexOf("QUOTE HEALTH</h4>") < summary.indexOf("Evidence detected"));
    assert.match(summary, /Interpretation/);
    assert.ok(summary.includes(state === "elevated" ? "2 of 3 exit sizes quoted" : "All three exit sizes quoted"));
    if (state === "elevated") assert.match(summary, /Rate-limited: Controlled HTTP 429/);
    assert.match(assessment, /Assessment rules, observations &amp; limitations/);
    // 13 Dec 2026 redesign: evidence demoted to its own fifth section.
    assert.deepEqual([...home.matchAll(/<section id="([^"]+)"/g)].map(match => match[1]), ["find", "size-exit", "stress", "risk", "evidence"]);
  }
});
