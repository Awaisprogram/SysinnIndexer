import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { dailyStats, processingQueue, userSettings } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError, HttpError, parseBody, parseQuery } from "@/lib/http";
import { indexingApiEnabled } from "@/lib/indexing-api";
import { indexingApiUsage } from "@/lib/indexing-api-usage";
import { enqueueUrls } from "@/lib/queue-processor";
import { getOwnedSite } from "@/lib/sites";
import { enqueueSchema, queueListSchema } from "@/lib/validation";

/** Paged job list + counters + today's Google quota usage for the Processing Queue page. */
export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const q = parseQuery(new URL(req.url).searchParams, queueListSchema);
    await getOwnedSite(user.id, q.websiteId);

    const where = and(
      eq(processingQueue.websiteId, q.websiteId),
      q.status !== "all" ? eq(processingQueue.status, q.status) : undefined,
      q.action !== "all" ? eq(processingQueue.action, q.action) : undefined,
    );
    const today = new Date().toISOString().slice(0, 10);

    const [items, [{ total }], statusRows, [settings], [stat], indexingApi] = await Promise.all([
      db
        .select()
        .from(processingQueue)
        .where(where)
        .orderBy(desc(processingQueue.id))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize),
      db.select({ total: sql<number>`count(*)::int` }).from(processingQueue).where(where),
      db
        .select({
          status: processingQueue.status,
          n: sql<number>`count(*)::int`,
          due: sql<number>`count(*) filter (where ${processingQueue.scheduledFor} <= now())::int`,
        })
        .from(processingQueue)
        .where(eq(processingQueue.websiteId, q.websiteId))
        .groupBy(processingQueue.status),
      db.select({ dailyLimit: userSettings.dailyLimit, frequency: userSettings.frequency }).from(userSettings).where(eq(userSettings.userId, user.id)).limit(1),
      db
        .select({ used: dailyStats.processedCount })
        .from(dailyStats)
        .where(and(eq(dailyStats.websiteId, q.websiteId), eq(dailyStats.date, today)))
        .limit(1),
      indexingApiUsage(),
    ]);

    const by = Object.fromEntries(statusRows.map((r) => [r.status, r])) as Record<string, { n: number; due: number } | undefined>;
    const limit = Math.min(2000, settings?.dailyLimit ?? 200);
    const used = stat?.used ?? 0;

    return NextResponse.json({
      items,
      total,
      page: q.page,
      pageSize: q.pageSize,
      totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
      counts: {
        pending: by.pending?.n ?? 0,
        processing: by.processing?.n ?? 0,
        completed: by.completed?.n ?? 0,
        failed: by.failed?.n ?? 0,
        dueNow: by.pending?.due ?? 0,
      },
      quota: { limit, used, remaining: Math.max(0, limit - used), date: today },
      schedule: { frequency: settings?.frequency ?? "Daily" },
      indexingApi,
    });
  } catch (err) {
    return handleError(err, "Failed to load queue");
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseBody(req, enqueueSchema);
    await getOwnedSite(user.id, body.websiteId);
    if (body.action === "indexing_api" && !indexingApiEnabled()) {
      throw new HttpError(403, "The Google Indexing API is disabled on this server.");
    }

    const { enqueued, skipped } = await enqueueUrls({
      websiteId: body.websiteId,
      action: body.action,
      urlIds: body.urlIds,
      limit: body.urlIds ? body.urlIds.length : 1000,
    });
    return NextResponse.json({ ok: true, enqueued, skippedDuplicates: skipped });
  } catch (err) {
    return handleError(err, "Failed to enqueue URLs");
  }
}
