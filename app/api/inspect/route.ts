import { withBudget } from "@/lib/budget";
import { chargeRequest, clientIp } from "@/lib/limits";
import { checkOrigin, errorResponse, json, readMint } from "@/lib/http";
import { inspect } from "@/lib/inspection";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

export async function POST(request: Request) {
  try {
    // Origin is checked before charging: a foreign origin is refused
    // without burning rate-limit units (round-2 audit F8).
    checkOrigin(request);
    chargeRequest(clientIp(request));
    return await withBudget(async signal => json(await inspect(await readMint(request), signal)));
  } catch (error) { return errorResponse(error); }
}
