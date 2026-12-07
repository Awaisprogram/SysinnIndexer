import { NextResponse } from "next/server";
import { db } from "@/db";
import { sitemaps } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError, HttpError, parseBody } from "@/lib/http";
import { getOwnedSite } from "@/lib/sites";
import { sanitizeAndNormalizeUrl } from "@/lib/url-utils";
import { sitemapCreateSchema } from "@/lib/validation";

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseBody(req, sitemapCreateSchema);
    const site = await getOwnedSite(user.id, body.websiteId);

    const normalized = sanitizeAndNormalizeUrl(body.url, site.domain);
    if (!normalized.valid || !normalized.url) throw new HttpError(400, normalized.error || "Invalid sitemap URL");

    const [created] = await db
      .insert(sitemaps)
      .values({ websiteId: site.id, url: normalized.url, type: body.type, status: "Pending" })
      .onConflictDoNothing({ target: [sitemaps.websiteId, sitemaps.url] })
      .returning();
    if (!created) throw new HttpError(409, "That sitemap is already listed");

    return NextResponse.json({ sitemap: created }, { status: 201 });
  } catch (err) {
    return handleError(err, "Failed to add sitemap");
  }
}
