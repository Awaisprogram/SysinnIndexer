import { sql } from "drizzle-orm";
import { db } from "@/db";
import { dailyStats, submissionHistory } from "@/db/schema";
import { safeFetch } from "./safe-fetch";
import { belongsToDomain } from "./url-utils";

const cleanHost = (domain: string) => domain.replace(/^https?:\/\//i, "").replace(/\/+$/, "");

export async function verifyIndexNowKeyFile(
  domain: string,
  key: string,
): Promise<{ verified: boolean; keyLocation: string; status?: number; error?: string }> {
  const keyLocation = `https://${cleanHost(domain)}/${key}.txt`;
  try {
    const res = await safeFetch(keyLocation, { timeoutMs: 8000, maxRedirects: 3, maxBytes: 4096 });
    if (res.status < 200 || res.status >= 300) {
      return { verified: false, keyLocation, status: res.status, error: `HTTP ${res.status} when fetching the key file` };
    }
    if (res.text().trim() !== key) {
      return { verified: false, keyLocation, status: res.status, error: "Key file content does not match the expected key" };
    }
    return { verified: true, keyLocation, status: res.status };
  } catch (err) {
    return { verified: false, keyLocation, error: err instanceof Error ? err.message : "Network error" };
  }
}

export async function submitToIndexNow(params: {
  websiteId: string;
  domain: string;
  key: string;
  urls: { id?: number; url: string }[];
}) {
  const host = cleanHost(params.domain);
  const keyLocation = `https://${host}/${params.key}.txt`;
  // IndexNow only accepts URLs on the verified host.
  const targets = params.urls.filter((u) => belongsToDomain(u.url, host)).slice(0, 10_000);

  if (targets.length === 0) {
    return { ok: true, submitted: 0, failed: 0, status: 200, message: "No URLs to submit." };
  }

  let status = 0;
  let responseBody = "";
  let ok = false;
  try {
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host, key: params.key, keyLocation, urlList: targets.map((t) => t.url) }),
      signal: AbortSignal.timeout(15_000),
    });
    status = res.status;
    responseBody = await res.text().catch(() => "");
    ok = status === 200 || status === 202;
  } catch (err) {
    status = 500;
    responseBody = err instanceof Error ? err.message : "IndexNow request failed";
  }

  await db.insert(submissionHistory).values(
    targets.map((u) => ({
      websiteId: params.websiteId,
      urlId: u.id ?? null,
      url: u.url,
      provider: "indexnow",
      status: ok ? "success" : "failed",
      responseCode: status,
      responseBody: responseBody.slice(0, 500),
      details: { keyLocation, engine: "api.indexnow.org" },
    })),
  );

  const today = new Date().toISOString().slice(0, 10);
  const n = targets.length;
  await db
    .insert(dailyStats)
    .values({
      websiteId: params.websiteId,
      date: today,
      submittedCount: ok ? n : 0,
      failedCount: ok ? 0 : n,
    })
    .onConflictDoUpdate({
      target: [dailyStats.websiteId, dailyStats.date],
      set: {
        submittedCount: sql`${dailyStats.submittedCount} + ${ok ? n : 0}`,
        failedCount: sql`${dailyStats.failedCount} + ${ok ? 0 : n}`,
      },
    });

  return {
    ok,
    status,
    submitted: ok ? n : 0,
    failed: ok ? 0 : n,
    message: ok
      ? `Notified IndexNow about ${n} URL(s). IndexNow reaches Bing, Yandex and other participating engines. It does not notify Google.`
      : `IndexNow submission failed (HTTP ${status}): ${responseBody.slice(0, 200)}`,
  };
}
