import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { sitemaps, websites } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError, HttpError } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";
import { refreshSitemapStatus } from "@/lib/sitemap-gsc";

/** Reads what Google Search Console currently reports for this sitemap. */
export async function POST(_req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "Invalid sitemap id");
    await enforceRateLimit(`sitemap-status:${user.id}`, 60, 60);

    const [row] = await db
      .select({ sm: sitemaps, site: websites })
      .from(sitemaps)
      .innerJoin(websites, eq(websites.id, sitemaps.websiteId))
      .where(and(eq(sitemaps.id, id), eq(websites.userId, user.id)))
      .limit(1);
    if (!row) throw new HttpError(404, "Sitemap not found");

    return NextResponse.json({ ok: true, ...(await refreshSitemapStatus(row.site, row.sm)) });
  } catch (err) {
    return handleError(err, "Failed to read sitemap status");
  }
}
