import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { submissionHistory } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError, parseQuery } from "@/lib/http";
import { getOwnedSite } from "@/lib/sites";
import { historyQuerySchema } from "@/lib/validation";

/** Paged activity log: Google inspections, SEO checks, IndexNow submissions and sitemap submissions. */
export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const q = parseQuery(new URL(req.url).searchParams, historyQuerySchema);
    await getOwnedSite(user.id, q.websiteId);

    const where = and(
      eq(submissionHistory.websiteId, q.websiteId),
      q.provider !== "all" ? eq(submissionHistory.provider, q.provider) : undefined,
      q.status !== "all" ? eq(submissionHistory.status, q.status) : undefined,
    );
    const [items, [{ total }]] = await Promise.all([
      db
        .select({
          id: submissionHistory.id,
          urlId: submissionHistory.urlId,
          url: submissionHistory.url,
          provider: submissionHistory.provider,
          status: submissionHistory.status,
          responseCode: submissionHistory.responseCode,
          responseBody: submissionHistory.responseBody,
          details: submissionHistory.details,
          createdAt: submissionHistory.createdAt,
        })
        .from(submissionHistory)
        .where(where)
        .orderBy(desc(submissionHistory.createdAt), desc(submissionHistory.id))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize),
      db.select({ total: sql<number>`count(*)::int` }).from(submissionHistory).where(where),
    ]);

    return NextResponse.json({ items, total, page: q.page, pageSize: q.pageSize, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) });
  } catch (err) {
    return handleError(err, "Failed to load history");
  }
}
