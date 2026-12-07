import { NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { urls } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError, parseBody } from "@/lib/http";
import { submitToIndexNow, verifyIndexNowKeyFile } from "@/lib/indexnow";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getOwnedSite } from "@/lib/sites";
import { indexNowSubmitSchema } from "@/lib/validation";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await parseBody(req, indexNowSubmitSchema);
    await enforceRateLimit(`indexnow:${user.id}`, 30, 60 * 60);
    const site = await getOwnedSite(user.id, body.websiteId);

    // Do not notify search engines unless the key file is actually reachable.
    const check = await verifyIndexNowKeyFile(site.domain, site.indexnowKey);
    if (!check.verified) {
      return NextResponse.json(
        { ok: false, submitted: 0, failed: 0, message: `Key file not verified: ${check.error ?? "unknown error"} (${check.keyLocation})` },
        { status: 400 },
      );
    }

    const targetUrls = await db
      .select({ id: urls.id, url: urls.url })
      .from(urls)
      .where(and(eq(urls.websiteId, site.id), body.urlIds ? inArray(urls.id, body.urlIds) : undefined))
      .limit(body.urlIds ? body.urlIds.length : 10_000);

    const result = await submitToIndexNow({ websiteId: site.id, domain: site.domain, key: site.indexnowKey, urls: targetUrls });
    return NextResponse.json(result);
  } catch (err) {
    return handleError(err, "IndexNow submit failed");
  }
}
