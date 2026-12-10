import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, test } from "node:test";
import { withBudget } from "../lib/budget";
import { InspectionTimeoutError, ServiceError } from "../lib/errors";
import { inspect } from "../lib/inspection";
import { getExitQuotes, USDC_MINT } from "../lib/jupiter";
import { acquireColdSlot } from "../lib/limits";
import { evidence } from "./fixtures";

const originalFetch = globalThis.fetch;
const originalKey = process.env.COINGECKO_API_KEY;
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = originalKey;
});

function configureFixtures() {
  process.env.COINGECKO_API_KEY = "dummy";
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function tokenResponse(decimals?: number) {
  return Response.json({ data: { attributes: { name: "Offline timing fixture", symbol: "FIX", price_usd: "100", decimals } } });
}

function poolResponse(mint: string) {
  return Response.json({ data: [{ attributes: { address: "fixture-base-pool", name: "FIX / USDC", reserve_in_usd: "120000", volume_usd: { h24: "120000" } },
    relationships: { base_token: { data: { id: `solana_${mint}` } } } }] });
}

function quoteResponse(url: URL) {
  const amount = url.searchParams.get("amount")!;
  return Response.json({ inputMint: url.searchParams.get("inputMint"), outputMint: USDC_MINT, inAmount: amount,
    outAmount: (BigInt(amount) / BigInt(10)).toString(), transaction: null, router: "fixture" });
}

test("B1: cold inspect overlaps slow pools/info with three 2s quotes inside the response budget", async () => {
  configureFixtures();
  const mint = "G".repeat(32);
  const started = performance.now();
  const legs: { name: string; startMs: number; endMs: number }[] = [];
  const quoteStarts: number[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const name = url.hostname === "api.jup.ag" ? `quote-${quoteStarts.length + 1}`
      : url.pathname.endsWith("/pools") ? "pools" : url.pathname.endsWith("/info") ? "info" : "token";
    const leg = { name, startMs: performance.now() - started, endMs: 0 };
    legs.push(leg);
    if (name.startsWith("quote-")) quoteStarts.push(leg.startMs);
    const milliseconds = name === "token" ? 2_100 : name === "pools" ? 4_000 : name === "info" ? 3_500 : 2_000;
    await delay(milliseconds, undefined, { signal: init?.signal ?? undefined });
    leg.endMs = performance.now() - started;
    if (name.startsWith("quote-")) return quoteResponse(url);
    if (name === "pools") return poolResponse(mint);
    if (name === "info") return Response.json({ data: { attributes: { mint_authority: "no" } } });
    return tokenResponse(9);
  };
  const report = await withBudget(signal => inspect(mint, signal));
  const wallMs = performance.now() - started;
  const leg = (name: string) => legs.find(value => value.name === name)!;
  assert.ok(["token", "pools", "info"].every(name => leg(name).startMs < Math.min(leg("token").endMs, leg("pools").endMs, leg("info").endMs)), "all three market reads start before any completes");
  assert.ok(quoteStarts[0] >= leg("token").endMs, "quotes start after token sizing is ready");
  assert.ok(quoteStarts[0] < leg("pools").endMs && quoteStarts[0] < leg("info").endMs, "pools/info must still be pending when quotes start");
  assert.ok(quoteStarts[1] - quoteStarts[0] >= 2_000 && quoteStarts[2] - quoteStarts[1] >= 2_000, "keyless starts remain at least two seconds apart");
  assert.deepEqual(report.exitQuotes.map(quote => [quote.sellUsd, quote.status]), [[100, "available"], [1_000, "available"], [10_000, "available"]]);
  assert.ok(report.exitQuotes.every(quote => quote.primaryReserveUsd === 120_000 && quote.sellToReservePct === quote.sellUsd / 120_000 * 100));
  assert.ok(report.exitQuotes.every(quote => /\$120,000.*both-sides figure/.test(quote.comparison)));
  assert.ok(wallMs < 8_900, `offline overlap wall ${wallMs.toFixed(1)}ms must leave budget slack`);
});

test("B1: missing token decimals waits only for /info fallback, while pools remain pending", async () => {
  configureFixtures();
  const mint = "H".repeat(32);
  const token = deferred<Response>(); const pools = deferred<Response>(); const info = deferred<Response>();
  const quoteStarted = deferred<void>();
  const marketStarts: string[] = [];
  let quoteCalls = 0;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.hostname === "api.jup.ag") { quoteCalls++; quoteStarted.resolve(); return quoteResponse(url); }
    if (url.pathname.endsWith("/pools")) { marketStarts.push("pools"); return pools.promise; }
    if (url.pathname.endsWith("/info")) { marketStarts.push("info"); return info.promise; }
    marketStarts.push("token"); return token.promise;
  };
  const pending = withBudget(signal => inspect(mint, signal));
  try {
    assert.deepEqual(marketStarts.sort(), ["info", "pools", "token"]);
    token.resolve(tokenResponse());
    await delay(10);
    assert.equal(quoteCalls, 0, "missing decimals must not be guessed");
    info.resolve(Response.json({ data: { attributes: { decimals: 9 } } }));
    await quoteStarted.promise;
    assert.ok(quoteCalls >= 1, "quotes start only once /info supplies decimals");
  } finally {
    token.resolve(tokenResponse()); pools.resolve(poolResponse(mint)); info.resolve(Response.json({ data: { attributes: { decimals: 9 } } }));
  }
  const report = await pending;
  assert.equal(report.token.decimals, 9); assert.equal(report.token.decimalsSource, "info");
  assert.deepEqual(report.exitQuotes.map(quote => quote.sellUsd), [100, 1_000, 10_000]);
  assert.ok(report.exitQuotes.every(quote => quote.status === "available"));
  assert.equal(report.exitQuotes[0].primaryReserveUsd, 120_000);
});

test("B1: a stalled Jupiter request gets the retuned 3s timeout and explicit unavailable evidence", async t => {
  let requestMs = 0;
  globalThis.fetch = async (_input, init) => {
    const started = performance.now(); const signal = init!.signal!;
    return new Promise<Response>((_resolve, reject) => {
      const abort = () => { requestMs = performance.now() - started; reject(signal.reason); };
      if (signal.aborted) abort(); else signal.addEventListener("abort", abort, { once: true });
    });
  };
  const quotes = await withBudget(signal => getExitQuotes(evidence(), signal, [1_000]));
  assert.equal(quotes[0].status, "unavailable");
  assert.equal(quotes[0].failureKind, "timeout-or-unreachable");
  assert.match(quotes[0].reason!, /timed out/);
  assert.ok(requestMs >= 2_900 && requestMs < 4_000, `Jupiter abort ${requestMs.toFixed(1)}ms`);
  t.diagnostic(`OFFLINE stalled Jupiter fetch aborted after ${requestMs.toFixed(1)}ms.`);
});

test("B2: slot abort releases immediately and stale finally/repeated releases cannot unlock a new owner", () => {
  const controller = new AbortController();
  const oldRelease = acquireColdSlot(controller.signal);
  controller.abort();
  const newRelease = acquireColdSlot();
  try {
    oldRelease(); oldRelease();
    assert.throws(() => acquireColdSlot(), /busy/);
    assert.throws(() => acquireColdSlot(controller.signal), { name: "AbortError" });
  } finally { newRelease(); }
  acquireColdSlot()();
});

test("B2: inspect deadline releases its slot while ignored-abort fetch work is still pending", async () => {
  configureFixtures(); const mint = "J".repeat(32);
  const replies = deferred<Response>();
  globalThis.fetch = async () => (await replies.promise).clone();
  let background!: ReturnType<typeof inspect>;
  await assert.rejects(withBudget(signal => { background = inspect(mint, signal); return background; }, 30), InspectionTimeoutError);
  const newRelease = acquireColdSlot();
  try {
    replies.resolve(tokenResponse(9));
    await assert.rejects(background, { name: "AbortError" });
    assert.throws(() => acquireColdSlot(), /busy/, "old inspect finally cannot release the new owner's slot");
  } finally { newRelease(); }
});
