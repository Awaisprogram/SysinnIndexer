import { NextResponse } from "next/server";
import { and, eq, inArray, isNull, lt, notExists, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { processingQueue, submissionHistory, urls, userSettings } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError, HttpError, parseBody } from "@/lib/http";
import { indexingApiEnabled } from "@/lib/indexing-api";
import { indexingApiUsage } from "@/lib/indexing-api-usage";
import { enqueueUrls } from "@/lib/queue-processor";
import { getOwnedSite } from "@/lib/sites";
import { queueActionSchema } from "@/lib/validation";

const FREQUENCY_HOURS: Record<string, number> = { Daily: 20, Weekly: 164, Monthly: 716 };

/** Bulk maintenance of the queue: retry failed jobs, cancel pending ones, clear history, enqueue groups of URLs. */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const { websiteId, op } = await parseBody(req, queueActionSchema);
    const site = await getOwnedSite(user.id, websiteId);

    if (op === "cancel_pending") {
      const rows = await db
        .delete(processingQueue)
        .where(and(eq(processingQueue.websiteId, site.id), eq(processingQueue.status, "pending")))
        .returning({ id: processingQueue.id });
      return NextResponse.json({ ok: true, affected: rows.length, message: `Cancelled ${rows.length} pending job(s).` });
    }

    if (op === "clear_finished") {
      const rows = await db
        .delete(processingQueue)
        .where(and(eq(processingQueue.websiteId, site.id), inArray(processingQueue.status, ["completed", "failed"])))
        .returning({ id: processingQueue.id });
      return NextResponse.json({ ok: true, affected: rows.length, message: `Removed ${rows.length} finished job(s).` });
    }

    if (op === "retry_failed") {
      // Keep only the newest failed job per URL+action and drop ones that already have an active job,
      // otherwise reactivating them would break the "one active job per URL" guarantee.
      await db.execute(sql`
        DELETE FROM processing_queue f USING processing_queue g
        WHERE f.website_id = ${site.id} AND f.status = 'failed' AND g.status = 'failed'
          AND g.url_id = f.url_id AND g.action = f.action AND g.id > f.id`);
      await db.execute(sql`
        DELETE FROM processing_queue f
        WHERE f.website_id = ${site.id} AND f.status = 'failed' AND EXISTS (
          SELECT 1 FROM processing_queue a
          WHERE a.url_id = f.url_id AND a.action = f.action AND a.status IN ('pending', 'processing'))`);
      const rows = await db
        .update(processingQueue)
        .set({ status: "pending", attempts: 0, lastError: null, scheduledFor: new Date(), startedAt: null, processedAt: null })
        .where(and(eq(processingQueue.websiteId, site.id), eq(processingQueue.status, "failed")))
        .returning({ id: processingQueue.id });
      return NextResponse.json({ ok: true, affected: rows.length, message: `Re-queued ${rows.length} failed job(s).` });
    }

    if (op === "enqueue_indexing_api") {
      if (!indexingApiEnabled()) throw new HttpError(403, "The Google Indexing API is disabled on this server.");
      const usage = await indexingApiUsage();
      if (usage.remaining === 0) throw new HttpError(429, `Today's Indexing API quota (${usage.limit}) is used up. Try again tomorrow.`);
      // only URLs that were never successfully submitted, never more than what is left of today's quota
      const notSubmitted = notExists(
        db
          .select({ one: sql`1` })
          .from(submissionHistory)
          .where(and(eq(submissionHistory.urlId, urls.id), eq(submissionHistory.provider, "indexing_api"), eq(submissionHistory.status, "success"))),
      );
      const r = await enqueueUrls({ websiteId: site.id, action: "indexing_api", extra: notSubmitted, limit: usage.remaining });
      return NextResponse.json({
        ok: true,
        affected: r.enqueued,
        message: `Queued ${r.enqueued} URL(s) for the Indexing API (${usage.remaining - r.enqueued} requests left today). A notification does not guarantee indexing.`,
      });
    }

    // enqueue_* operations
    const needsGoogle = op === "enqueue_uninspected" || op === "enqueue_stale";
    if (needsGoogle && !site.connected) {
      throw new HttpError(400, "Link a Search Console property for this website first (Integrations).");
    }

    if (op === "enqueue_unaudited") {
      const r = await enqueueUrls({ websiteId: site.id, action: "seo_audit", extra: isNull(urls.auditedAt) });
      return NextResponse.json({ ok: true, affected: r.enqueued, message: `Queued ${r.enqueued} URL(s) for the SEO pre-check.` });
    }

    let extra = isNull(urls.lastCheckedAt);
    if (op === "enqueue_stale") {
      const [settings] = await db.select({ frequency: userSettings.frequency }).from(userSettings).where(eq(userSettings.userId, user.id)).limit(1);
      const hours = FREQUENCY_HOURS[settings?.frequency ?? "Daily"] ?? 20;
      extra = or(isNull(urls.lastCheckedAt), lt(urls.lastCheckedAt, new Date(Date.now() - hours * 3600_000)))!;
    }
    const r = await enqueueUrls({ websiteId: site.id, action: "gsc_inspect", extra });
    return NextResponse.json({ ok: true, affected: r.enqueued, message: `Queued ${r.enqueued} URL(s) for Google inspection.` });
  } catch (err) {
    return handleError(err, "Queue action failed");
  }
}
