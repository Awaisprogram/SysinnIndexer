import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { burnPasswordCheck, setSessionCookie, signSession, verifyPassword } from "@/lib/auth";
import { getClientIp, handleError, parseBody } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";
import { loginSchema } from "@/lib/validation";

export async function POST(req: Request) {
  try {
    const { email: rawEmail, password } = await parseBody(req, loginSchema);
    const email = rawEmail.toLowerCase();

    await enforceRateLimit(`login:ip:${getClientIp(req)}`, 20, 15 * 60);
    await enforceRateLimit(`login:email:${email}`, 8, 15 * 60);

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user) {
      await burnPasswordCheck(password);
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }
    if (!(await verifyPassword(password, user.passwordHash))) {
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }

    await setSessionCookie(await signSession({ userId: user.id, email: user.email, role: user.role }));
    return NextResponse.json({ user: { id: user.id, email: user.email, name: user.name, role: user.role } });
  } catch (err) {
    return handleError(err, "Failed to log in");
  }
}
