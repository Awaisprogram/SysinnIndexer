import { NextResponse } from "next/server";
import crypto from "crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { scans } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError, HttpError, parseBody } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";
import { enqueueUrls, processQueueBatch, refreshScanProgress } from "@/lib/queue-processor";
import { getOwnedSite } from "@/lib/sites";
import { processQueueSchema } from "@/lib/validation";

export const maxDuration = 60;

/**
 * Starts a scan (scanType) or continues one (scanId) and processes ONE batch.
 * The client keeps calling it until `due === 0` (or quota is reached).
 */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseBody(req, processQueueSchema);
    await enforceRateLimit(`queue:${user.id}`, 120, 60);
    const site = await getOwnedSite(user.id, body.websiteId);

    let scanId = body.scanId;
    if (scanId) {
      const [existing] = await db.select({ websiteId: scans.websiteId }).from(scans).where(eq(scans.id, scanId)).limit(1);
      if (!existing || existing.websiteId !== site.id) throw new HttpError(404, "Scan not found");
    } else if (body.scanType) {
      scanId = `scan_${crypto.randomBytes(5).toString("hex")}`;
      await db.insert(scans).values({ id: scanId, websiteId: site.id, type: body.scanType, status: "Running" });

      // Google inspection jobs run the SEO pre-check themselves when it is stale, so "Full scan" and
      // "URL inspection" only need inspection jobs; "SEO audit" runs the checks alone (no Google quota used).
      if (body.scanType === "SEO audit") {
        await enqueueUrls({ websiteId: site.id, action: "seo_audit", scanId, limit: 5000 });
      } else {
        await enqueueUrls({ websiteId: site.id, action: "gsc_inspect", scanId, limit: 5000 });
      }
      await refreshScanProgress([scanId]);
    }

    const result = await processQueueBatch({
      websiteId: site.id,
      scanId,
      batchSize: body.batchSize ?? 10,
    });

    const [scan] = scanId ? await db.select().from(scans).where(eq(scans.id, scanId)).limit(1) : [];
    return NextResponse.json({
      ...result,
      scanId: scanId ?? null,
      scan: scan
        ? {
            id: scan.id,
            site: scan.websiteId,
            type: scan.type,
            total: scan.total,
            processed: scan.processed,
            issues: scan.issues,
            started: scan.startedAt.toISOString(),
            status: scan.status,
          }
        : null,
    });
  } catch (err) {
    return handleError(err, "Queue processing failed");
  }
}
