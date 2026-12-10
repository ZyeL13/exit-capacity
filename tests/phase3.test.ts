import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { POST as inspectPost } from "../app/api/inspect/route";
import { buildAssessment } from "../lib/analyzer";
import { withBudget } from "../lib/budget";
import { ConfigurationError, InspectionTimeoutError, NotFoundError, publicError, ServiceError } from "../lib/errors";
import { inspect } from "../lib/inspection";
import { acquireColdSlot, chargeRequest } from "../lib/limits";
import { spotDifference } from "../lib/presentation";
import { parseTokenInfo } from "../lib/token-info";
import { evidence } from "./fixtures";

const originalFetch = globalThis.fetch;
const originalKey = process.env.COINGECKO_API_KEY;
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = originalKey;
});

test("H1: ten request units per IP, independent IP windows, check costs two, window resets", () => {
  const clock = Date.now();
  for (let i = 0; i < 10; i++) chargeRequest("unit-limit-a", 1, clock);
  assert.throws(() => chargeRequest("unit-limit-a", 1, clock), error => error instanceof ServiceError && error.status === 429);
  chargeRequest("unit-limit-b", 2, clock);
  chargeRequest("unit-limit-b", 8, clock);
  assert.throws(() => chargeRequest("unit-limit-b", 2, clock), /limit/);
  chargeRequest("unit-limit-a", 1, clock + 60_001);
});

test("H1: one cold request guard rejects concurrency and releases cleanly", () => {
  const release = acquireColdSlot();
  assert.throws(acquireColdSlot, /busy/); release();
  acquireColdSlot()();
});

test("L3: malformed/non-JSON and invalid mint bodies return 400 without upstream requests", async () => {
  globalThis.fetch = async () => { throw new Error("must not fetch"); };
  for (const body of ["this is not JSON", "null", '{"address":"../bad"}']) {
    const response = await inspectPost(new Request("http://test/api/inspect", { method: "POST", headers: { "x-forwarded-for": "body-tests" }, body }));
    assert.equal(response.status, 400);
    assert.doesNotMatch(JSON.stringify(await response.json()), /SUPABASE|COINGECKO|SyntaxError/);
  }
});

test("H1: a 60s mint cache hit skips all provider requests and returns the same observation", async () => {
  process.env.COINGECKO_API_KEY = "dummy";
  const mint = "C".repeat(32);
  let marketReads = 0;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    marketReads++;
    if (url.pathname.endsWith("/info")) return Response.json({ data: { attributes: { mint_authority: "no" } } });
    if (url.pathname.endsWith("/pools")) return Response.json({ data: [] });
    return Response.json({ data: { attributes: { name: "N".repeat(150), symbol: "S".repeat(150) } } });
  };
  const first = await withBudget(signal => inspect(mint, signal));
  const second = await withBudget(signal => inspect(mint, signal));
  assert.equal(first.cache.hit, false); assert.equal(second.cache.hit, true);
  assert.equal(first.inspectedAt, second.inspectedAt);
  assert.equal(marketReads, 3);
  assert.equal(first.token.name.length, 100); assert.equal(first.token.symbol.length, 100);
});

test("H2: the shared deadline aborts hanging work and returns a typed timed-out retry error", async () => {
  let aborted = false;
  const started = Date.now();
  await assert.rejects(withBudget(signal => new Promise<void>(() => { signal.addEventListener("abort", () => { aborted = true; }); }), 30), InspectionTimeoutError);
  assert.ok(Date.now() - started < 500);
  assert.equal(aborted, true);
  assert.match(publicError(new InspectionTimeoutError()).error, /timed out, retry/);
});

test("H2: inspect route handles a stalled upstream as JSON within the nine-second budget", async () => {
  process.env.COINGECKO_API_KEY = "dummy";
  globalThis.fetch = async (_input, init) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
  });
  const started = performance.now();
  const response = await inspectPost(new Request("http://test/api/inspect", { method: "POST", headers: { "x-forwarded-for": "timeout-test" }, body: JSON.stringify({ address: "D".repeat(32) }) }));
  const elapsed = performance.now() - started;
  assert.equal(response.status, 408);
  assert.match((await response.json()).error, /timed out, retry/);
  assert.ok(elapsed >= 7_900 && elapsed < 9_700, `elapsed ${elapsed}ms`);
  console.log(`Mock stalled-upstream wall time: ${elapsed.toFixed(1)}ms; JSON 408 before 10s.`);
});

test("M4: missing reserve with non-null volume is always INSUFFICIENT DATA", () => {
  const raw = evidence(); raw.metrics.primaryLiquidityUsd = null;
  assert.notEqual(raw.metrics.primaryVolume24hUsd, null);
  assert.equal(buildAssessment(raw).status, "INSUFFICIENT DATA");
});

test("L1: System Program and incinerator authority never read live; unknown stays unknown", () => {
  for (const address of ["11111111111111111111111111111111", "1nc1nerator11111111111111111111111111111111"]) {
    const info = parseTokenInfo({ data: { attributes: { mint_authority: address, freeze_authority: address } } }, "fixture", "/info");
    assert.equal(info.mintAuthority.state, "revoked"); assert.equal(info.freezeAuthority.state, "revoked");
  }
  assert.equal(parseTokenInfo({}, "fixture", "/info").mintAuthority.state, "unknown");
});

test("M5/L2: typed errors control status; arbitrary text and configuration names are never reflected", () => {
  assert.equal(publicError(new NotFoundError()).status, 404);
  assert.equal(publicError(new Error("internal file not found")).status, 502);
  assert.deepEqual(publicError(new ConfigurationError("COINGECKO_API_KEY missing")), { error: "Service configuration error", status: 503 });
});

test("L4/M3: spot differences are absolute above/below labels", () => {
  assert.equal(spotDifference(-0.8), "0.8000% above spot");
  assert.equal(spotDifference(0.8), "0.8000% below spot");
  assert.equal(spotDifference(null), "N/A");
});
