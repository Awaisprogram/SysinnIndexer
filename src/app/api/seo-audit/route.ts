import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { urls } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError, HttpError, parseBody, parseQuery } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";
import { flagDuplicates, saveAudit } from "@/lib/audit-store";
import { runSeoHealthCheck } from "@/lib/seo-audit";
import { getOwnedSite } from "@/lib/sites";
import { auditRunSchema, websiteOnlySchema } from "@/lib/validation";

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const { websiteId } = parseQuery(new URL(req.url).searchParams, websiteOnlySchema);
    await getOwnedSite(user.id, websiteId);
    const rows = await db.select().from(urls).where(eq(urls.websiteId, websiteId)).limit(1000);
    return NextResponse.json({ items: rows });
  } catch (err) {
    return handleError(err, "Failed to load SEO audit");
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const { websiteId, urlId } = await parseBody(req, auditRunSchema);
    await enforceRateLimit(`audit:${user.id}`, 60, 60);
    await getOwnedSite(user.id, websiteId);

    const [urlRow] = await db.select().from(urls).where(and(eq(urls.id, urlId), eq(urls.websiteId, websiteId))).limit(1);
    if (!urlRow) throw new HttpError(404, "URL not found");

    const audit = await runSeoHealthCheck(urlRow.url);
    await saveAudit(urlRow.id, audit);
    await flagDuplicates([websiteId]);
    return NextResponse.json({ ok: true, audit });
  } catch (err) {
    return handleError(err, "SEO audit failed");
  }
}
