import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { getCronSecret } from "@/lib/env";
import { processQueueBatch, reapStaleItems, snapshotSiteCounts } from "@/lib/queue-processor";
import { refreshSubmittedSitemaps } from "@/lib/sitemap-gsc";
import { backfillNormalizedKeys, cleanupRateLimits, enqueueDueUrls } from "@/lib/scheduler";

export const maxDuration = 300;

function authorized(req: NextRequest, secret: string): boolean {
  const header = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function GET(req: NextRequest) {
  const secret = getCronSecret();
  if (!secret) {
    // Fail closed: an unconfigured secret must never leave this endpoint open.
    return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  }
  if (!authorized(req, secret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const startedAt = Date.now();
  const BUDGET_MS = 240_000;
  try {
    await reapStaleItems();
    await enqueueDueUrls();

    const totals = { batches: 0, processed: 0, succeeded: 0, failed: 0, deferred: 0 };
    for (let i = 0; i < 400 && Date.now() - startedAt < BUDGET_MS; i++) {
      const r = await processQueueBatch({ batchSize: 25 });
      if (r.claimed === 0) break;
      totals.batches++;
      totals.processed += r.processed;
      totals.succeeded += r.succeeded;
      totals.failed += r.failed;
      totals.deferred += r.deferred;
    }

    // housekeeping with whatever time is left
    let sitemapsRefreshed = 0;
    let keysFilled = 0;
    if (Date.now() - startedAt < BUDGET_MS) sitemapsRefreshed = await refreshSubmittedSitemaps(40);
    if (Date.now() - startedAt < BUDGET_MS) keysFilled = await backfillNormalizedKeys(300);

    await snapshotSiteCounts();
    await cleanupRateLimits();
    return NextResponse.json({ ok: true, ...totals, sitemapsRefreshed, keysFilled, tookMs: Date.now() - startedAt });
  } catch (err) {
    console.error("[cron]", err);
    return NextResponse.json({ error: "Cron processing failed" }, { status: 500 });
  }
}
