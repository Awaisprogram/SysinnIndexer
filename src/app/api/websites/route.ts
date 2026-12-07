import { NextResponse } from "next/server";
import crypto from "crypto";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { websites } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError, HttpError, parseBody } from "@/lib/http";
import { normalizeDomain } from "@/lib/url-utils";
import { createWebsiteSchema } from "@/lib/validation";

const MAX_SITES_PER_USER = 50;

export async function GET() {
  try {
    const user = await requireUser();
    const rows = await db.select().from(websites).where(eq(websites.userId, user.id)).orderBy(desc(websites.createdAt));
    return NextResponse.json({ websites: rows });
  } catch (err) {
    return handleError(err, "Failed to list websites");
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseBody(req, createWebsiteSchema);

    const norm = normalizeDomain(body.domain);
    if (!norm.valid || !norm.domain) throw new HttpError(400, norm.error || "Invalid domain");

    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(websites)
      .where(eq(websites.userId, user.id));
    if (n >= MAX_SITES_PER_USER) throw new HttpError(400, `Limit of ${MAX_SITES_PER_USER} websites reached`);

    const [created] = await db
      .insert(websites)
      .values({
        id: `site_${crypto.randomBytes(6).toString("hex")}`,
        userId: user.id,
        name: body.name,
        domain: norm.domain,
        platform: body.platform,
        gscProperty: "",
        connected: false,
        indexnowKey: crypto.randomBytes(16).toString("hex"),
      })
      .onConflictDoNothing({ target: [websites.userId, websites.domain] })
      .returning();

    if (!created) throw new HttpError(409, "That website is already added");
    return NextResponse.json({ website: created }, { status: 201 });
  } catch (err) {
    return handleError(err, "Failed to create website");
  }
}
