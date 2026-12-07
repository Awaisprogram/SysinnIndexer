import { NextRequest, NextResponse } from "next/server";
import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { dailyStats, processingQueue, sitemaps, urls, userSettings } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError, parseQuery } from "@/lib/http";
import { getOwnedSite } from "@/lib/sites";
import { websiteOnlySchema } from "@/lib/validation";

function nextCronUtc(): string {
  const now = new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 2, 0, 0));
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString();
}

/** Everything the Indexing Manager dashboard shows, computed from the database. */
export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const { websiteId } = parseQuery(new URL(req.url).searchParams, websiteOnlySchema);
    const site = await getOwnedSite(user.id, websiteId);

    const today = new Date().toISOString().slice(0, 10);
    const since = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);

    const [statusRows, [seo], queueRows, sitemapRows, activity, [settings], [lastInspected]] = await Promise.all([
      db.select({ status: urls.status, n: sql<number>`count(*)::int` }).from(urls).where(eq(urls.websiteId, site.id)).groupBy(urls.status),
      db
        .select({
          blocking: sql<number>`count(*) filter (where ${urls.seoBlocking})::int`,
          withIssues: sql<number>`count(*) filter (where ${urls.seoIssueCount} > 0)::int`,
          audited: sql<number>`count(*) filter (where ${urls.auditedAt} is not null)::int`,
        })
        .from(urls)
        .where(eq(urls.websiteId, site.id)),
      db
        .select({ action: processingQueue.action, status: processingQueue.status, n: sql<number>`count(*)::int` })
        .from(processingQueue)
        .where(eq(processingQueue.websiteId, site.id))
        .groupBy(processingQueue.action, processingQueue.status),
      db.select({ status: sitemaps.gscStatus, n: sql<number>`count(*)::int` }).from(sitemaps).where(eq(sitemaps.websiteId, site.id)).groupBy(sitemaps.gscStatus),
      db.select().from(dailyStats).where(and(eq(dailyStats.websiteId, site.id), gte(dailyStats.date, since))).orderBy(dailyStats.date),
      db.select({ dailyLimit: userSettings.dailyLimit, frequency: userSettings.frequency }).from(userSettings).where(eq(userSettings.userId, user.id)).limit(1),
      db.select({ at: sql<string | null>`max(${urls.lastCheckedAt})` }).from(urls).where(eq(urls.websiteId, site.id)),
    ]);

    const counts = Object.fromEntries(statusRows.map((r) => [r.status, r.n])) as Record<string, number>;
    const total = statusRows.reduce((a, r) => a + r.n, 0);
    const queue = { pending: 0, processing: 0, failed: 0, completed: 0, pendingInspections: 0 };
    for (const r of queueRows) {
      if (r.status in queue) queue[r.status as "pending" | "processing" | "failed" | "completed"] += r.n;
      if (r.action === "gsc_inspect" && (r.status === "pending" || r.status === "processing")) queue.pendingInspections += r.n;
    }
    const sm = Object.fromEntries(sitemapRows.map((r) => [r.status, r.n])) as Record<string, number>;
    const sitemapTotal = sitemapRows.reduce((a, r) => a + r.n, 0);
    const todayRow = activity.find((a) => a.date === today);
    const limit = Math.min(2000, settings?.dailyLimit ?? 200);

    return NextResponse.json({
      totals: {
        total,
        indexed: counts.indexed ?? 0,
        notIndexed: (counts.notIndexed ?? 0) + (counts.crawled ?? 0) + (counts.discovered ?? 0),
        excluded: counts.excluded ?? 0,
        error: counts.error ?? 0,
        unknown: counts.unknown ?? 0,
        inspected: total - (counts.unknown ?? 0),
      },
      seo: { blockingUrls: seo?.blocking ?? 0, urlsWithIssues: seo?.withIssues ?? 0, audited: seo?.audited ?? 0 },
      queue,
      sitemaps: {
        total: sitemapTotal,
        submitted: sitemapTotal - (sm.not_submitted ?? 0),
        notSubmitted: sm.not_submitted ?? 0,
        pending: (sm.submitted ?? 0) + (sm.pending ?? 0),
        processed: sm.processed ?? 0,
        warnings: sm.warnings ?? 0,
        errors: (sm.errors ?? 0) + (sm.failed ?? 0),
      },
      quota: { limit, used: todayRow?.processedCount ?? 0, remaining: Math.max(0, limit - (todayRow?.processedCount ?? 0)) },
      schedule: { frequency: settings?.frequency ?? "Daily", nextRun: nextCronUtc(), connected: site.connected },
      lastInspectedAt: lastInspected?.at ? new Date(lastInspected.at).toISOString() : null,
      daily: activity.map((a) => ({
        date: a.date,
        inspected: a.processedCount,
        submitted: a.submittedCount,
        failed: a.failedCount,
        indexed: a.indexedCount,
        notIndexed: a.notIndexedCount,
        excluded: a.excludedCount,
        error: a.errorCount,
        unknown: a.unknownCount,
        seoIssues: a.seoIssueCount,
      })),
    });
  } catch (err) {
    return handleError(err, "Failed to load indexing overview");
  }
}
