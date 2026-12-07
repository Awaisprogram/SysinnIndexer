import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gt, ilike, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { urls } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError, parseQuery } from "@/lib/http";
import { getOwnedSite } from "@/lib/sites";
import { urlsQuerySchema } from "@/lib/validation";

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const sp = new URL(req.url).searchParams;
    // accept the legacy snake_case name too
    if (!sp.has("pageSize") && sp.has("page_size")) sp.set("pageSize", sp.get("page_size")!);
    const q = parseQuery(sp, urlsQuerySchema);
    await getOwnedSite(user.id, q.websiteId);

    const where = and(
      eq(urls.websiteId, q.websiteId),
      q.status !== "all" ? eq(urls.status, q.status) : undefined,
      q.category !== "all" ? eq(urls.category, q.category) : undefined,
      q.priority !== "all" ? eq(urls.priority, q.priority) : undefined,
      q.sitemapId === "none" ? isNull(urls.sitemapId) : q.sitemapId ? eq(urls.sitemapId, Number(q.sitemapId)) : undefined,
      q.inspected === "yes" ? isNotNull(urls.lastCheckedAt) : q.inspected === "no" ? isNull(urls.lastCheckedAt) : undefined,
      q.issue ? sql`${urls.seoIssues} @> ${JSON.stringify([{ code: q.issue }])}::jsonb` : undefined,
      q.seo === "any" ? gt(urls.seoIssueCount, 0) : q.seo === "blocking" ? eq(urls.seoBlocking, true) : undefined,
      q.q ? or(ilike(urls.url, `%${escapeLike(q.q)}%`), ilike(urls.path, `%${escapeLike(q.q)}%`)) : undefined,
    );

    const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(urls).where(where);
    const items = await db
      .select()
      .from(urls)
      .where(where)
      .orderBy(
        ...(q.sort === "checked"
          ? [sql`${urls.lastCheckedAt} desc nulls last`, desc(urls.id)]
          : q.sort === "crawled"
            ? [sql`${urls.lastCrawlTime} desc nulls last`, desc(urls.id)]
            : [desc(urls.createdAt), desc(urls.id)]),
      )
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);

    return NextResponse.json({
      items,
      total,
      page: q.page,
      pageSize: q.pageSize,
      totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
    });
  } catch (err) {
    return handleError(err, "Failed to list URLs");
  }
}
