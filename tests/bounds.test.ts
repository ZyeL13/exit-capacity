import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { GET as searchGet } from "../app/api/search/route";
import { GET as quotesGet } from "../app/api/quotes/route";
import { POST as inspectPost } from "../app/api/inspect/route";
import { fetchPoolOhlcv } from "../lib/coingecko";
import { cacheInspection } from "../lib/inspection";
import { acquireColdSlot } from "../lib/limits";
import { FIXTURE_MINT, inspection } from "./fixtures";
import config from "../next.config";

// Route tests share one file-level process; VERCEL=1 makes clientIp trust
// x-vercel-forwarded-for, so each test gets its own bucket by header.
process.env.VERCEL = "1";

const originalFetch = globalThis.fetch;
const originalKey = process.env.COINGECKO_API_KEY;
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = originalKey;
  delete process.env.COINGECKO_BASE_URL;
});

function postInspect(body: string, ip: string, origin?: string) {
  const headers: Record<string, string> = { "x-vercel-forwarded-for": ip };
  if (origin !== undefined) headers.origin = origin;
  return inspectPost(new Request("http://test/api/inspect", { method: "POST", headers, body }));
}

test("BOUNDS: an oversized inspect body is rejected 413 without being buffered", async () => {
  const big = JSON.stringify({ address: "x".repeat(5000) });
  assert.ok(big.length > 4096);
  const response = await postInspect(big, "bounds-body-413");
  assert.equal(response.status, 413);
  assert.match((await response.json()).error, /too large/);
});

test("BOUNDS: a normal-size invalid mint still returns 400", async () => {
  const response = await postInspect(JSON.stringify({ address: "nope" }), "bounds-body-400");
  assert.equal(response.status, 400);
});

test("BOUNDS: a foreign Origin is rejected 403 before any charging", async () => {
  const response = await postInspect(JSON.stringify({ address: "A".repeat(32) }), "bounds-origin-403", "https://evil.example");
  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /Cross-origin/);
});

test("BOUNDS: a matching Origin passes the check and reaches body validation", async () => {
  const response = await postInspect("not-json", "bounds-origin-ok", "http://test");
  assert.equal(response.status, 400);
});

test("BOUNDS: next.config emits the security header set", async () => {
  const headerSets = await config.headers?.();
  assert.ok(headerSets && headerSets.length > 0);
  const set = new Map(headerSets[0].headers.map(h => [h.key, h.value]));
  assert.equal(set.get("X-Content-Type-Options"), "nosniff");
  assert.equal(set.get("X-Frame-Options"), "DENY");
  assert.equal(set.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  const csp = set.get("Content-Security-Policy") ?? "";
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /default-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-eval/);
});

test("BOUNDS: the CoinGecko base URL is hardcoded — a COINGECKO_BASE_URL env value is ignored", async () => {
  process.env.COINGECKO_API_KEY = "placeholder";
  process.env.COINGECKO_BASE_URL = "https://evil.example/api";
  let seen: string | null = null;
  globalThis.fetch = async (input: any) => {
    seen = String(input);
    return Response.json({ data: [] });
  };
  const response = await searchGet(new Request("http://localhost/api/search?q=FART", { headers: { "x-vercel-forwarded-for": "bounds-base-url" } }));
  assert.equal(response.status, 200);
  // `seen` is assigned inside the fetch closure, so narrowing cannot see
  // it; match against the null-coalesced value instead.
  assert.match(seen ?? "", /^https:\/\/pro-api\.coingecko\.com\/api\/v3\/onchain\/search\/pools/);
});

test("BOUNDS: an upstream body over 1 MiB is rejected instead of parsed", async () => {
  process.env.COINGECKO_API_KEY = "placeholder";
  globalThis.fetch = async () => new Response("x".repeat(1_200_000), { headers: { "content-type": "application/json" } });
  const response = await searchGet(new Request("http://localhost/api/search?q=FART", { headers: { "x-vercel-forwarded-for": "bounds-big-body" } }));
  assert.equal(response.status, 502);
  assert.match((await response.json()).error, /too large/);
});

test("BOUNDS: fetchPoolOhlcv processes at most 100 rows and rejects a non-address pool id", async () => {
  process.env.COINGECKO_API_KEY = "placeholder";
  let fetched = 0;
  globalThis.fetch = async () => {
    fetched++;
    const rows = Array.from({ length: 250 }, (_, i) => [1_700_000_000 + i * 86_400, 100, 101, 99, 100 + (i % 3), 1000 + i]);
    return Response.json({ data: { attributes: { ohlcv_list: rows } } });
  };
  const result = await fetchPoolOhlcv("A".repeat(32));
  assert.equal(fetched, 1);
  assert.equal(result.bars.length, 100);

  // An invalid pool address never reaches the network (S3).
  fetched = 0;
  await assert.rejects(fetchPoolOhlcv("not-a-solana-address"), /Pool address is invalid/);
  assert.equal(fetched, 0);
});

test("BOUNDS: search caps long provider names and treats negative values as missing", async () => {
  process.env.COINGECKO_API_KEY = "placeholder";
  const longName = "N".repeat(200);
  globalThis.fetch = async () => Response.json({ data: [{
    id: "solana_pool-x",
    type: "pool",
    attributes: { address: "pool-x", name: `${longName} / SOL`, base_token_price_usd: "-0.05", reserve_in_usd: "-500" },
    relationships: { base_token: { data: { id: `solana_${"B".repeat(32)}` } }, dex: { data: { id: "raydium" } } }
  }] });
  const response = await searchGet(new Request("http://localhost/api/search?q=FART", { headers: { "x-vercel-forwarded-for": "bounds-search-caps" } }));
  assert.equal(response.status, 200);
  const body = await response.json() as { candidates: any[] };
  assert.equal(body.candidates.length, 1);
  assert.ok(body.candidates[0].name.length <= 100, `name ${body.candidates[0].name.length}`);
  assert.ok(body.candidates[0].topPoolName.length <= 100, `topPool ${body.candidates[0].topPoolName.length}`);
  assert.equal(body.candidates[0].reserveUsd, null);
  assert.equal(body.candidates[0].priceUsd, null);
});

test("BOUNDS: /api/quotes takes the cold slot — a busy slot fails fast with 429", async () => {
  cacheInspection(inspection());
  globalThis.fetch = async (input: any) => {
    const url = new URL(String(input));
    return Response.json({
      inputMint: FIXTURE_MINT,
      outputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      inAmount: url.searchParams.get("amount"),
      outAmount: "499000000",
      router: "fixture",
      routePlan: [{ swapInfo: { label: "Fixture" } }],
      feeBps: 10,
      feeMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      transaction: null
    });
  };
  const headers = { "x-vercel-forwarded-for": "bounds-quotes-slot" };
  const release = acquireColdSlot();
  try {
    const busy = await quotesGet(new Request(`http://localhost/api/quotes?mint=${FIXTURE_MINT}&size=500`, { headers }));
    assert.equal(busy.status, 429);
    assert.match((await busy.json()).error, /busy/);
  } finally { release(); }
  const free = await quotesGet(new Request(`http://localhost/api/quotes?mint=${FIXTURE_MINT}&size=500`, { headers }));
  assert.equal(free.status, 200);
  const quote = await free.json() as any;
  assert.equal(quote.status, "available");
});
