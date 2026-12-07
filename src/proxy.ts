import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { getAuthSecret } from "@/lib/env";

/**
 * Optimistic auth gate (Next.js 16 "proxy", formerly middleware): unauthenticated visitors never get
 * the app shell. The authoritative check is still done server-side in (app)/layout.tsx and in every API route.
 */
export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const token = req.cookies.get("indexpilot_session")?.value;

  let authed = false;
  if (token) {
    try {
      await jwtVerify(token, getAuthSecret(), { algorithms: ["HS256"], issuer: "indexpilot" });
      authed = true;
    } catch {
      authed = false;
    }
  }

  if (pathname === "/login") {
    return authed ? NextResponse.redirect(new URL("/overview", req.url)) : NextResponse.next();
  }
  if (!authed) return NextResponse.redirect(new URL("/login", req.url));
  return NextResponse.next();
}

export const config = {
  // Everything except API routes (they authenticate themselves), static assets and the favicon.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|icon.svg|robots.txt).*)"],
};
