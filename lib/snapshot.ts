import "server-only";
import { after } from "next/server";
import { withBudget } from "@/lib/budget";
import { rememberSnapshot, storeSnapshot } from "@/lib/supabase";
import type { InspectionEvidence, InspectionReport, SnapshotStorage } from "@/lib/types";

/**
 * Register a callback, not an already-started insert: Next runs it on response close.
 * Stores the complete report evidence (model estimates, exit capacity, risk
 * profile, OHLCV); the transport-only snapshotStorage/cache fields never land
 * in storage, so a stored row reads back exactly as the delivered report.
 */
export function queueSnapshot(report: InspectionReport | InspectionEvidence): SnapshotStorage {
  const evidence: InspectionEvidence = "snapshotStorage" in report
    ? (({ snapshotStorage: _snapshotStorage, cache: _cache, ...rest }: InspectionReport) => rest)(report)
    : report;
  // Preserve immediate history for the explicit development fallback.
  rememberSnapshot(evidence);
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error("[configuration] Snapshot storage requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
    return { status: "skipped", reason: "Service configuration error. Snapshot storage is unavailable." };
  }
  const identity = { mint: evidence.token.address, inspectedAt: evidence.inspectedAt };
  try {
    after(async () => {
      try {
        // The request's withBudget signal is aborted as soon as it returns.
        // Use a fresh budget here; after() still shares the platform duration cap.
        const result = await withBudget(signal => storeSnapshot(evidence, signal));
        if (result.status !== "stored") console.error("[snapshot after] Write did not land", { ...identity, ...result });
      } catch {
        // Never log upstream exceptions: they can include credentials or headers.
        console.error("[snapshot after] Write failed or timed out", identity);
      }
    });
    return { status: "queued", reason: "Snapshot write queued after the response; it lands in public.token_snapshots shortly after. Queued does not confirm storage." };
  } catch {
    console.error("[snapshot after] Could not register the write", identity);
    return { status: "failed", reason: "Snapshot write could not be queued. Inspection evidence is still available." };
  }
}
