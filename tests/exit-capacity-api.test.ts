import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { GET as searchGet } from "../app/api/search/route";
import { GET as quotesGet } from "../app/api/quotes/route";
import { cacheInspection } from "../lib/inspection";
import { FIXTURE_MINT, inspection } from "./fixtures";

const originalFetch = globalThis.fetch;
const originalKey = process.env.COINGECKO_API_KEY;
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = originalKey;
});

const MINT_A = "A".repeat(32);
const MINT_B = "B".repeat(32);

function searchRow(pool: string, mint: string, reserve: number, price: string, dex: string) {
  return {
    id: `solana_${pool}`,
    type: "pool",
    attributes: { address: pool, name: "FART / SOL", base_token_price_usd: price, reserve_in_usd: String(reserve) },
    relationships: {
      base_token: { data: { id: `solana_${mint}` } },
      dex: { data: { id: dex } }
    }
  };
}

function searchPayload(query: string) {
  if (query === "FART") {
    return { data: [
      searchRow("pool-a1", MINT_A, 100_000, "0.05", "raydium"),
      searchRow("pool-a2", MINT_A, 50_000, "0.05", "raydium"),
      searchRow("pool-b1", MINT_B, 200_000, "0.06", "orca")
    ] };
  }
  if (query === "ONLYONE") return { data: [searchRow("pool-a1", MINT_A, 100_000, "0.05", "raydium")] };
  return { data: [] };
}

function stubSearchFetch() {
  process.env.COINGECKO_API_KEY = "placeholder";
  globalThis.fetch = async (input: any) => {
    const url = new URL(String(input));
    if (!url.pathname.endsWith("/onchain/search/pools")) throw new Error(`unexpected CoinGecko path ${url.pathname}`);
    if (url.pathname.includes("/onchain/onchain")) throw new Error(`doubled /onchain prefix ${url.pathname}`);
    return { ok: true, json: async () => searchPayload(url.searchParams.get("query") ?? "") } as any;
  };
}

test("API: search groups pools by mint and ranks by reserve; one symbol can match many mints", async () => {
  stubSearchFetch();
  const response = await searchGet(new Request("http://localhost/api/search?q=FART"));
  assert.equal(response.status, 200);
  const body = await response.json() as { candidates: any[]; totalMatches: number };
  assert.equal(body.totalMatches, 2);
  assert.equal(body.candidates.length, 2);
  // Best reserve first.
  assert.equal(body.candidates[0].mint, MINT_B);
  assert.equal(body.candidates[0].topPoolAddress, "pool-b1");
  assert.equal(body.candidates[0].dex, "Orca");
  // Same mint in two pools: poolCount 2, top pool is the larger reserve.
  assert.equal(body.candidates[1].mint, MINT_A);
  assert.equal(body.candidates[1].poolCount, 2);
  assert.equal(body.candidates[1].topPoolAddress, "pool-a1");
  assert.equal(body.candidates[1].symbol, "FART");
});

test("API: search returns one candidate for an unambiguous symbol and none for no match", async () => {
  stubSearchFetch();
  const one = await searchGet(new Request("http://localhost/api/search?q=ONLYONE"));
  assert.equal(one.status, 200);
  const oneBody = await one.json() as { candidates: any[]; totalMatches: number };
  assert.equal(oneBody.totalMatches, 1);
  assert.equal(oneBody.candidates[0].mint, MINT_A);

  const none = await searchGet(new Request("http://localhost/api/search?q=NOMATCH"));
  assert.equal(none.status, 200);
  const noneBody = await none.json() as { candidates: any[] };
  assert.deepEqual(noneBody.candidates, []);
});

test("API: search rejects empty and one-character queries with 400", async () => {
  stubSearchFetch();
  const empty = await searchGet(new Request("http://localhost/api/search?q="));
  assert.equal(empty.status, 400);
  const oneChar = await searchGet(new Request("http://localhost/api/search?q=x"));
  assert.equal(oneChar.status, 400);
});

test("API: quotes returns one extra size from the cached inspection", async () => {
  cacheInspection(inspection());
  // Fixture: spot $100, decimals 9. $500 -> 5,000,000,000 base units.
  globalThis.fetch = async (input: any) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, "api.jup.ag");
    assert.equal(url.searchParams.get("amount"), "5000000000");
    assert.equal(url.searchParams.get("taker"), null, "quote-only: no taker parameter");
    return {
      ok: true,
      json: async () => ({
        inputMint: FIXTURE_MINT,
        outputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        inAmount: "5000000000",
        outAmount: "499000000",
        router: "fixture",
        routePlan: [{ swapInfo: { label: "Fixture" } }],
        feeBps: 10,
        feeMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        transaction: null
      })
    } as any;
  };
  const response = await quotesGet(new Request(`http://localhost/api/quotes?mint=${FIXTURE_MINT}&size=500`));
  assert.equal(response.status, 200);
  const quote = await response.json() as any;
  assert.equal(quote.sellUsd, 500);
  assert.equal(quote.status, "available");
  assert.equal(quote.outputUsdc, 499);
  assert.equal(quote.executionPriceUsd, 99.8);
  assert.ok(Math.abs(quote.priceImpactVsSpotPct - 0.2) < 1e-9, `impact ${quote.priceImpactVsSpotPct}`);
  assert.equal(quote.transaction, undefined, "route response carries no transaction field");
});

test("API: quotes rejects an unlisted size and an uninspected mint", async () => {
  cacheInspection(inspection());
  const badSize = await quotesGet(new Request(`http://localhost/api/quotes?mint=${FIXTURE_MINT}&size=999`));
  assert.equal(badSize.status, 400);
  const unknown = await quotesGet(new Request(`http://localhost/api/quotes?mint=${"C".repeat(32)}&size=500`));
  assert.equal(unknown.status, 404);
  const badMint = await quotesGet(new Request("http://localhost/api/quotes?mint=not-a-mint&size=500"));
  assert.equal(badMint.status, 400);
});
