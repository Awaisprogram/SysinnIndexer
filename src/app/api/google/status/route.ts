import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { gscConnections } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError } from "@/lib/http";

export async function GET() {
  try {
    const user = await requireUser();
    const [conn] = await db
      .select({
        email: gscConnections.email,
        properties: gscConnections.properties,
        updatedAt: gscConnections.updatedAt,
        hasRefresh: gscConnections.refreshTokenEncrypted,
        scope: gscConnections.scope,
      })
      .from(gscConnections)
      .where(eq(gscConnections.userId, user.id))
      .limit(1);

    if (!conn) return NextResponse.json({ connected: false, needsReconnect: false, canSubmitSitemaps: false, email: null, properties: [] });
    return NextResponse.json({
      connected: Boolean(conn.hasRefresh),
      needsReconnect: !conn.hasRefresh,
      canSubmitSitemaps: Boolean(conn.hasRefresh) && (conn.scope ?? "").split(/\s+/).includes("https://www.googleapis.com/auth/webmasters"),
      email: conn.email,
      properties: conn.properties || [],
      updatedAt: conn.updatedAt,
    });
  } catch (err) {
    return handleError(err);
  }
}
