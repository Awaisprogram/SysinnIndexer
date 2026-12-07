import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { userSettings, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { handleError, parseBody } from "@/lib/http";
import { settingsSchema } from "@/lib/validation";

export async function PUT(req: Request) {
  try {
    const user = await requireUser();
    const { name, ...rest } = await parseBody(req, settingsSchema);

    if (name) await db.update(users).set({ name }).where(eq(users.id, user.id));

    const patch = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
    await db
      .insert(userSettings)
      .values({ userId: user.id, ...patch })
      .onConflictDoUpdate({ target: userSettings.userId, set: { ...patch, updatedAt: new Date() } });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err, "Failed to save settings");
  }
}
