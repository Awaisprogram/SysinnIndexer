import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { urls } from "@/db/schema";
import type { SeoAuditResult } from "./seo-audit";

/** Persists an audit result on the URL row (issues + denormalised counters used by dashboards). */
export async function saveAudit(urlId: number, audit: SeoAuditResult): Promise<void> {
  await db
    .update(urls)
    .set({
      httpStatus: audit.httpStatus,
      canonicalUrl: audit.canonicalUrl,
      robotsMeta: audit.robotsMeta,
      xRobotsTag: audit.xRobotsTag,
      hasNoindex: audit.hasNoindex,
      redirectTarget: audit.redirectTarget,
      redirectHops: audit.redirectHops,
      robotsAllowed: audit.robotsAllowed,
      title: audit.title,
      wordCount: audit.wordCount,
      contentHash: audit.contentHash,
      seoIssues: audit.seoIssues,
      seoIssueCount: audit.seoIssues.length,
      seoBlocking: audit.seoIssues.some((i) => i.blocking),
      auditedAt: new Date(),
    })
    .where(eq(urls.id, urlId));
}

/**
 * Re-computes the cross-URL flags for the given websites:
 *  - duplicate_content: identical visible-text hash on another URL of the site
 *  - duplicate_title:   identical <title> on another URL
 *  - not_in_sitemap:    audited URL missing from every fetched sitemap
 * Stale flags are removed first, so the result always reflects the current data.
 */
export async function flagDuplicates(websiteIds: string[]): Promise<void> {
  if (websiteIds.length === 0) return;
  const ids = sql.join(websiteIds.map((id) => sql`${id}`), sql`, `);

  await db.execute(sql`
    UPDATE urls SET seo_issues = COALESCE((
      SELECT jsonb_agg(e) FROM jsonb_array_elements(seo_issues) e
      WHERE e->>'code' NOT IN ('duplicate_content', 'duplicate_title', 'not_in_sitemap')
    ), '[]'::jsonb)
    WHERE website_id IN (${ids}) AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(seo_issues) e
      WHERE e->>'code' IN ('duplicate_content', 'duplicate_title', 'not_in_sitemap')
    )
  `);

  await db.execute(sql`
    UPDATE urls u SET seo_issues = u.seo_issues || jsonb_build_array(jsonb_build_object(
      'code', 'duplicate_content', 'severity', 'warning', 'blocking', false,
      'message', 'Identical visible text found on another URL of this site'))
    WHERE u.website_id IN (${ids}) AND u.content_hash IS NOT NULL
      AND EXISTS (SELECT 1 FROM urls o WHERE o.website_id = u.website_id AND o.content_hash = u.content_hash AND o.id <> u.id)
  `);

  await db.execute(sql`
    UPDATE urls u SET seo_issues = u.seo_issues || jsonb_build_array(jsonb_build_object(
      'code', 'duplicate_title', 'severity', 'info', 'blocking', false,
      'message', 'The same <title> is used on another URL of this site'))
    WHERE u.website_id IN (${ids}) AND u.title IS NOT NULL AND u.title <> ''
      AND EXISTS (SELECT 1 FROM urls o WHERE o.website_id = u.website_id AND o.title = u.title AND o.id <> u.id)
  `);

  await db.execute(sql`
    UPDATE urls u SET seo_issues = u.seo_issues || jsonb_build_array(jsonb_build_object(
      'code', 'not_in_sitemap', 'severity', 'info', 'blocking', false,
      'message', 'URL is not listed in any fetched sitemap'))
    WHERE u.website_id IN (${ids}) AND u.in_sitemap = false AND u.audited_at IS NOT NULL
      AND EXISTS (SELECT 1 FROM sitemaps s WHERE s.website_id = u.website_id AND s.url_count > 0)
  `);

  await db
    .update(urls)
    .set({ seoIssueCount: sql`jsonb_array_length(${urls.seoIssues})` })
    .where(inArray(urls.websiteId, websiteIds));
}
