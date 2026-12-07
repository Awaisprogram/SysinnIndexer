import { eq } from "drizzle-orm";
import { db } from "@/db";
import { submissionHistory, urlInspections, urls } from "@/db/schema";
import type { GscInspectionResult } from "./google";

/**
 * Stores one URL Inspection result everywhere it belongs, in a single atomic round trip:
 *  - latest state on the URL row (what the tables/dashboards read)
 *  - full result in url_inspections (history of what Google reported over time)
 *  - a line in submission_history (activity log)
 * Shared by the queue processor and the "inspect now" API so both behave identically.
 */
export async function recordInspection(params: {
  websiteId: string;
  urlId: number;
  url: string;
  gsc: GscInspectionResult;
}): Promise<void> {
  const { websiteId, urlId, url, gsc } = params;
  const now = new Date();
  await db.batch([
    db
      .update(urls)
      .set({
        status: gsc.status,
        coverageState: gsc.coverageState,
        indexingVerdict: gsc.indexingVerdict,
        lastCrawlTime: gsc.lastCrawlTime ? new Date(gsc.lastCrawlTime) : null,
        googleCanonical: gsc.googleCanonical,
        userDeclaredCanonical: gsc.userDeclaredCanonical,
        robotsTxtState: gsc.robotsTxtState,
        pageFetchState: gsc.pageFetchState,
        lastCheckedAt: now,
        ...(gsc.referringSitemaps.length > 0 ? { inSitemap: true } : {}),
      })
      .where(eq(urls.id, urlId)),
    db.insert(urlInspections).values({
      urlId,
      websiteId,
      url,
      status: gsc.status,
      verdict: gsc.indexingVerdict,
      coverageState: gsc.coverageState,
      indexingState: gsc.indexingState,
      robotsTxtState: gsc.robotsTxtState,
      pageFetchState: gsc.pageFetchState,
      crawledAs: gsc.crawledAs,
      lastCrawlTime: gsc.lastCrawlTime ? new Date(gsc.lastCrawlTime) : null,
      googleCanonical: gsc.googleCanonical,
      userDeclaredCanonical: gsc.userDeclaredCanonical,
      referringSitemaps: gsc.referringSitemaps,
    }),
    db.insert(submissionHistory).values({
      websiteId,
      urlId,
      url,
      provider: "gsc_inspect",
      status: "success",
      responseCode: 200,
      details: { coverageState: gsc.coverageState, indexingVerdict: gsc.indexingVerdict, status: gsc.status },
    }),
  ]);
}
