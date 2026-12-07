import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { handleError, parseQuery } from "@/lib/http";
import { getOwnedSite } from "@/lib/sites";
import { websiteOnlySchema } from "@/lib/validation";

/** Number of URLs affected by each pre-indexing issue code (aggregated in SQL). */
export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const { websiteId } = parseQuery(new URL(req.url).searchParams, websiteOnlySchema);
    const site = await getOwnedSite(user.id, websiteId);

    const result = await db.execute(sql`
      SELECT e->>'code' AS code, count(*)::int AS n
      FROM urls u CROSS JOIN LATERAL jsonb_array_elements(u.seo_issues) e
      WHERE u.website_id = ${site.id}
      GROUP BY 1`);
    const rows = ((result as unknown as { rows?: { code: string; n: number }[] }).rows ??
      (result as unknown as { code: string; n: number }[])) as { code: string; n: number }[];

    return NextResponse.json({ issues: rows.map((r) => ({ code: r.code, count: Number(r.n) })) });
  } catch (err) {
    return handleError(err, "Failed to load issues");
  }
}
