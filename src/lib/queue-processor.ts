import { and, asc, eq, gte, inArray, lt, lte, notExists, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  dailyStats,
  processingQueue,
  scans,
  submissionHistory,
  urls,
  userSettings,
  websites,
} from "@/db/schema";
import { flagDuplicates, saveAudit } from "./audit-store";
import { GscAuthError, GscPermissionError, GscQuotaError, inspectUrlWithGsc } from "./google";
import { submitToIndexNow } from "./indexnow";
import {
  indexingApiDailyLimit,
  indexingApiEnabled,
  IndexingPermissionError,
  IndexingQuotaError,
  publishUrl,
} from "./indexing-api";
import { recordInspection } from "./inspection";
import { fetchRobots, runSeoHealthCheck, type RobotsLookup } from "./seo-audit";

type QueueItem = typeof processingQueue.$inferSelect;
type QueueAction = "gsc_inspect" | "indexnow_submit" | "seo_audit" | "indexing_api";

export interface BatchResult {
  claimed: number;
  processed: number;
  succeeded: number;
  failed: number;
  deferred: number;
  quotaReached: boolean;
  /** pending + processing items in scope (includes ones deferred to a later day) */
  remaining: number;
  /** pending items that are due right now */
  due: number;
}

const STALE_MINUTES = 10;
const today = () => new Date().toISOString().slice(0, 10);
const startOfNextUtcDay = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1));
};

/** Items stuck in "processing" (function timed out / crashed) go back to pending or fail for good. */
export async function reapStaleItems(): Promise<void> {
  const cutoff = new Date(Date.now() - STALE_MINUTES * 60_000);
  const stale = and(eq(processingQueue.status, "processing"), lt(processingQueue.startedAt, cutoff));
  await db
    .update(processingQueue)
    .set({ status: "pending", startedAt: null })
    .where(and(stale, lt(processingQueue.attempts, processingQueue.maxAttempts)));
  await db
    .update(processingQueue)
    .set({ status: "failed", lastError: "Timed out while processing", processedAt: new Date() })
    .where(stale);
}

/** Queues one row per URL (skipping URLs that already have a pending/processing job for the same action). */
export async function enqueueUrls(params: {
  websiteId: string;
  action: QueueAction;
  scanId?: string | null;
  urlIds?: number[];
  limit?: number;
  /** extra condition on the urls table (e.g. only never-inspected URLs) */
  extra?: SQL;
}): Promise<{ enqueued: number; skipped: number }> {
  const { websiteId, action, scanId = null, urlIds, limit = 5000, extra } = params;

  const duplicate = db
    .select({ one: sql`1` })
    .from(processingQueue)
    .where(
      and(
        eq(processingQueue.urlId, urls.id),
        eq(processingQueue.action, action),
        inArray(processingQueue.status, ["pending", "processing"]),
      ),
    );

  const rows = await db
    .select({ id: urls.id, url: urls.url })
    .from(urls)
    .where(
      and(
        eq(urls.websiteId, websiteId),
        urlIds && urlIds.length > 0 ? inArray(urls.id, urlIds) : undefined,
        extra,
        notExists(duplicate),
      ),
    )
    .orderBy(sql`${urls.lastCheckedAt} asc nulls first`, asc(urls.id))
    .limit(limit);

  // The partial unique index (url_id, action) WHERE active makes duplicates impossible even if two requests race.
  const CHUNK = 500;
  let enqueued = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const inserted = await db
      .insert(processingQueue)
      .values(rows.slice(i, i + CHUNK).map((r) => ({ websiteId, urlId: r.id, url: r.url, action, scanId, status: "pending" })))
      .onConflictDoNothing()
      .returning({ id: processingQueue.id });
    enqueued += inserted.length;
  }
  const requested = urlIds && urlIds.length > 0 ? urlIds.length : rows.length;
  return { enqueued, skipped: Math.max(0, requested - enqueued) };
}

export async function countQueue(scope: { websiteId?: string; scanId?: string }) {
  const scopeCond = and(
    scope.websiteId ? eq(processingQueue.websiteId, scope.websiteId) : undefined,
    scope.scanId ? eq(processingQueue.scanId, scope.scanId) : undefined,
  );
  const [row] = await db
    .select({
      remaining: sql<number>`count(*) filter (where ${processingQueue.status} in ('pending','processing'))::int`,
      due: sql<number>`count(*) filter (where ${processingQueue.status} = 'pending' and ${processingQueue.scheduledFor} <= now() and ${processingQueue.attempts} < ${processingQueue.maxAttempts})::int`,
    })
    .from(processingQueue)
    .where(scopeCond);
  return { remaining: row?.remaining ?? 0, due: row?.due ?? 0 };
}

/** Recomputes total/processed/failed/status of scans from their queue items. */
export async function refreshScanProgress(scanIds: string[]): Promise<void> {
  for (const scanId of scanIds) {
    const rows = await db
      .select({ status: processingQueue.status, n: sql<number>`count(*)::int` })
      .from(processingQueue)
      .where(eq(processingQueue.scanId, scanId))
      .groupBy(processingQueue.status);
    const by = Object.fromEntries(rows.map((r) => [r.status, r.n])) as Record<string, number>;
    const total = rows.reduce((a, r) => a + r.n, 0);
    const failed = by.failed ?? 0;
    const active = (by.pending ?? 0) + (by.processing ?? 0);
    await db
      .update(scans)
      .set({
        total,
        processed: (by.completed ?? 0) + failed,
        issues: failed,
        status: active === 0 ? "Completed" : "Running",
        completedAt: active === 0 ? new Date() : null,
      })
      .where(eq(scans.id, scanId));
  }
}

/** Writes today's indexed / not-indexed / error / unknown snapshot used by the trend charts. */
export async function snapshotSiteCounts(siteIds?: string[]): Promise<void> {
  const rows = await db
    .select({
      websiteId: urls.websiteId,
      indexed: sql<number>`count(*) filter (where ${urls.status} = 'indexed')::int`,
      notIndexed: sql<number>`count(*) filter (where ${urls.status} in ('notIndexed','crawled','discovered'))::int`,
      excluded: sql<number>`count(*) filter (where ${urls.status} = 'excluded')::int`,
      error: sql<number>`count(*) filter (where ${urls.status} = 'error')::int`,
      unknown: sql<number>`count(*) filter (where ${urls.status} = 'unknown')::int`,
      seoIssues: sql<number>`count(*) filter (where ${urls.seoBlocking})::int`,
    })
    .from(urls)
    .where(siteIds && siteIds.length > 0 ? inArray(urls.websiteId, siteIds) : undefined)
    .groupBy(urls.websiteId);

  const date = today();
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    await db
      .insert(dailyStats)
      .values(
        chunk.map((r) => ({
          websiteId: r.websiteId,
          date,
          indexedCount: r.indexed,
          notIndexedCount: r.notIndexed,
          excludedCount: r.excluded,
          errorCount: r.error,
          unknownCount: r.unknown,
          seoIssueCount: r.seoIssues,
        })),
      )
      .onConflictDoUpdate({
        target: [dailyStats.websiteId, dailyStats.date],
        set: {
          indexedCount: sql`excluded.indexed_count`,
          notIndexedCount: sql`excluded.not_indexed_count`,
          excludedCount: sql`excluded.excluded_count`,
          errorCount: sql`excluded.error_count`,
          unknownCount: sql`excluded.unknown_count`,
          seoIssueCount: sql`excluded.seo_issue_count`,
        },
      });
  }
}

interface Failure {
  item: QueueItem;
  message: string;
  retry: boolean;
  quota?: boolean;
}

export async function processQueueBatch(params: {
  websiteId?: string;
  scanId?: string;
  batchSize?: number;
}): Promise<BatchResult> {
  const batchSize = Math.min(50, Math.max(1, params.batchSize ?? 10));
  await reapStaleItems();

  // ---- Atomic claim: concurrent workers (cron + manual) never receive the same row ----
  const candidates = db
    .select({ id: processingQueue.id })
    .from(processingQueue)
    .where(
      and(
        eq(processingQueue.status, "pending"),
        lt(processingQueue.attempts, processingQueue.maxAttempts),
        lte(processingQueue.scheduledFor, new Date()),
        params.websiteId ? eq(processingQueue.websiteId, params.websiteId) : undefined,
        params.scanId ? eq(processingQueue.scanId, params.scanId) : undefined,
      ),
    )
    .orderBy(asc(processingQueue.scheduledFor), asc(processingQueue.id))
    .limit(batchSize)
    .for("update", { skipLocked: true });

  const claimed = await db
    .update(processingQueue)
    .set({ status: "processing", attempts: sql`${processingQueue.attempts} + 1`, startedAt: new Date() })
    .where(and(eq(processingQueue.status, "pending"), inArray(processingQueue.id, candidates)))
    .returning();

  if (claimed.length === 0) {
    const q = await countQueue(params);
    return { claimed: 0, processed: 0, succeeded: 0, failed: 0, deferred: 0, quotaReached: false, ...q };
  }

  const siteIds = [...new Set(claimed.map((i) => i.websiteId))];
  const [siteRows, urlRows, statRows] = await Promise.all([
    db
      .select({ site: websites, dailyLimit: userSettings.dailyLimit })
      .from(websites)
      .leftJoin(userSettings, eq(userSettings.userId, websites.userId))
      .where(inArray(websites.id, siteIds)),
    db.select().from(urls).where(inArray(urls.id, claimed.map((i) => i.urlId))),
    db
      .select()
      .from(dailyStats)
      .where(and(inArray(dailyStats.websiteId, siteIds), eq(dailyStats.date, today()))),
  ]);
  const siteMap = new Map(siteRows.map((r) => [r.site.id, { ...r.site, dailyLimit: Math.min(2000, r.dailyLimit ?? 200) }]));
  const urlMap = new Map(urlRows.map((u) => [u.id, u]));
  // processedCount = URL Inspection API calls today (this is what Google's quota applies to)
  const inspectedToday = new Map(statRows.map((s) => [s.websiteId, s.processedCount]));

  const completed: number[] = [];
  const deferredIds: number[] = [];
  const failures: Failure[] = [];
  const historyRows: (typeof submissionHistory.$inferInsert)[] = [];
  const inspectedNow = new Map<string, number>();
  let quotaReached = false;

  const fail = (item: QueueItem, message: string, retry = true, quota = false) =>
    failures.push({ item, message, retry: retry && item.attempts < item.maxAttempts, quota });

  // Items whose site/url vanished
  const live = claimed.filter((item) => {
    if (!siteMap.has(item.websiteId) || !urlMap.has(item.urlId)) {
      fail(item, "Website or URL not found", false);
      return false;
    }
    return true;
  });

  // robots.txt is fetched once per origin per batch and shared by every audit in it
  const robotsCache = new Map<string, Promise<RobotsLookup>>();
  const robotsFor = (url: string) => {
    const origin = new URL(url).origin;
    if (!robotsCache.has(origin)) robotsCache.set(origin, fetchRobots(origin));
    return robotsCache.get(origin)!;
  };
  const auditedSites = new Set<string>();
  const PREFLIGHT_MAX_AGE_MS = 24 * 3600_000;

  const audit = async (websiteId: string, urlRow: { id: number; url: string }) => {
    const result = await runSeoHealthCheck(urlRow.url, { robots: await robotsFor(urlRow.url) });
    await saveAudit(urlRow.id, result);
    auditedSites.add(websiteId);
    historyRows.push({
      websiteId,
      urlId: urlRow.id,
      url: urlRow.url,
      provider: "seo_audit",
      status: "success",
      responseCode: result.httpStatus,
      details: { issues: result.seoIssues.map((i) => i.code) },
    });
    return result;
  };

  // ---- gsc_inspect (sequential, quota-aware, SEO pre-check first) ----
  for (const item of live.filter((i) => i.action === "gsc_inspect")) {
    const site = siteMap.get(item.websiteId)!;
    const urlRow = urlMap.get(item.urlId)!;
    const used = (inspectedToday.get(site.id) ?? 0) + (inspectedNow.get(site.id) ?? 0);
    if (quotaReached || used >= site.dailyLimit) {
      deferredIds.push(item.id);
      if (used >= site.dailyLimit) quotaReached = true;
      continue;
    }

    // Pre-indexing checks (robots.txt, status, redirects, meta robots, canonical...). They never block the
    // inspection: Google's own verdict is what we want, and any problem found is flagged on the URL.
    if (!urlRow.auditedAt || Date.now() - urlRow.auditedAt.getTime() > PREFLIGHT_MAX_AGE_MS) {
      try {
        await audit(site.id, urlRow);
      } catch (err) {
        console.error("[queue] pre-check failed:", urlRow.url, err instanceof Error ? err.message : err);
      }
    }

    try {
      const property = site.gscProperty || `sc-domain:${site.domain}`;
      const gsc = await inspectUrlWithGsc(site.userId, urlRow.url, property);
      await recordInspection({ websiteId: site.id, urlId: urlRow.id, url: urlRow.url, gsc });
      completed.push(item.id);
      inspectedNow.set(site.id, (inspectedNow.get(site.id) ?? 0) + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Inspection failed";
      historyRows.push({
        websiteId: site.id,
        urlId: urlRow.id,
        url: urlRow.url,
        provider: "gsc_inspect",
        status: "failed",
        responseCode: err instanceof GscQuotaError ? 429 : 500,
        responseBody: msg.slice(0, 500),
      });
      if (err instanceof GscQuotaError) {
        quotaReached = true;
        deferredIds.push(item.id);
      } else {
        // auth / permission problems cannot be fixed by retrying
        fail(item, msg, !(err instanceof GscAuthError || err instanceof GscPermissionError));
      }
    }
  }

  // ---- seo_audit (outbound fetches, 5 at a time) ----
  const audits = live.filter((i) => i.action === "seo_audit");
  for (let i = 0; i < audits.length; i += 5) {
    await Promise.all(
      audits.slice(i, i + 5).map(async (item) => {
        const urlRow = urlMap.get(item.urlId)!;
        try {
          await audit(item.websiteId, urlRow);
          completed.push(item.id);
        } catch (err) {
          fail(item, err instanceof Error ? err.message : "SEO audit failed");
        }
      }),
    );
  }
  // duplicate content/title + sitemap-inclusion flags depend on the other URLs of the site
  if (auditedSites.size > 0) await flagDuplicates([...auditedSites]);

  // ---- indexing_api (OPTIONAL, off by default: Google supports it officially only for JobPosting / livestream pages) ----
  const indexingItems = live.filter((i) => i.action === "indexing_api");
  if (indexingItems.length > 0) {
    if (!indexingApiEnabled()) {
      indexingItems.forEach((item) => fail(item, "The Google Indexing API is disabled on this server (INDEXING_API_ENABLED).", false));
    } else {
      const startOfDay = new Date();
      startOfDay.setUTCHours(0, 0, 0, 0);
      // the daily quota belongs to the Google Cloud project, so it is counted across all websites and users
      const [{ n }] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(submissionHistory)
        .where(
          and(
            eq(submissionHistory.provider, "indexing_api"),
            gte(submissionHistory.createdAt, startOfDay),
            sql`${submissionHistory.responseCode} is distinct from 429 and ${submissionHistory.responseCode} is distinct from 403`,
          ),
        );
      let used = n;
      const cap = indexingApiDailyLimit();
      let stopMessage: string | null = null;
      let quotaHit = false;

      for (const item of indexingItems) {
        if (stopMessage) {
          fail(item, stopMessage, false);
          continue;
        }
        if (quotaHit || used >= cap) {
          deferredIds.push(item.id);
          quotaReached = true;
          continue;
        }
        const urlRow = urlMap.get(item.urlId)!;
        try {
          const r = await publishUrl(urlRow.url);
          used++;
          completed.push(item.id);
          historyRows.push({
            websiteId: item.websiteId, urlId: urlRow.id, url: urlRow.url, provider: "indexing_api",
            status: "success", responseCode: 200, details: { notifyTime: r.notifyTime, type: "URL_UPDATED" },
          });
          await new Promise((resolve) => setTimeout(resolve, 150)); // stay far below 600 requests/minute
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Indexing API request failed";
          if (err instanceof IndexingQuotaError) {
            quotaHit = true;
            quotaReached = true;
            deferredIds.push(item.id);
            historyRows.push({ websiteId: item.websiteId, urlId: urlRow.id, url: urlRow.url, provider: "indexing_api", status: "failed", responseCode: 429, responseBody: msg.slice(0, 500) });
          } else if (err instanceof IndexingPermissionError) {
            stopMessage = msg; // retrying cannot fix a missing Owner permission: stop the whole run
            fail(item, msg, false);
            historyRows.push({ websiteId: item.websiteId, urlId: urlRow.id, url: urlRow.url, provider: "indexing_api", status: "failed", responseCode: 403, responseBody: msg.slice(0, 500) });
          } else {
            used++;
            fail(item, msg);
            historyRows.push({ websiteId: item.websiteId, urlId: urlRow.id, url: urlRow.url, provider: "indexing_api", status: "failed", responseCode: 500, responseBody: msg.slice(0, 500) });
          }
        }
      }
    }
  }

  // ---- indexnow_submit (ONE request per site for the whole batch) ----
  const bySite = new Map<string, QueueItem[]>();
  for (const item of live.filter((i) => i.action === "indexnow_submit")) {
    bySite.set(item.websiteId, [...(bySite.get(item.websiteId) ?? []), item]);
  }
  for (const [siteId, items] of bySite) {
    const site = siteMap.get(siteId)!;
    const res = await submitToIndexNow({
      websiteId: site.id,
      domain: site.domain,
      key: site.indexnowKey,
      urls: items.map((i) => ({ id: i.urlId, url: urlMap.get(i.urlId)!.url })),
    });
    if (res.ok) completed.push(...items.map((i) => i.id));
    else items.forEach((i) => fail(i, res.message));
  }

  // ---- persist outcomes in as few round trips as possible ----
  const now = new Date();
  if (completed.length > 0) {
    await db
      .update(processingQueue)
      .set({ status: "completed", lastError: null, processedAt: now })
      .where(inArray(processingQueue.id, completed));
  }
  if (deferredIds.length > 0) {
    await db
      .update(processingQueue)
      .set({
        status: "pending",
        attempts: sql`greatest(${processingQueue.attempts} - 1, 0)`,
        scheduledFor: startOfNextUtcDay(),
        startedAt: null,
      })
      .where(inArray(processingQueue.id, deferredIds));
  }
  for (const f of failures) {
    await db
      .update(processingQueue)
      .set(
        f.retry
          ? {
              status: "pending",
              lastError: f.message.slice(0, 500),
              scheduledFor: new Date(Date.now() + f.item.attempts * 5 * 60_000),
              startedAt: null,
            }
          : { status: "failed", lastError: f.message.slice(0, 500), processedAt: now },
      )
      .where(eq(processingQueue.id, f.item.id));
  }
  if (historyRows.length > 0) await db.insert(submissionHistory).values(historyRows);

  for (const [siteId, n] of inspectedNow) {
    await db
      .insert(dailyStats)
      .values({ websiteId: siteId, date: today(), processedCount: n })
      .onConflictDoUpdate({
        target: [dailyStats.websiteId, dailyStats.date],
        set: { processedCount: sql`${dailyStats.processedCount} + ${n}` },
      });
  }

  await db.update(websites).set({ lastScanAt: now }).where(inArray(websites.id, siteIds));
  await snapshotSiteCounts(siteIds);
  const scanIds = [...new Set(claimed.map((i) => i.scanId).filter((s): s is string => !!s))];
  if (scanIds.length > 0) await refreshScanProgress(scanIds);

  const q = await countQueue(params);
  const finalFailed = failures.filter((f) => !f.retry).length;
  return {
    claimed: claimed.length,
    processed: completed.length + finalFailed,
    succeeded: completed.length,
    failed: finalFailed,
    deferred: deferredIds.length,
    quotaReached,
    ...q,
  };
}
