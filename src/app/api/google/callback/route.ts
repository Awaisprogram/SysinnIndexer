import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getAppUrl } from "@/lib/env";
import { exchangeCodeForTokens } from "@/lib/google";
import { consumeOAuthState } from "@/lib/oauth-state";

export async function GET(req: NextRequest) {
  const sp = new URL(req.url).searchParams;
  const base = getAppUrl();
  const to = (q: string) => NextResponse.redirect(`${base}/integrations?${q}`);

  const stateOk = await consumeOAuthState(sp.get("state"));
  if (sp.get("error")) return to("gsc_error=access_denied");
  if (!stateOk) return to("gsc_error=invalid_state");

  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(`${base}/login`);

  const code = sp.get("code");
  if (!code) return to("gsc_error=missing_code");

  try {
    await exchangeCodeForTokens(user.id, code);
    return to("gsc_connected=1");
  } catch (err) {
    console.error("[google] oauth callback failed:", err);
    return to("gsc_error=oauth_failed");
  }
}
