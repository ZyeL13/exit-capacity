import { withBudget } from "@/lib/budget";
import { acquireColdSlot, chargeRequest, clientIp } from "@/lib/limits";
import { errorResponse, json } from "@/lib/http";
import { cachedReport } from "@/lib/inspection";
import { getExitQuotes } from "@/lib/jupiter";
import { EXIT_SIZES } from "@/lib/exit-math";
import { validMint } from "@/lib/input";
import { ServiceError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

/**
 * GET /api/quotes?mint=<mint>&size=<100 | 250 | 500 | 1000 | 2500 | 5000 | 10000>
 * One Jupiter quote-only request for one extra exit size. The inspect
 * route quotes only the three core sizes because seven sequential
 * quotes at the keyless 0.5 RPS pace exceed the 10s response budget;
 * the UI fetches the four extra sizes through this endpoint one at a
 * time and shows progress. The mint must already have a cached
 * inspection (its CoinGecko spot price and decimals size the quote).
 * Quote-only: no taker, transaction is null, nothing is signed.
 */
export async function GET(request: Request) {
  try {
    chargeRequest(clientIp(request));
    const params = new URL(request.url).searchParams;
    const mint = (params.get("mint") ?? "").trim();
    const size = Number(params.get("size"));
    if (!validMint(mint)) throw new ServiceError("Address format is invalid. Enter a Solana base58 mint address.", 400);
    if (![...EXIT_SIZES].includes(size as never)) throw new ServiceError("Quote size must be one of $100, $250, $500, $1,000, $2,500, $5,000, $10,000.", 400);
    const report = cachedReport(mint);
    if (!report) throw new ServiceError("Inspect this mint first: quotes need its CoinGecko spot price and decimals.", 404);
    return await withBudget(async signal => {
      // Same single-flight guard as inspect(): concurrent quote requests
      // must not pile into the shared Jupiter queue and starve inspect
      // quotes (round-2 audit S2). A busy slot fails fast with 429; the
      // UI leaves that size model-only instead of inventing a quote.
      const release = acquireColdSlot(signal);
      try {
        const quotes = await getExitQuotes(
          { token: report.token, metrics: { primaryLiquidityUsd: report.metrics.primaryLiquidityUsd } },
          signal,
          [size]
        );
        return json(quotes[0] ?? null);
      } finally { release(); }
    });
  } catch (error) { return errorResponse(error); }
}
