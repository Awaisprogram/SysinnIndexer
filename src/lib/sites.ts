import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { websites } from "@/db/schema";
import { HttpError } from "./http";

/** Loads a website only if it belongs to `userId`; otherwise 404 (never reveals other users' sites). */
export async function getOwnedSite(userId: number, websiteId: string) {
  const [site] = await db
    .select()
    .from(websites)
    .where(and(eq(websites.id, websiteId), eq(websites.userId, userId)))
    .limit(1);
  if (!site) throw new HttpError(404, "Website not found");
  return site;
}
