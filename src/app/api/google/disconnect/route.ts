import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { disconnectGoogle } from "@/lib/google";
import { handleError } from "@/lib/http";
import { db } from "@/db";
import { websites } from "@/db/schema";
import { eq } from "drizzle-orm";

export async function DELETE() {
  try {
    const user = await requireUser();
    await disconnectGoogle(user.id);
    await db.update(websites).set({ connected: false }).where(eq(websites.userId, user.id));
    return NextResponse.json({ ok: true, connected: false });
  } catch (err) {
    return handleError(err, "Failed to disconnect");
  }
}
