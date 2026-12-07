import crypto from "crypto";

/**
 * Google Indexing API (urlNotifications:publish) via a service account.
 *
 * IMPORTANT: Google supports this API officially only for pages with JobPosting or livestream
 * (BroadcastEvent) structured data. For any other page a 200 response only means Google received the
 * notification: it does NOT mean the page will be crawled or indexed, and Google may ignore it or restrict
 * the project. The feature is therefore OFF unless INDEXING_API_ENABLED=true.
 *
 * Default quota: 200 publish requests / day / Google Cloud project (shared by everything using that project),
 * 600 requests / minute.
 */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const PUBLISH_URL = "https://indexing.googleapis.com/v3/urlNotifications:publish";
const SCOPE = "https://www.googleapis.com/auth/indexing";

/** The service account is not an Owner of the Search Console property (or the API is not enabled). */
export class IndexingPermissionError extends Error {}
/** Daily or per-minute quota of the Google Cloud project is exhausted. */
export class IndexingQuotaError extends Error {}

export function indexingApiEnabled(): boolean {
  return process.env.INDEXING_API_ENABLED === "true" && Boolean(process.env.GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON?.trim());
}

/** Project-wide daily cap for publish requests (Google's default is 200). */
export function indexingApiDailyLimit(): number {
  const n = Number(process.env.INDEXING_API_DAILY_LIMIT);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 100_000) : 200;
}

interface ServiceAccount {
  client_email: string;
  private_key: string;
}

function readServiceAccount(): ServiceAccount {
  const raw = process.env.GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) throw new IndexingPermissionError("GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON is not configured.");
  try {
    const sa = JSON.parse(raw) as Partial<ServiceAccount>;
    if (!sa.client_email || !sa.private_key) throw new Error("missing fields");
    // keys pasted into env files often have literal "\n" sequences
    return { client_email: sa.client_email, private_key: sa.private_key.replace(/\\n/g, "\n") };
  } catch {
    // Deliberately no details: the value contains a private key.
    throw new IndexingPermissionError("GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON is not valid JSON for a service account key.");
  }
}

const b64url = (input: Buffer | string) => Buffer.from(input).toString("base64url");

/** Signed JWT assertion for the service-account OAuth flow (RS256). Exported for tests. */
export function buildAssertion(sa: ServiceAccount, nowSeconds = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat: nowSeconds, exp: nowSeconds + 3600 }),
  );
  const signature = crypto.createSign("RSA-SHA256").update(`${header}.${claims}`).sign(sa.private_key);
  return `${header}.${claims}.${b64url(signature)}`;
}

let cached: { token: string; expiresAt: number } | null = null;

/** Drops the cached access token (used by tests and after credential changes). */
export function resetIndexingTokenCache() {
  cached = null;
}

async function getAccessToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const sa = readServiceAccount();
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: buildAssertion(sa) }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new IndexingPermissionError(`Google rejected the service account (${data.error_description || data.error || res.status}).`);
  }
  cached = { token: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
  return cached.token;
}

export interface PublishResult {
  url: string;
  notifyTime: string | null;
}

/** Sends one URL_UPDATED notification. Throws IndexingPermissionError (403/401) or IndexingQuotaError (429). */
export async function publishUrl(url: string): Promise<PublishResult> {
  const token = await getAccessToken();
  const res = await fetch(PUBLISH_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ url, type: "URL_UPDATED" }),
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({}));

  if (res.status === 429) throw new IndexingQuotaError("Indexing API quota reached (200 requests/day per Google Cloud project by default).");
  if (res.status === 401 || res.status === 403) {
    throw new IndexingPermissionError(
      data.error?.message ||
        "Permission denied. Add the service account email as Owner of this property in Search Console and enable the Indexing API in the Google Cloud project.",
    );
  }
  if (!res.ok) throw new Error(data.error?.message || `Indexing API error (${res.status})`);

  return { url, notifyTime: data.urlNotificationMetadata?.latestUpdate?.notifyTime ?? null };
}
