import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { websites } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { assertPropertyAllowed } from "@/lib/google";
import { handleError, HttpError, parseBody } from "@/lib/http";
import { updateWebsiteSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, context: Ctx) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const body = await parseBody(req, updateWebsiteSchema);

    if (body.gscProperty !== undefined) await assertPropertyAllowed(user.id, body.gscProperty);

    const patch = {
      ...(body.name ? { name: body.name } : {}),
      ...(body.platform ? { platform: body.platform } : {}),
      ...(body.gscProperty !== undefined ? { gscProperty: body.gscProperty, connected: Boolean(body.gscProperty) } : {}),
    };
    if (Object.keys(patch).length === 0) throw new HttpError(400, "Nothing to update");

    const [updated] = await db
      .update(websites)
      .set(patch)
      .where(and(eq(websites.id, id), eq(websites.userId, user.id)))
      .returning();
    if (!updated) throw new HttpError(404, "Website not found");
    return NextResponse.json({ website: updated });
  } catch (err) {
    return handleError(err, "Failed to update website");
  }
}

export async function DELETE(_req: Request, context: Ctx) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const deleted = await db
      .delete(websites)
      .where(and(eq(websites.id, id), eq(websites.userId, user.id)))
      .returning({ id: websites.id });
    if (deleted.length === 0) throw new HttpError(404, "Website not found");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err, "Failed to delete website");
  }
}
