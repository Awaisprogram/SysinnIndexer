import { NextResponse } from "next/server";
import { desc, eq, gte, and, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { dailyStats, processingQueue, scans, sitemaps, submissionHistory, urls, userSettings, websites } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { indexingApiEnabled } from "@/lib/indexing-api";

type Counts = { indexed: number; notIndexed: number; crawled: number; discovered: number; excluded: number; error: number; unknown: number };
const emptyCounts = (): Counts => ({ indexed: 0, notIndexed: 0, crawled: 0, discovered: 0, excluded: 0, error: 0, unknown: 0 });

function pathOf(u: string) {
  try {
    const p = new URL(u);
    return p.pathname + p.search;
  } catch {
    return u;
  }
}

function describeHistory(h: { provider: string; status: string; url: string; details: Record<string, unknown> | null }) {
  const path = pathOf(h.url);
  const ok = h.status === "success";
  if (h.provider === "indexnow") {
    return ok
      ? { icon: "send", color: "blue", text: `IndexNow notified: ${path}` }
      : { icon: "triangle-alert", color: "orange", text: `IndexNow failed: ${path}` };
  }
  if (h.provider === "seo_audit") {
    const n = Array.isArray(h.details?.issues) ? (h.details!.issues as unknown[]).length : 0;
    return { icon: n ? "triangle-alert" : "shield-check", color: n ? "orange" : "green", text: `SEO audit: ${path} (${n} issue${n === 1 ? "" : "s"})` };
  }
  return ok
    ? { icon: "search-check", color: "blue", text: `Inspected ${path}: ${String(h.details?.coverageState ?? "done")}` }
    : { icon: "triangle-alert", color: "orange", text: `Inspection failed: ${path}` };
}

export async function GET() {
  try {
    const user = await requireUser();

    const userSites = await db.select().from(websites).where(eq(websites.userId, user.id)).orderBy(desc(websites.createdAt));
    const siteIds = userSites.map((s) => s.id);

    const [settingsRow] = await db.select().from(userSettings).where(eq(userSettings.userId, user.id)).limit(1);

    const countsBySite: Record<string, Counts> = Object.fromEntries(siteIds.map((id) => [id, emptyCounts()]));
    let siteSitemaps: (typeof sitemaps.$inferSelect)[] = [];
    let siteScans: (typeof scans.$inferSelect)[] = [];
    let recentHistory: (typeof submissionHistory.$inferSelect)[] = [];
    let trend: (typeof dailyStats.$inferSelect)[] = [];
    let queueSummary: { status: string; count: number }[] = [];

    if (siteIds.length > 0) {
      const since = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);
      const [grouped, sm, sc, hist, tr, qs] = await Promise.all([
        db
          .select({ websiteId: urls.websiteId, status: urls.status, count: sql<number>`count(*)::int` })
          .from(urls)
          .where(inArray(urls.websiteId, siteIds))
          .groupBy(urls.websiteId, urls.status),
        db.select().from(sitemaps).where(inArray(sitemaps.websiteId, siteIds)).orderBy(desc(sitemaps.createdAt)),
        db.select().from(scans).where(inArray(scans.websiteId, siteIds)).orderBy(desc(scans.startedAt)).limit(50),
        db.select().from(submissionHistory).where(inArray(submissionHistory.websiteId, siteIds)).orderBy(desc(submissionHistory.createdAt)).limit(30),
        db.select().from(dailyStats).where(and(inArray(dailyStats.websiteId, siteIds), gte(dailyStats.date, since))).orderBy(dailyStats.date),
        db
          .select({ status: processingQueue.status, count: sql<number>`count(*)::int` })
          .from(processingQueue)
          .where(inArray(processingQueue.websiteId, siteIds))
          .groupBy(processingQueue.status),
      ]);
      for (const row of grouped) {
        const bucket = countsBySite[row.websiteId];
        if (!bucket) continue;
        if (row.status in bucket) bucket[row.status as keyof Counts] = row.count;
        else bucket.unknown += row.count;
      }
      siteSitemaps = sm;
      siteScans = sc;
      recentHistory = hist;
      trend = tr;
      queueSummary = qs;
    }

    return NextResponse.json({
      user,
      features: { indexingApi: indexingApiEnabled() },
      sites: userSites.map((s) => ({
        id: s.id,
        name: s.name,
        domain: s.domain,
        platform: s.platform,
        counts: countsBySite[s.id],
        lastScan: s.lastScanAt ? s.lastScanAt.toISOString() : null,
        connected: s.connected,
        property: s.gscProperty || "",
        indexnowKey: s.indexnowKey,
      })),
      sitemaps: siteSitemaps.map((sm) => ({
        id: sm.id,
        site: sm.websiteId,
        url: sm.url,
        type: sm.type,
        count: sm.urlCount,
        submitted: sm.lastFetchedAt ? sm.lastFetchedAt.toISOString() : null,
        status: sm.status,
        gscStatus: sm.gscStatus,
        gscSubmittedAt: sm.gscSubmittedAt ? sm.gscSubmittedAt.toISOString() : null,
        gscLastDownloaded: sm.gscLastDownloaded ? sm.gscLastDownloaded.toISOString() : null,
        gscWarnings: sm.gscWarnings,
        gscErrors: sm.gscErrors,
        gscMessage: sm.gscMessage,
      })),
      scans: siteScans.map((sc) => ({
        id: sc.id,
        site: sc.websiteId,
        type: sc.type,
        total: sc.total,
        processed: sc.processed,
        issues: sc.issues,
        started: sc.startedAt.toISOString(),
        status: sc.status,
      })),
      activity: recentHistory.map((h) => ({
        site: h.websiteId,
        at: h.createdAt.toISOString(),
        ...describeHistory(h),
      })),
      trend: trend.map((t) => ({
        site: t.websiteId,
        date: t.date,
        indexed: t.indexedCount,
        notIndexed: t.notIndexedCount,
        excluded: t.excludedCount,
        error: t.errorCount,
        unknown: t.unknownCount,
        inspected: t.processedCount,
        submitted: t.submittedCount,
      })),
      queueSummary,
      settings: {
        workspace: settingsRow?.workspace ?? "IndexPilot Workspace",
        timezone: settingsRow?.timezone ?? "UTC",
        language: settingsRow?.language ?? "en",
        pageSize: String(settingsRow?.pageSize ?? 25),
        defaultPriority: settingsRow?.defaultPriority ?? "Medium",
        dailyLimit: settingsRow?.dailyLimit ?? 200,
        frequency: settingsRow?.frequency ?? "Daily",
        emailErrors: settingsRow?.emailErrors ?? false,
        emailWeekly: settingsRow?.emailWeekly ?? false,
        inApp: settingsRow?.inApp ?? true,
        name: user.name,
        email: user.email,
      },
    });
  } catch (err) {
    return handleError(err, "Failed to load dashboard");
  }
}
