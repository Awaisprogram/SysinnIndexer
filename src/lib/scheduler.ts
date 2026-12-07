import { and, eq, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { rateLimits, urls } from "@/db/schema";
import { normalizeUrlKey } from "./url-utils";

/**
 * Cron step 1: queue URLs that are due for re-inspection.
 * - only users who connected Google Search Console
 * - honours each user's `frequency` (Manual only / Daily / Weekly / Monthly)
 * - never queues more than the user's remaining daily quota per website
 * - skips URLs that already have a pending/processing inspection
 * Highest priority and never-checked URLs go first.
 */
export async function enqueueDueUrls(): Promise<void> {
  const date = new Date().toISOString().slice(0, 10);
  await db.execute(sql`
    INSERT INTO processing_queue (website_id, url_id, url, action, status)
    SELECT ranked.website_id, ranked.id, ranked.url, 'gsc_inspect', 'pending'
    FROM (
      SELECT u.website_id, u.id, u.url,
        ROW_NUMBER() OVER (
          PARTITION BY u.website_id
          ORDER BY CASE u.priority WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END,
                   u.last_checked_at NULLS FIRST, u.id
        ) AS rn,
        GREATEST(0, LEAST(2000, COALESCE(s.daily_limit, 200)) - COALESCE(ds.processed_count, 0)) AS budget
      FROM urls u
      JOIN websites w ON w.id = u.website_id
      LEFT JOIN user_settings s ON s.user_id = w.user_id
      LEFT JOIN daily_stats ds ON ds.website_id = w.id AND ds.date = ${date}
      WHERE EXISTS (SELECT 1 FROM gsc_connections g WHERE g.user_id = w.user_id AND g.refresh_token_encrypted IS NOT NULL)
        AND COALESCE(s.frequency, 'Daily') <> 'Manual only'
        AND (
          u.last_checked_at IS NULL
          OR u.last_checked_at < NOW() - make_interval(hours => CASE COALESCE(s.frequency, 'Daily')
               WHEN 'Weekly' THEN 164 WHEN 'Monthly' THEN 716 ELSE 20 END)
        )
        AND NOT EXISTS (
          SELECT 1 FROM processing_queue q
          WHERE q.url_id = u.id AND q.action = 'gsc_inspect' AND q.status IN ('pending', 'processing')
        )
    ) ranked
    WHERE ranked.rn <= ranked.budget
    ON CONFLICT DO NOTHING
  `);
}

export async function cleanupRateLimits(): Promise<void> {
  await db.delete(rateLimits).where(lt(rateLimits.windowStart, new Date(Date.now() - 24 * 3600 * 1000)));
}

/**
 * URLs created before duplicate detection existed have no normalized_key. Fill them in small batches
 * (rows whose key is already taken by another URL of the same site are left empty: they are duplicates).
 */
export async function backfillNormalizedKeys(limit = 300): Promise<number> {
  const rows = await db
    .select({ id: urls.id, websiteId: urls.websiteId, url: urls.url })
    .from(urls)
    .where(isNull(urls.normalizedKey))
    .limit(limit);

  let filled = 0;
  for (const r of rows) {
    const key = normalizeUrlKey(r.url);
    if (!key) continue;
    const done = await db
      .update(urls)
      .set({ normalizedKey: key })
      .where(
        and(
          eq(urls.id, r.id),
          sql`not exists (select 1 from urls o where o.website_id = ${r.websiteId} and o.normalized_key = ${key})`,
        ),
      )
      .returning({ id: urls.id });
    filled += done.length;
  }
  return filled;
}
