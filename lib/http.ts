import { publicError, ServiceError } from "@/lib/errors";
import { RateLimitError } from "@/lib/limits";
import { validMint } from "@/lib/input";

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, {
  status, headers: { "Cache-Control": "no-store", ...headers }
});

export function errorResponse(error: unknown): Response {
  const result = publicError(error);
  return json({ error: result.error }, result.status, error instanceof RateLimitError ? { "Retry-After": String(error.retryAfter) } : {});
}

export async function readMint(request: Request): Promise<string> {
  let body: unknown;
  try { body = JSON.parse(await readCappedText(request, MAX_MINT_BODY_BYTES)); }
  catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError("Request body must be valid JSON.", 400);
  }
  const address = body && typeof body === "object" && "address" in body && typeof body.address === "string" ? body.address.trim() : "";
  if (!validMint(address)) throw new ServiceError("Address format is invalid. Enter a Solana base58 mint address.", 400);
  return address;
}

/** Largest request body readMint() accepts (4 KiB). {"address": "..."} is
 * under 100 bytes; anything larger is a fault or abuse (round-2 audit F7).
 * The read is stream-capped: an oversized body is cancelled mid-read and
 * answered 413 instead of being buffered without bound. */
export const MAX_MINT_BODY_BYTES = 4_096;

async function readCappedText(request: Request, maxBytes: number): Promise<string> {
  const body = request.body;
  if (!body) throw new ServiceError("Request body must be valid JSON.", 400);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new ServiceError("Request body is too large.", 413);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError("Request body must be valid JSON.", 400);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(merged);
}

/** Rejects a present-but-foreign Origin on state-changing routes
 * (round-2 audit F8). Missing Origin (curl, server-to-server) stays
 * allowed; browsers always send it, so a cross-site form or fetch that
 * reaches this route is refused before any work or charging happens. */
export function checkOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return;
  let originHost: string;
  try { originHost = new URL(origin).host; }
  catch { throw new ServiceError("Invalid Origin header.", 403); }
  if (originHost !== new URL(request.url).host) throw new ServiceError("Cross-origin request rejected.", 403);
}
