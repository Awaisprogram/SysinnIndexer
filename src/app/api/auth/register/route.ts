import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { userSettings, users } from "@/db/schema";
import { hashPassword, setSessionCookie, signSession } from "@/lib/auth";
import { isRegistrationAllowed } from "@/lib/env";
import { getClientIp, handleError, HttpError, parseBody } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";
import { registerSchema } from "@/lib/validation";

export async function POST(req: Request) {
  try {
    if (!isRegistrationAllowed()) throw new HttpError(403, "Registration is disabled");
    const body = await parseBody(req, registerSchema);
    await enforceRateLimit(`register:ip:${getClientIp(req)}`, 5, 60 * 60);

    const email = body.email.toLowerCase();
    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing) throw new HttpError(409, "An account with this email already exists");

    const [created] = await db
      .insert(users)
      .values({ email, name: body.name, passwordHash: await hashPassword(body.password), role: "user" })
      .onConflictDoNothing({ target: users.email })
      .returning({ id: users.id, email: users.email, name: users.name, role: users.role });
    if (!created) throw new HttpError(409, "An account with this email already exists");

    await db
      .insert(userSettings)
      .values({ userId: created.id, workspace: `${created.name}'s Workspace` })
      .onConflictDoNothing({ target: userSettings.userId });

    await setSessionCookie(await signSession({ userId: created.id, email: created.email, role: created.role }));
    return NextResponse.json({ user: created }, { status: 201 });
  } catch (err) {
    return handleError(err, "Failed to register");
  }
}
