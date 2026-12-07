import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { sitemaps, websites } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError, HttpError } from "@/lib/http";

/** Removes a sitemap from IndexPilot. Its URLs stay (they simply lose the sitemap tag). Nothing is changed at Google. */
export async function DELETE(_req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "Invalid sitemap id");

    const [row] = await db
      .select({ id: sitemaps.id })
      .from(sitemaps)
      .innerJoin(websites, eq(websites.id, sitemaps.websiteId))
      .where(and(eq(sitemaps.id, id), eq(websites.userId, user.id)))
      .limit(1);
    if (!row) throw new HttpError(404, "Sitemap not found");

    await db.delete(sitemaps).where(eq(sitemaps.id, id));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err, "Failed to remove sitemap");
  }
}
