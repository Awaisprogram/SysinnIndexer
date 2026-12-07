import { NextResponse } from "next/server";
import { gunzipSync } from "node:zlib";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { sitemaps, urls, websites } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError, HttpError } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";
import { safeFetch } from "@/lib/safe-fetch";
import { belongsToDomain, normalizeUrlKey, sanitizeAndNormalizeUrl } from "@/lib/url-utils";

export const maxDuration = 120;

const MAX_URLS = 50_000;
const MAX_CHILD_SITEMAPS = 20;
const MAX_XML_BYTES = 20 * 1024 * 1024;

const decodeEntities = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");

function extractLocs(xml: string): string[] {
  const locs: string[] = [];
  const re = /<loc>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/loc>/gi;
  for (const m of xml.matchAll(re)) {
    const v = decodeEntities(m[1].trim());
    if (v) locs.push(v);
  }
  return locs;
}

async function fetchXml(url: string): Promise<{ xml: string; status: number }> {
  const res = await safeFetch(url, {
    timeoutMs: 20_000,
    maxRedirects: 3,
    maxBytes: MAX_XML_BYTES,
    headers: { "User-Agent": "IndexPilot-Sitemap-Bot/1.0", Accept: "application/xml,text/xml,*/*" },
  });
  if (res.status < 200 || res.status >= 300) return { xml: "", status: res.status };
  if (res.truncated) throw new Error("Sitemap is larger than 20 MB");
  const isGzip = res.body[0] === 0x1f && res.body[1] === 0x8b;
  const xml = isGzip ? gunzipSync(res.body, { maxOutputLength: 100 * 1024 * 1024 }).toString("utf8") : res.text();
  return { xml, status: res.status };
}

export async function POST(_req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const sitemapId = Number((await context.params).id);
    if (!Number.isInteger(sitemapId) || sitemapId <= 0) throw new HttpError(400, "Invalid sitemap id");
    await enforceRateLimit(`sitemap-fetch:${user.id}`, 30, 60);

    const [row] = await db
      .select({ sm: sitemaps, site: websites })
      .from(sitemaps)
      .innerJoin(websites, eq(websites.id, sitemaps.websiteId))
      .where(and(eq(sitemaps.id, sitemapId), eq(websites.userId, user.id)))
      .limit(1);
    if (!row) throw new HttpError(404, "Sitemap not found");
    const { sm, site } = row;

    let root: { xml: string; status: number };
    try {
      root = await fetchXml(sm.url);
    } catch (err) {
      await db.update(sitemaps).set({ status: "Error", lastFetchedAt: new Date() }).where(eq(sitemaps.id, sm.id));
      throw new HttpError(502, `Failed to fetch sitemap: ${err instanceof Error ? err.message : "network error"}`);
    }
    if (!root.xml) {
      await db.update(sitemaps).set({ status: `Error (${root.status})`, lastFetchedAt: new Date() }).where(eq(sitemaps.id, sm.id));
      throw new HttpError(502, `Failed to fetch sitemap: HTTP ${root.status}`);
    }

    let discovered: string[] = [];
    let childErrors = 0;
    if (/<sitemapindex/i.test(root.xml)) {
      const children = extractLocs(root.xml)
        .filter((c) => belongsToDomain(c, site.domain))
        .slice(0, MAX_CHILD_SITEMAPS);
      for (const child of children) {
        try {
          const { xml } = await fetchXml(child);
          if (xml) discovered.push(...extractLocs(xml));
          else childErrors++;
        } catch {
          childErrors++;
        }
        if (discovered.length >= MAX_URLS) break;
      }
    } else {
      discovered = extractLocs(root.xml);
    }

    const seen = new Set<string>();
    const rows: (typeof urls.$inferInsert)[] = [];
    let duplicatesInSitemap = 0;
    let foreign = 0;
    for (const raw of discovered) {
      const norm = sanitizeAndNormalizeUrl(raw, site.domain);
      if (!norm.valid || !norm.url) {
        foreign++;
        continue;
      }
      const key = normalizeUrlKey(norm.url);
      if (!key || seen.has(key)) {
        duplicatesInSitemap++;
        continue;
      }
      seen.add(key);
      rows.push({
        websiteId: site.id,
        url: norm.url,
        path: norm.path || "/",
        normalizedKey: key,
        category: "Sitemap",
        sitemapId: sm.id,
        inSitemap: true,
        status: "unknown",
      });
      if (rows.length >= MAX_URLS) break;
    }

    const [{ before }] = await db
      .select({ before: sql<number>`count(*)::int` })
      .from(urls)
      .where(eq(urls.websiteId, site.id));

    const CHUNK = 1000;
    for (let i = 0; i < rows.length; i += CHUNK) {
      let chunk = rows.slice(i, i + CHUNK);

      // A URL whose normalized form is already stored under a different spelling is a duplicate: skip it.
      const taken = await db
        .select({ url: urls.url, key: urls.normalizedKey })
        .from(urls)
        .where(and(eq(urls.websiteId, site.id), inArray(urls.normalizedKey, chunk.map((r) => r.normalizedKey as string))));
      const takenBy = new Map(taken.map((t) => [t.key, t.url]));
      chunk = chunk.filter((r) => {
        const owner = takenBy.get(r.normalizedKey as string);
        if (owner === undefined || owner === r.url) return true;
        duplicatesInSitemap++;
        return false;
      });
      if (chunk.length === 0) continue;

      await db
        .insert(urls)
        .values(chunk)
        // existing URLs keep their data; they just get marked as present in this sitemap
        .onConflictDoUpdate({
          target: [urls.websiteId, urls.url],
          set: { inSitemap: true, sitemapId: sql`coalesce(${urls.sitemapId}, ${sm.id})` },
        });
    }

    const [{ after }] = await db
      .select({ after: sql<number>`count(*)::int` })
      .from(urls)
      .where(eq(urls.websiteId, site.id));

    await db
      .update(sitemaps)
      .set({
        urlCount: rows.length,
        status: childErrors > 0 ? "Warnings" : "Synced",
        lastFetchedAt: new Date(),
      })
      .where(eq(sitemaps.id, sm.id));

    return NextResponse.json({
      ok: true,
      totalFound: rows.length,
      newUrls: after - before,
      ignoredForeign: foreign,
      duplicatesInSitemap,
      childErrors,
    });
  } catch (err) {
    return handleError(err, "Failed to fetch sitemap");
  }
}
