import { withBudget } from "@/lib/budget";
import { chargeRequest, clientIp } from "@/lib/limits";
import { errorResponse, json } from "@/lib/http";
import { searchPools } from "@/lib/coingecko";
import { ServiceError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

/**
 * GET /api/search?q=<name | symbol | address>
 * Resolves a name/symbol to candidate mints via CoinGecko
 * /onchain/search/pools. One symbol can match many mints: the response
 * lists every distinct mint and the UI must show disambiguation, never
 * silently pick one. Mint addresses go straight to /api/inspect.
 */
export async function GET(request: Request) {
  try {
    chargeRequest(clientIp(request));
    const query = new URL(request.url).searchParams.get("q") ?? "";
    if (query.trim().length < 2 || query.trim().length > 100) throw new ServiceError("Search text must be 2–100 characters.", 400);
    return await withBudget(async signal => json(await searchPools(query, signal)));
  } catch (error) { return errorResponse(error); }
}
