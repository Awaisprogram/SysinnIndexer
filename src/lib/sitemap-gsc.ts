import { and, eq, isNotNull, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { sitemaps, sitemapSubmissions, submissionHistory, websites } from "@/db/schema";
import {
  getSitemapStatusFromGsc,
  GscAuthError,
  GscPermissionError,
  submitSitemapToGsc,
  type GscSitemapStatus,
} from "./google";
import { HttpError } from "./http";

type SitemapRow = typeof sitemaps.$inferSelect;
type SiteRow = typeof websites.$inferSelect;

type GscSitemapState = "not_submitted" | "submitted" | "pending" | "processed" | "warnings" | "errors" | "failed";

function stateFromGoogle(s: GscSitemapStatus): GscSitemapState {
  if (s.errors > 0) return "errors";
  if (s.warnings > 0) return "warnings";
  if (s.isPending) return "pending";
  if (s.lastDownloaded) return "processed";
  return "submitted";
}

const propertyOf = (site: SiteRow) => {
  if (!site.gscProperty) {
    throw new HttpError(400, "Pick a Search Console property for this website first (Integrations).");
  }
  return site.gscProperty;
};

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Unknown error");

/** Submits a sitemap to Google Search Console (sitemaps.submit) and records the attempt. */
export async function submitSitemap(site: SiteRow, sm: SitemapRow): Promise<{ ok: boolean; message: string }> {
  const property = propertyOf(site);
  try {
    await submitSitemapToGsc(site.userId, property, sm.url);
  } catch (err) {
    const message = errorText(err);
    await db.batch([
      db.update(sitemaps).set({ gscStatus: "failed", gscMessage: message.slice(0, 500), gscCheckedAt: new Date() }).where(eq(sitemaps.id, sm.id)),
      db.insert(sitemapSubmissions).values({
        sitemapId: sm.id, websiteId: site.id, action: "submit", status: "failed", property, message: message.slice(0, 500),
        httpStatus: err instanceof GscPermissionError ? 403 : null,
      }),
      db.insert(submissionHistory).values({
        websiteId: site.id, url: sm.url, provider: "sitemap_submit", status: "failed", responseBody: message.slice(0, 500),
      }),
    ]);
    if (err instanceof GscPermissionError || err instanceof GscAuthError) throw new HttpError(403, message);
    throw new HttpError(502, message);
  }

  await db.batch([
    db.update(sitemaps).set({ gscStatus: "submitted", gscSubmittedAt: new Date(), gscMessage: null, gscCheckedAt: new Date() }).where(eq(sitemaps.id, sm.id)),
    db.insert(sitemapSubmissions).values({ sitemapId: sm.id, websiteId: site.id, action: "submit", status: "success", property, httpStatus: 204 }),
    db.insert(submissionHistory).values({ websiteId: site.id, url: sm.url, provider: "sitemap_submit", status: "success", responseCode: 204 }),
  ]);

  // Best effort: pick up Google's first view of the sitemap right away.
  await refreshSitemapStatus(site, sm, { log: false }).catch(() => undefined);
  return {
    ok: true,
    message: "Sitemap submitted to Google Search Console. Google decides when to crawl it, and submission does not guarantee indexing.",
  };
}

/** Reads what Google currently reports for a submitted sitemap (sitemaps.get) and stores it. */
export async function refreshSitemapStatus(
  site: SiteRow,
  sm: SitemapRow,
  opts: { log?: boolean } = {},
): Promise<{ state: GscSitemapState; message: string }> {
  const property = propertyOf(site);
  let status: GscSitemapStatus | null;
  try {
    status = await getSitemapStatusFromGsc(site.userId, property, sm.url);
  } catch (err) {
    const message = errorText(err);
    await db.update(sitemaps).set({ gscMessage: message.slice(0, 500), gscCheckedAt: new Date() }).where(eq(sitemaps.id, sm.id));
    if (err instanceof GscPermissionError || err instanceof GscAuthError) throw new HttpError(403, message);
    throw new HttpError(502, message);
  }

  if (!status) {
    const message = "Google has no record of this sitemap yet. Submit it first.";
    await db.update(sitemaps).set({ gscStatus: "not_submitted", gscMessage: message, gscCheckedAt: new Date() }).where(eq(sitemaps.id, sm.id));
    return { state: "not_submitted", message };
  }

  const state = stateFromGoogle(status);
  await db
    .update(sitemaps)
    .set({
      gscStatus: state,
      gscSubmittedAt: status.lastSubmitted ? new Date(status.lastSubmitted) : sm.gscSubmittedAt,
      gscLastDownloaded: status.lastDownloaded ? new Date(status.lastDownloaded) : null,
      gscIsPending: status.isPending,
      gscWarnings: status.warnings,
      gscErrors: status.errors,
      gscMessage: null,
      gscCheckedAt: new Date(),
    })
    .where(eq(sitemaps.id, sm.id));

  if (opts.log !== false || state !== sm.gscStatus) {
    await db.insert(sitemapSubmissions).values({
      sitemapId: sm.id,
      websiteId: site.id,
      action: "status",
      status: "success",
      property,
      details: { state, ...status },
    });
  }
  return { state, message: `Google reports: ${state}` };
}

/** Cron helper: refresh Google's view of sitemaps that were submitted and not checked for ~a day. */
export async function refreshSubmittedSitemaps(limit = 40): Promise<number> {
  const stale = new Date(Date.now() - 20 * 3600_000);
  const rows = await db
    .select({ sm: sitemaps, site: websites })
    .from(sitemaps)
    .innerJoin(websites, eq(websites.id, sitemaps.websiteId))
    .where(and(isNotNull(sitemaps.gscSubmittedAt), or(isNull(sitemaps.gscCheckedAt), lt(sitemaps.gscCheckedAt, stale))))
    .limit(limit);

  let done = 0;
  for (const { sm, site } of rows) {
    try {
      await refreshSitemapStatus(site, sm, { log: false });
      done++;
    } catch (err) {
      console.error("[cron] sitemap status refresh failed:", sm.id, err instanceof Error ? err.message : err);
    }
  }
  return done;
}
