import { NextResponse } from "next/server";
import { and, eq, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { dailyStats, urls, userSettings } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { GscAuthError, GscPermissionError, GscQuotaError, inspectUrlWithGsc } from "@/lib/google";
import { recordInspection } from "@/lib/inspection";
import { handleError, HttpError, parseBody } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getOwnedSite } from "@/lib/sites";
import { normalizeUrlKey, sanitizeAndNormalizeUrl } from "@/lib/url-utils";
import { inspectSchema } from "@/lib/validation";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseBody(req, inspectSchema);
    await enforceRateLimit(`inspect:${user.id}`, 60, 60);
    const site = await getOwnedSite(user.id, body.websiteId);

    const today = new Date().toISOString().slice(0, 10);
    const [settings] = await db.select({ dailyLimit: userSettings.dailyLimit }).from(userSettings).where(eq(userSettings.userId, user.id)).limit(1);
    const [stat] = await db
      .select({ n: dailyStats.processedCount })
      .from(dailyStats)
      .where(and(eq(dailyStats.websiteId, site.id), eq(dailyStats.date, today)))
      .limit(1);
    let budget = Math.min(2000, settings?.dailyLimit ?? 200) - (stat?.n ?? 0);
    if (budget <= 0) throw new HttpError(429, "Your daily inspection limit for this website has been reached.");

    const property = site.gscProperty || `sc-domain:${site.domain}`;
    const results: Record<string, unknown>[] = [];
    let done = 0;

    for (const rawUrl of [...new Set(body.urls)]) {
      const norm = sanitizeAndNormalizeUrl(rawUrl, site.domain);
      if (!norm.valid || !norm.url) {
        results.push({ url: rawUrl, ok: false, error: norm.error || "Invalid URL" });
        continue;
      }
      const urlStr = norm.url;
      if (budget <= 0) {
        results.push({ url: urlStr, ok: false, error: "Daily inspection limit reached" });
        continue;
      }
      try {
        // URLs typed into the inspector are added to the website if they are new
        const key = normalizeUrlKey(urlStr);
        let [row] = await db
          .select({ id: urls.id, url: urls.url })
          .from(urls)
          .where(and(eq(urls.websiteId, site.id), key ? or(eq(urls.url, urlStr), eq(urls.normalizedKey, key)) : eq(urls.url, urlStr)))
          .limit(1);
        if (!row) {
          [row] = await db
            .insert(urls)
            .values({ websiteId: site.id, url: urlStr, path: norm.path || "/", normalizedKey: key, category: "Inspection" })
            .onConflictDoNothing()
            .returning({ id: urls.id, url: urls.url });
        }
        if (!row) {
          results.push({ url: urlStr, ok: false, error: "Could not add the URL" });
          continue;
        }
        const gsc = await inspectUrlWithGsc(user.id, row.url, property);
        budget--;
        done++;
        await recordInspection({ websiteId: site.id, urlId: row.id, url: row.url, gsc });
        results.push({ url: row.url, urlId: row.id, ok: true, ...gsc });
      } catch (err) {
        if (err instanceof GscQuotaError) {
          results.push({ url: urlStr, ok: false, error: "Google quota exceeded. Try again later." });
          budget = 0;
        } else if (err instanceof GscAuthError || err instanceof GscPermissionError) {
          results.push({ url: urlStr, ok: false, error: err.message });
        } else {
          console.error("[inspect]", err);
          results.push({ url: urlStr, ok: false, error: "Inspection failed" });
        }
      }
    }

    if (done > 0) {
      await db
        .insert(dailyStats)
        .values({ websiteId: site.id, date: today, processedCount: done })
        .onConflictDoUpdate({
          target: [dailyStats.websiteId, dailyStats.date],
          set: { processedCount: sql`${dailyStats.processedCount} + ${done}` },
        });
    }
    return NextResponse.json({ results });
  } catch (err) {
    return handleError(err, "Inspection failed");
  }
}
