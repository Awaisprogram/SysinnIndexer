import { NextResponse } from "next/server";
import { and, eq, inArray, or } from "drizzle-orm";
import { db } from "@/db";
import { sitemaps, urls } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError, HttpError, parseBody } from "@/lib/http";
import { enqueueUrls } from "@/lib/queue-processor";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getOwnedSite } from "@/lib/sites";
import { normalizeUrlKey, sanitizeAndNormalizeUrl } from "@/lib/url-utils";
import { bulkDeleteSchema, bulkImportSchema, bulkUpdateSchema } from "@/lib/validation";

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseBody(req, bulkImportSchema);
    await enforceRateLimit(`bulk:${user.id}`, 30, 60);
    const site = await getOwnedSite(user.id, body.websiteId);

    if (body.sitemapId) {
      const [owned] = await db
        .select({ id: sitemaps.id })
        .from(sitemaps)
        .where(and(eq(sitemaps.id, body.sitemapId), eq(sitemaps.websiteId, site.id)))
        .limit(1);
      if (!owned) throw new HttpError(404, "Sitemap not found");
    }

    const input = [
      ...(body.rows ?? []).map((r) => ({ raw: r.url, category: r.category, priority: r.priority })),
      ...(body.urls ?? []).map((raw) => ({ raw, category: undefined, priority: undefined })),
    ];

    // 1. validate + de-duplicate inside the request
    const seen = new Map<string, string>(); // normalized key -> first input
    const candidates: (typeof urls.$inferInsert & { normalizedKey: string })[] = [];
    const invalid: { input: string; error: string }[] = [];
    const duplicates: { input: string; duplicateOf: string; where: "file" | "database" }[] = [];
    let duplicatesInInput = 0;

    for (const item of input) {
      const res = sanitizeAndNormalizeUrl(item.raw, site.domain);
      if (!res.valid || !res.url) {
        invalid.push({ input: item.raw.slice(0, 200), error: res.error || "Invalid URL" });
        continue;
      }
      const key = normalizeUrlKey(res.url);
      if (!key) {
        invalid.push({ input: item.raw.slice(0, 200), error: "Invalid URL format" });
        continue;
      }
      const first = seen.get(key);
      if (first !== undefined) {
        duplicatesInInput++;
        if (duplicates.length < 50) duplicates.push({ input: item.raw.slice(0, 200), duplicateOf: first, where: "file" });
        continue;
      }
      seen.set(key, res.url);
      candidates.push({
        websiteId: site.id,
        url: res.url,
        path: res.path || "/",
        normalizedKey: key,
        category: item.category || body.category,
        priority: item.priority ?? body.priority,
        sitemapId: body.sitemapId ?? null,
        status: "unknown",
      });
    }

    // 2. what is already in the database (exact URL or same normalized form)
    const existingKeys = new Map<string, string>();
    const CHECK = 1000;
    for (let i = 0; i < candidates.length; i += CHECK) {
      const chunk = candidates.slice(i, i + CHECK);
      const found = await db
        .select({ url: urls.url, key: urls.normalizedKey })
        .from(urls)
        .where(
          and(
            eq(urls.websiteId, site.id),
            or(inArray(urls.url, chunk.map((c) => c.url)), inArray(urls.normalizedKey, chunk.map((c) => c.normalizedKey))),
          ),
        );
      for (const f of found) {
        existingKeys.set(f.url, f.url);
        if (f.key) existingKeys.set(f.key, f.url);
      }
    }
    const fresh = candidates.filter((c) => {
      const dup = existingKeys.get(c.url) ?? existingKeys.get(c.normalizedKey);
      if (dup === undefined) return true;
      if (duplicates.length < 50) duplicates.push({ input: c.url, duplicateOf: dup, where: "database" });
      return false;
    });
    const duplicatesExisting = candidates.length - fresh.length;

    const report = {
      totalReceived: input.length,
      validUnique: candidates.length,
      invalidCount: invalid.length,
      invalid: invalid.slice(0, 50),
      duplicatesInInput,
      duplicatesExisting,
      duplicates,
      willInsert: fresh.length,
    };
    if (body.dryRun) return NextResponse.json({ ok: true, dryRun: true, ...report, inserted: 0 });

    // 3. insert (unique indexes make a concurrent duplicate harmless)
    const insertedIds: number[] = [];
    const CHUNK = 1000;
    for (let i = 0; i < fresh.length; i += CHUNK) {
      const result = await db
        .insert(urls)
        .values(fresh.slice(i, i + CHUNK))
        .onConflictDoNothing()
        .returning({ id: urls.id });
      insertedIds.push(...result.map((r) => r.id));
    }

    // 4. optionally queue for Google inspection
    let enqueued = 0;
    let enqueueNote: string | null = null;
    if (body.enqueue && insertedIds.length > 0) {
      if (!site.connected) {
        enqueueNote = "Not queued: link a Search Console property for this website first (Integrations).";
      } else {
        enqueued = (await enqueueUrls({ websiteId: site.id, action: "gsc_inspect", urlIds: insertedIds, limit: insertedIds.length })).enqueued;
      }
    }

    return NextResponse.json({
      ok: true,
      dryRun: false,
      ...report,
      inserted: insertedIds.length,
      duplicatesExisting: duplicatesExisting + (fresh.length - insertedIds.length),
      enqueued,
      enqueueNote,
    });
  } catch (err) {
    return handleError(err, "Bulk import failed");
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseBody(req, bulkUpdateSchema);
    await getOwnedSite(user.id, body.websiteId);

    const updated = await db
      .update(urls)
      .set({ ...(body.category ? { category: body.category } : {}), ...(body.priority ? { priority: body.priority } : {}) })
      .where(and(eq(urls.websiteId, body.websiteId), inArray(urls.id, body.urlIds)))
      .returning({ id: urls.id });
    return NextResponse.json({ ok: true, updated: updated.length });
  } catch (err) {
    return handleError(err, "Bulk update failed");
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseBody(req, bulkDeleteSchema);
    await getOwnedSite(user.id, body.websiteId);

    const deleted = await db
      .delete(urls)
      .where(and(eq(urls.websiteId, body.websiteId), inArray(urls.id, body.urlIds)))
      .returning({ id: urls.id });
    return NextResponse.json({ ok: true, deleted: deleted.length });
  } catch (err) {
    return handleError(err, "Bulk delete failed");
  }
}
