import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { handleError, parseBody } from "@/lib/http";
import { verifyIndexNowKeyFile } from "@/lib/indexnow";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getOwnedSite } from "@/lib/sites";
import { websiteOnlySchema } from "@/lib/validation";

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const { websiteId } = await parseBody(req, websiteOnlySchema);
    await enforceRateLimit(`indexnow-verify:${user.id}`, 20, 60);
    const site = await getOwnedSite(user.id, websiteId);
    return NextResponse.json(await verifyIndexNowKeyFile(site.domain, site.indexnowKey));
  } catch (err) {
    return handleError(err, "Verification failed");
  }
}
