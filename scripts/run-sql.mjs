#!/usr/bin/env node
/**
 * Applies a drizzle SQL file (statements separated by "--> statement-breakpoint") directly to DATABASE_URL.
 * Use it when your database was created earlier with `db:push` / another migration history and
 * `drizzle-kit migrate` would try to re-create existing tables:
 *
 *   npm run db:sql -- drizzle/0001_indexing_manager.sql
 *
 * 0001 is idempotent (IF NOT EXISTS everywhere), so running it twice is safe.
 */
import { readFileSync, existsSync } from "node:fs";
import { neon } from "@neondatabase/serverless";

if (existsSync(".env.local") && typeof process.loadEnvFile === "function") process.loadEnvFile(".env.local");

const file = process.argv[2];
if (!file) {
  console.error("Usage: npm run db:sql -- <file.sql>");
  process.exit(1);
}
const url = process.env.DATABASE_URL;
if (!url || !/^postgres(ql)?:\/\//i.test(url)) {
  console.error('DATABASE_URL is missing or does not start with "postgresql://".');
  process.exit(1);
}

const statements = readFileSync(file, "utf8")
  .split("--> statement-breakpoint")
  .map((s) => s.trim())
  .filter(Boolean);

const sql = neon(url);
let n = 0;
for (const stmt of statements) {
  try {
    await sql.query(stmt);
    n++;
    console.log(`ok   ${n}/${statements.length}  ${stmt.replace(/\s+/g, " ").slice(0, 90)}`);
  } catch (err) {
    console.error(`FAIL ${n + 1}/${statements.length}  ${stmt.replace(/\s+/g, " ").slice(0, 120)}\n${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
}
console.log(`Done: ${n} statements applied from ${file}`);
