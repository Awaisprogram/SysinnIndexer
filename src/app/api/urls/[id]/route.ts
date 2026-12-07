import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { submissionHistory, urls, websites } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError, HttpError } from "@/lib/http";

/** One URL (must belong to the caller) plus its latest inspection / audit / IndexNow history. */
export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "Invalid URL id");

    const [row] = await db
      .select({ url: urls })
      .from(urls)
      .innerJoin(websites, eq(websites.id, urls.websiteId))
      .where(and(eq(urls.id, id), eq(websites.userId, user.id)))
      .limit(1);
    if (!row) throw new HttpError(404, "URL not found");

    const history = await db
      .select({
        id: submissionHistory.id,
        provider: submissionHistory.provider,
        status: submissionHistory.status,
        responseCode: submissionHistory.responseCode,
        details: submissionHistory.details,
        createdAt: submissionHistory.createdAt,
      })
      .from(submissionHistory)
      .where(eq(submissionHistory.urlId, id))
      .orderBy(desc(submissionHistory.createdAt))
      .limit(10);

    return NextResponse.json({ url: row.url, history });
  } catch (err) {
    return handleError(err, "Failed to load URL");
  }
}
