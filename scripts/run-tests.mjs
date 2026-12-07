#!/usr/bin/env node
/**
 * Runs the pure-logic test suites in ./tests (no database, no network).
 * Each file is bundled with esbuild (already installed as a dependency of drizzle-kit) and executed with node.
 */
import { build } from "esbuild";
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const stub = resolve("tests/mocks/stub.cjs");
const files = readdirSync("tests").filter((f) => f.endsWith(".test.ts"));
let failed = 0;

for (const f of files) {
  const out = resolve(".next-tests", f.replace(/\.ts$/, ".cjs"));
  await build({
    entryPoints: [resolve("tests", f)],
    outfile: out,
    bundle: true,
    platform: "node",
    format: "cjs",
    logLevel: "error",
    alias: {
      "@/db": stub,
      "@/db/schema": stub,
      "drizzle-orm": stub,
      "next/server": stub,
      zod: stub,
    },
    plugins: [
      {
        // the SEO audit test replaces real network access with scripted responses
        name: "mock-safe-fetch",
        setup(b) {
          if (f.startsWith("seo-audit")) b.onResolve({ filter: /\/safe-fetch$/ }, () => ({ path: resolve("tests/mocks/safe-fetch.ts") }));
        },
      },
    ],
  });
  console.log(`\n== ${f}`);
  const r = spawnSync(process.execPath, [out], { stdio: "inherit" });
  if (r.status !== 0) failed++;
}
console.log(failed ? `\n${failed} suite(s) FAILED` : "\nAll suites passed");
process.exit(failed ? 1 : 0);
