import { sql } from "drizzle-orm";
import { db } from "@/db";
import { rateLimits } from "@/db/schema";
import { HttpError } from "./http";

/**
 * Fixed-window counter stored in Postgres (serverless-safe, no extra service).
 * Fails open on DB errors so an outage cannot lock everyone out.
 */
export async function enforceRateLimit(key: string, limit: number, windowSeconds: number): Promise<void> {
  const windowMs = windowSeconds * 1000;
  const now = Date.now();
  const bucket = new Date(Math.floor(now / windowMs) * windowMs);

  let count = 0;
  try {
    const [row] = await db
      .insert(rateLimits)
      .values({ key, windowStart: bucket, count: 1 })
      .onConflictDoUpdate({
        target: [rateLimits.key, rateLimits.windowStart],
        set: { count: sql`${rateLimits.count} + 1` },
      })
      .returning({ count: rateLimits.count });
    count = row?.count ?? 0;
  } catch (err) {
    console.error("[rate-limit] failed open:", err);
    return;
  }

  if (count > limit) {
    const retryAfter = Math.max(1, Math.ceil((bucket.getTime() + windowMs - now) / 1000));
    throw new HttpError(429, `Too many requests. Try again in ${retryAfter}s.`);
  }
}
