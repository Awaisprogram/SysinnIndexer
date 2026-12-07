import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";
import { getDatabaseUrl } from "@/lib/env";

// Fail fast: no silent localhost fallback.
const sql = neon(getDatabaseUrl());
export const db = drizzle(sql, { schema });
