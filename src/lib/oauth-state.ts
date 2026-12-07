import crypto from "crypto";
import { cookies } from "next/headers";

const COOKIE = "gsc_oauth_state";
const PATH = "/api/google";

/** CSRF protection for the Google OAuth round-trip: random nonce in a short-lived httpOnly cookie. */
export async function issueOAuthState(): Promise<string> {
  const state = crypto.randomBytes(32).toString("hex");
  (await cookies()).set(COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: PATH,
    maxAge: 600,
  });
  return state;
}

export async function consumeOAuthState(received: string | null): Promise<boolean> {
  const store = await cookies();
  const expected = store.get(COOKIE)?.value;
  store.set(COOKIE, "", { path: PATH, maxAge: 0 });
  if (!expected || !received || expected.length !== received.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received));
}
