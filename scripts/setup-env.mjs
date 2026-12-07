#!/usr/bin/env node
/**
 * Creates/updates .env.local:
 *  - generates AUTH_SECRET, TOKEN_ENCRYPTION_KEY, CRON_SECRET when missing or placeholders
 *  - removes leftovers from the old FastAPI backend (NEXT_PUBLIC_API_URL ...)
 *  - warns if DATABASE_URL uses the Python-style "postgresql+asyncpg://" scheme
 * Existing DATABASE_URL / Google credentials are kept untouched.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";

const FILE = ".env.local";
if (!existsSync(FILE)) {
  if (!existsSync(".env.example")) throw new Error(".env.example not found");
  copyFileSync(".env.example", FILE);
  console.log("Created .env.local from .env.example");
}

const bad = /change-?me|replace-?me|your[-_]|example|xxxx/i;
const gen = () => randomBytes(32).toString("hex");
const lines = readFileSync(FILE, "utf8").split(/\r?\n/);
const out = [];
const seen = new Set();
const changed = [];

const wanted = {
  AUTH_SECRET: (v) => !v || v.length < 32 || bad.test(v),
  TOKEN_ENCRYPTION_KEY: (v) => !/^[0-9a-fA-F]{64}$/.test(v) || bad.test(v),
  CRON_SECRET: (v) => !v || v.length < 16 || bad.test(v),
};
const drop = new Set(["NEXT_PUBLIC_API_URL", "NEXT_PUBLIC_API_AUTH_KEY"]);

for (const line of lines) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (!m) { out.push(line); continue; }
  const [, key, rawVal] = m;
  const val = rawVal.replace(/^"(.*)"$/, "$1").trim();
  if (drop.has(key)) { changed.push(`removed ${key}`); continue; }
  seen.add(key);
  if (wanted[key] && wanted[key](val)) {
    out.push(`${key}="${gen()}"`);
    changed.push(`generated ${key}`);
  } else {
    out.push(line);
  }
  if (key === "DATABASE_URL" && /\+asyncpg/i.test(val)) {
    console.warn('WARNING: DATABASE_URL uses "postgresql+asyncpg://". Use "postgresql://" for Neon + Drizzle.');
  }
}
for (const key of Object.keys(wanted)) {
  if (!seen.has(key)) { out.push(`${key}="${gen()}"`); changed.push(`generated ${key}`); }
}
writeFileSync(FILE, out.join("\n").replace(/\n+$/, "\n"));
console.log(changed.length ? "Updated .env.local:\n - " + changed.join("\n - ") : ".env.local already has strong secrets.");
console.log("\nReminder: rotate the Neon password and Google client secret if they were ever shared or committed.");
