import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getGoogleAuthUrl } from "@/lib/google";
import { handleError } from "@/lib/http";
import { issueOAuthState } from "@/lib/oauth-state";

export async function GET(req: Request) {
  try {
    await requireUser();
    const state = await issueOAuthState();
    // ?write=1 asks for the read/write scope, needed only to submit sitemaps to Google
    const write = new URL(req.url).searchParams.get("write") === "1";
    return NextResponse.json({ url: getGoogleAuthUrl(state, { write }) });
  } catch (err) {
    return handleError(err, "Failed to start Google sign-in");
  }
}
