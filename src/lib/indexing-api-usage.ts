import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { submissionHistory } from "@/db/schema";
import { indexingApiDailyLimit, indexingApiEnabled } from "./indexing-api";

/** Publish requests already sent today (UTC) by everything using the Google Cloud project. */
export async function indexingApiUsage() {
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(submissionHistory)
    .where(
      and(
        eq(submissionHistory.provider, "indexing_api"),
        gte(submissionHistory.createdAt, startOfDay),
        sql`${submissionHistory.responseCode} is distinct from 429 and ${submissionHistory.responseCode} is distinct from 403`,
      ),
    );
  const limit = indexingApiDailyLimit();
  return { enabled: indexingApiEnabled(), limit, used: n, remaining: Math.max(0, limit - n) };
}
