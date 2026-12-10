import "server-only";
import type { InspectionData, PoolEvidence, SearchCandidate } from "@/lib/types";
import type { OhlcvBar } from "@/lib/exit-math";
import { parseTokenInfo, tokenDecimals } from "@/lib/token-info";
import { ConfigurationError, InspectionTimeoutError, NotFoundError, ServiceError } from "@/lib/errors";
import { requestSignal } from "@/lib/budget";
import { tokenText, validMint } from "@/lib/input";

// FIX 1 — base URL was mixed up: api.coingecko.com is the Demo tier
// (x-cg-demo-api-key). An Analyst / Pro key must go to pro-api.
// The Pro base is hardcoded; there is no override (round-2 audit F11 —
// an env-controlled base URL could redirect the API key header to
// another host).
const BASE = "https://pro-api.coingecko.com/api/v3/onchain";
const KEY_HEADER = "x-cg-pro-api-key";
export const MARKET_SOURCE = "CoinGecko Onchain DEX API";

type Json = Record<string, any>;

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  // Provider values are prices, reserves, volumes, caps and counts: a
  // negative is nonsense data, not a value. Treat it as missing (null) so
  // downstream factors score the partial penalty, never safety
  // (round-2 audit L1).
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}
function attrs(row: any): Json {
  return row && typeof row === "object" && row.attributes ? row.attributes : {};
}
function humanizeDexId(id: string): string {
  return id
    .split("-")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

/** Largest upstream body cg() will accept (1 MiB). CoinGecko token/pool
 * payloads are kilobytes; anything larger is a fault or abuse, never data
 * (round-2 audit F6). */
const MAX_CG_BODY_BYTES = 1_048_576;

async function readBoundedJson(response: Response, signal?: AbortSignal): Promise<Json> {
  // Hand-made stubs may carry only json(); production fetch always
  // provides a body stream, which is the path this bound guards.
  if (!response.body) return response.json();
  const length = response.headers.get("content-length");
  if (length !== null && Number(length) > MAX_CG_BODY_BYTES) {
    throw new ServiceError("Market data response was too large.");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_CG_BODY_BYTES) {
        await reader.cancel();
        throw new ServiceError("Market data response was too large.");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    if (signal?.aborted || (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name))) throw new InspectionTimeoutError();
    throw new ServiceError("Market data response could not be read. Retry shortly.");
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(merged)); }
  catch { throw new ServiceError("Market data response could not be read. Retry shortly."); }
}

async function cg(path: string, signal?: AbortSignal): Promise<Json> {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new ConfigurationError("COINGECKO_API_KEY is missing");
  let response: Response;
  try { response = await fetch(`${BASE}${path}`, {
    headers: { [KEY_HEADER]: key, "accept": "application/json" },
    cache: "no-store",
    signal: requestSignal(signal, 8_000)
  }); } catch (error) {
    if (signal?.aborted || (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name))) throw new InspectionTimeoutError();
    throw new ServiceError("Market data request failed. Retry shortly.");
  }
  if (!response.ok) {
    if (response.status === 404) throw new NotFoundError();
    if (response.status === 401 || response.status === 403) throw new ConfigurationError(`CoinGecko authentication rejected (HTTP ${response.status})`);
    if (response.status === 429) throw new ServiceError("CoinGecko rate limit reached. Wait briefly and try again.", 429);
    // Do not reflect upstream bodies: an authentication error can echo credentials.
    throw new ServiceError(`CoinGecko API error (${response.status}).`);
  }
  return readBoundedJson(response, signal);
}

/** Start all market reads together; quote sizing can proceed before pools/info finish. */
export function startTokenInspection(address: string, signal?: AbortSignal) {
  const network = "solana";
  const infoPath = `/networks/${network}/tokens/${address}/info`;
  const tokenResponse = cg(`/networks/${network}/tokens/${address}`, signal);
  // include=dex is required: pool attributes carry NO dex field.
  // The DEX name lives in the `included` array (type "dex").
  const poolsResponse = cg(`/networks/${network}/tokens/${address}/pools?page=1&per_page=20&include=dex`, signal);
  // Optional evidence must not take a valid market-data inspection down.
  const tokenInfo = cg(infoPath, signal).then(
    response => parseTokenInfo(response, `${MARKET_SOURCE} /info`, `${BASE}${infoPath}`),
    (error: unknown) => parseTokenInfo(null, `${MARKET_SOURCE} /info`, `${BASE}${infoPath}`,
      error instanceof ServiceError ? error.message : "request timed out or failed")
  );
  const token = tokenResponse.then(async response => {
    const row = attrs(response.data);
    const decimalsFromToken = tokenDecimals(row.decimals);
    // Wait for optional /info only when the token response lacks usable decimals.
    const decimalsFromInfo = decimalsFromToken === null ? tokenDecimals((await tokenInfo).providerAttributes?.decimals) : null;
    return {
      address,
      name: tokenText(String(row.name ?? row.name_en ?? "Unknown token")),
      symbol: tokenText(String(row.symbol ?? "UNKNOWN").toUpperCase()),
      decimals: decimalsFromToken ?? decimalsFromInfo,
      decimalsSource: decimalsFromToken !== null ? "token" as const : decimalsFromInfo !== null ? "info" as const : null,
      priceUsd: numberOrNull(row.price_usd),
      marketCapUsd: numberOrNull(row.market_cap_usd),
      totalReserveUsd: numberOrNull(row.total_reserve_in_usd),
      totalVolume24hUsd: numberOrNull(row.volume_usd?.h24)
    };
  });
  const data = Promise.all([tokenResponse, token, poolsResponse, tokenInfo]).then(([response, readyToken, pools, info]) =>
    inspectionData(response, readyToken, pools, info));
  return { token, data };
}

export function inspectToken(address: string, signal?: AbortSignal): Promise<InspectionData> {
  return startTokenInspection(address, signal).data;
}

export type OhlcvFetch = { poolAddress: string; bars: OhlcvBar[]; fetchedAt: string };

/**
 * Daily OHLCV bars for one pool, oldest first. The provider returns
 * [timestamp, open, high, low, close, volume] rows. Candles are market
 * history, never executable depth. Throws on any unusable response;
 * callers that need OHLCV only as evidence must fail soft.
 */
export async function fetchPoolOhlcv(poolAddress: string, signal?: AbortSignal): Promise<OhlcvFetch> {
  // The pool address comes from provider rows, not the user: validate it
  // before interpolation so a crafted address cannot reshape the request
  // path (round-2 audit S3). Invalid addresses fail soft in the caller —
  // OHLCV is optional evidence.
  if (!validMint(poolAddress)) throw new ServiceError("Pool address is invalid.", 400);
  const response = await cg(`/networks/solana/pools/${poolAddress}/ohlcv/day?aggregate=1&limit=14`, signal);
  const list = response?.data?.attributes?.ohlcv_list;
  if (!Array.isArray(list)) throw new ServiceError("Pool OHLCV response was unusable.");
  const bars: OhlcvBar[] = [];
  // Only 14 bars are requested; cap the rows processed so a rogue payload
  // cannot grow the loop without bound (round-2 audit F6).
  for (const row of list.slice(0, 100)) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const [timestamp, open, high, low, close, volume] = row.map((value: unknown) => Number(value));
    if (![timestamp, open, high, low, close, volume].every(Number.isFinite)) continue;
    bars.push({ timestamp, open, high, low, close, volume });
  }
  bars.sort((a, b) => a.timestamp - b.timestamp);
  return { poolAddress, bars, fetchedAt: new Date().toISOString() };
}

/**
 * Search pools by token name, symbol, or contract address. Groups pool
 * rows by their base-token mint: one symbol can match many mints, and
 * the caller must show disambiguation instead of picking one silently.
 * Returns at most 8 distinct mints, best reserve first.
 */
export async function searchPools(query: string, signal?: AbortSignal): Promise<{ candidates: SearchCandidate[]; totalMatches: number }> {
  const trimmed = query.trim();
  if (trimmed.length < 2 || trimmed.length > 100) throw new ServiceError("Search text must be 2–100 characters.", 400);
  // cg() already prefixes the /onchain base: the search path is /search/pools,
  // not /onchain/search/pools (that double prefix 404s on the provider).
  const response = await cg(`/search/pools?query=${encodeURIComponent(trimmed)}&page=1&per_page=20`, signal);
  const rows: any[] = Array.isArray(response.data) ? response.data : [];
  // The search response may include token rows with real name/symbol.
  const tokenNames = new Map<string, { name: string; symbol: string }>();
  if (Array.isArray(response.included)) {
    for (const item of response.included) {
      if (item?.type === "token" && typeof item.id === "string" && item.id.startsWith("solana_")) {
        const a = attrs(item);
        if (typeof a.name === "string" && typeof a.symbol === "string") {
          tokenNames.set(item.id.slice("solana_".length), { name: a.name, symbol: a.symbol });
        }
      }
    }
  }
  const byMint = new Map<string, SearchCandidate>();
  for (const row of rows) {
    const a = attrs(row);
    const baseId = row?.relationships?.base_token?.data?.id;
    if (typeof baseId !== "string" || !baseId.startsWith("solana_")) continue;
    const mint = baseId.slice("solana_".length);
    const reserve = numberOrNull(a.reserve_in_usd ?? a.total_reserve_in_usd);
    const price = numberOrNull(a.base_token_price_usd);
    const dexId = row?.relationships?.dex?.data?.id;
    const dex = typeof dexId === "string" ? humanizeDexId(dexId) : "Unknown DEX";
    // Pool names read "SYMBOL / QUOTE" (e.g. "Fartcoin / SOL"); the first
    // segment is the displayed base-token symbol when no token row is included.
    const poolName = String(a.name ?? "");
    const nameSegment = poolName.split(" / ")[0]?.trim() || trimmed;
    const known = tokenNames.get(mint);
    const candidate: SearchCandidate = {
      mint,
      name: tokenText(known?.name ?? nameSegment),
      symbol: tokenText((known?.symbol ?? nameSegment).toUpperCase()),
      topPoolAddress: String(a.address ?? a.pool_address ?? row.id ?? ""),
      topPoolName: tokenText(poolName || "Unknown pool"),
      dex,
      priceUsd: price,
      reserveUsd: reserve,
      poolCount: 1
    };
    const existing = byMint.get(mint);
    if (!existing) { byMint.set(mint, candidate); continue; }
    existing.poolCount++;
    if ((reserve ?? -1) > (existing.reserveUsd ?? -1)) {
      existing.topPoolAddress = candidate.topPoolAddress;
      existing.topPoolName = candidate.topPoolName;
      existing.dex = candidate.dex;
      existing.priceUsd = candidate.priceUsd;
      existing.reserveUsd = candidate.reserveUsd;
    }
  }
  const candidates = [...byMint.values()]
    .sort((a, b) => (b.reserveUsd ?? -1) - (a.reserveUsd ?? -1))
    .slice(0, 8);
  return { candidates, totalMatches: byMint.size };
}

function inspectionData(tokenResponse: Json, token: InspectionData["token"], poolsResponse: Json, tokenInfo: InspectionData["tokenInfo"]): InspectionData {
  // FIX 2 — resolve DEX names from `included`, fallback to the
  // relationships.dex id (e.g. "raydium-clmm" -> "Raydium Clmm").
  const dexNames = new Map<string, string>();
  if (Array.isArray(poolsResponse.included)) {
    for (const item of poolsResponse.included) {
      if (item?.type === "dex" && typeof item.id === "string") {
        const name = item.attributes?.name;
        if (typeof name === "string" && name) dexNames.set(item.id, name);
      }
    }
  }

  const poolRows: any[] = Array.isArray(poolsResponse.data) ? poolsResponse.data : [];
  const pools: PoolEvidence[] = poolRows.map((row) => {
    const a = attrs(row);
    const tx = a.transactions?.h24;
    const buys = numberOrNull(tx?.buys);
    const sells = numberOrNull(tx?.sells);
    const dexId = row?.relationships?.dex?.data?.id;
    const dex =
      (typeof dexId === "string" && dexNames.get(dexId)) ||
      (typeof dexId === "string" ? humanizeDexId(dexId) : "Unknown DEX");
    // relationships ids are "solana_<mint>"
    const baseId = row?.relationships?.base_token?.data?.id;
    return {
      address: String(a.address ?? a.pool_address ?? row.id ?? ""),
      name: String(a.name ?? "Unknown pool"),
      dex,
      liquidityUsd: numberOrNull(a.reserve_in_usd ?? a.total_reserve_in_usd),
      volume24hUsd: numberOrNull(a.volume_usd?.h24 ?? a.volume_24h_usd),
      priceUsd: numberOrNull(a.base_token_price_usd ?? a.price_usd),
      transactions24h: buys !== null && sells !== null ? buys + sells : null,
      isBaseTokenPool: typeof baseId === "string" && baseId === `solana_${token.address}`,
      createdAt: typeof a.pool_created_at === "string" ? a.pool_created_at : null
    };
  }).sort((a, b) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1));

  // FIX 3 — "primary pool" must not be a quote-side pool.
  // reserve_in_usd is the pool's TOTAL reserve (both sides), so the
  // largest pool overall can be a pool where this token is only the
  // quote asset (e.g. wSOL's largest pool is MONERO/SOL). Prefer the
  // largest pool where the inspected token is the base token; only
  // fall back to the largest overall pool when none exists, and flag it.
  const basePools = pools.filter((p) => p.isBaseTokenPool);
  const primary = (basePools[0] ?? pools[0]) ?? null;
  const primaryLiquidity = primary?.liquidityUsd ?? null;
  const primaryVolume = primary?.volume24hUsd ?? null;
  const tokenTotalReserve = token.totalReserveUsd;
  const tokenTotalVolume = token.totalVolume24hUsd;

  if (!tokenResponse.data && pools.length === 0) throw new NotFoundError("No token or pool data found for this address.");

  return {
    token,
    tokenInfo,
    pools,
    metrics: {
      poolCount: pools.length,
      baseTokenPoolCount: basePools.length,
      primaryLiquidityUsd: primaryLiquidity,
      primaryVolume24hUsd: primaryVolume,
      volumeToLiquidity: primaryLiquidity && primaryVolume !== null ? primaryVolume / primaryLiquidity : null,
      primaryIsBaseTokenPool: primary?.isBaseTokenPool ?? false,
      tokenTotalReserveUsd: tokenTotalReserve,
      tokenTotalVolume24hUsd: tokenTotalVolume
    }
  };
}
