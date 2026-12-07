import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { fetchGscProperties, GscAuthError } from "@/lib/google";
import { handleError, HttpError } from "@/lib/http";

export async function POST() {
  try {
    const user = await requireUser();
    try {
      return NextResponse.json({ properties: await fetchGscProperties(user.id) });
    } catch (err) {
      if (err instanceof GscAuthError) throw new HttpError(400, err.message);
      throw err;
    }
  } catch (err) {
    return handleError(err, "Failed to refresh properties");
  }
}
