import { eq } from "drizzle-orm";
import { db } from "@/db";
import { gscConnections } from "@/db/schema";
import { decryptToken, encryptToken } from "./crypto";
import { getAppUrl } from "./env";
import { HttpError } from "./http";

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";
const GSC_SITES_ENDPOINT = "https://www.googleapis.com/webmasters/v3/sites";
const GSC_INSPECT_ENDPOINT = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";

/** Thrown for problems retrying cannot fix (not connected, revoked access). */
export class GscAuthError extends Error {}
/** Thrown on HTTP 429 from the URL Inspection API. */
export class GscQuotaError extends Error {}
/** Thrown when the OAuth grant (scope) or the user's property permission does not allow the call. */
export class GscPermissionError extends Error {}

const SCOPE_READONLY = "https://www.googleapis.com/auth/webmasters.readonly";
/** Full read/write access: required to submit sitemaps. */
export const SCOPE_WRITE = "https://www.googleapis.com/auth/webmasters";

function getOAuthConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || `${getAppUrl()}/api/google/callback`;
  if (!clientId || !clientSecret) {
    throw new HttpError(503, "Google OAuth is not configured on the server (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).");
  }
  return { clientId, clientSecret, redirectUri };
}

export function getGoogleAuthUrl(state: string, opts: { write?: boolean } = {}): string {
  const { clientId, redirectUri } = getOAuthConfig();
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    // Least privilege: read-only unless the user explicitly asks to submit sitemaps.
    scope: [opts.write ? SCOPE_WRITE : SCOPE_READONLY, "https://www.googleapis.com/auth/userinfo.email"].join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;
}

async function postForm(url: string, body: Record<string, string>) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

export async function exchangeCodeForTokens(userId: number, code: string) {
  const { clientId, clientSecret, redirectUri } = getOAuthConfig();
  const { res, data } = await postForm(GOOGLE_TOKEN_ENDPOINT, {
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  if (!res.ok) throw new Error(data.error_description || data.error || "Failed to exchange Google OAuth code");

  let email: string | null = null;
  if (data.access_token) {
    const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${data.access_token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (userRes.ok) email = (await userRes.json()).email || null;
  }

  const expiresAt = new Date(Date.now() + (data.expires_in || 3600) * 1000);
  const accessTokenEnc = data.access_token ? encryptToken(data.access_token) : null;
  const refreshTokenEnc = data.refresh_token ? encryptToken(data.refresh_token) : undefined;
  const grantedScope: string | null = typeof data.scope === "string" ? data.scope : null;

  const [existing] = await db.select().from(gscConnections).where(eq(gscConnections.userId, userId)).limit(1);
  if (existing) {
    await db
      .update(gscConnections)
      .set({
        email: email ?? existing.email,
        accessToken: accessTokenEnc,
        ...(refreshTokenEnc ? { refreshTokenEncrypted: refreshTokenEnc } : {}),
        scope: grantedScope,
        expiresAt,
        updatedAt: new Date(),
      })
      .where(eq(gscConnections.userId, userId));
  } else {
    await db.insert(gscConnections).values({
      userId,
      email,
      accessToken: accessTokenEnc,
      refreshTokenEncrypted: refreshTokenEnc ?? null,
      scope: grantedScope,
      expiresAt,
      properties: [],
    });
  }
  return fetchGscProperties(userId);
}

export async function getValidAccessToken(userId: number): Promise<string> {
  const [conn] = await db.select().from(gscConnections).where(eq(gscConnections.userId, userId)).limit(1);
  if (!conn) throw new GscAuthError("Google Search Console is not connected");

  if (conn.accessToken && conn.expiresAt && conn.expiresAt.getTime() > Date.now() + 60_000) {
    try {
      return decryptToken(conn.accessToken);
    } catch {
      /* fall through to refresh */
    }
  }
  if (!conn.refreshTokenEncrypted) {
    throw new GscAuthError("Google refresh token missing. Please reconnect your Google account.");
  }

  const { clientId, clientSecret } = getOAuthConfig();
  const { res, data } = await postForm(GOOGLE_TOKEN_ENDPOINT, {
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: decryptToken(conn.refreshTokenEncrypted),
    grant_type: "refresh_token",
  });

  if (!res.ok) {
    if (data.error === "invalid_grant") {
      // Access was revoked/expired: drop dead tokens so the UI shows a reconnect state.
      await db
        .update(gscConnections)
        .set({ accessToken: null, refreshTokenEncrypted: null, expiresAt: null, updatedAt: new Date() })
        .where(eq(gscConnections.userId, userId));
      throw new GscAuthError("Google access was revoked or expired. Please reconnect your Google account.");
    }
    throw new Error(data.error_description || "Failed to refresh Google access token");
  }

  await db
    .update(gscConnections)
    .set({
      accessToken: encryptToken(data.access_token),
      expiresAt: new Date(Date.now() + (data.expires_in || 3600) * 1000),
      updatedAt: new Date(),
    })
    .where(eq(gscConnections.userId, userId));
  return data.access_token;
}

export async function fetchGscProperties(userId: number) {
  const token = await getValidAccessToken(userId);
  const res = await fetch(GSC_SITES_ENDPOINT, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error?.message || "Failed to fetch Search Console properties");

  const properties: { siteUrl: string; permissionLevel: string }[] = (data.siteEntry || []).map(
    (e: { siteUrl: string; permissionLevel: string }) => ({ siteUrl: e.siteUrl, permissionLevel: e.permissionLevel }),
  );
  await db.update(gscConnections).set({ properties, updatedAt: new Date() }).where(eq(gscConnections.userId, userId));
  return properties;
}

/** A property can only be attached to a website if it belongs to the user's own Google account. */
export async function assertPropertyAllowed(userId: number, property: string): Promise<void> {
  if (!property) return;
  const [conn] = await db
    .select({ properties: gscConnections.properties })
    .from(gscConnections)
    .where(eq(gscConnections.userId, userId))
    .limit(1);
  if (!conn) throw new HttpError(400, "Connect your Google account first (Integrations)");
  if (!(conn.properties ?? []).some((p) => p.siteUrl === property)) {
    throw new HttpError(400, "That Search Console property is not available in your connected Google account");
  }
}

/** Best-effort revoke at Google, then delete the stored connection. */
export async function disconnectGoogle(userId: number): Promise<void> {
  const [conn] = await db.select().from(gscConnections).where(eq(gscConnections.userId, userId)).limit(1);
  if (conn) {
    try {
      const tokenEnc = conn.refreshTokenEncrypted || conn.accessToken;
      if (tokenEnc) {
        await postForm(GOOGLE_REVOKE_ENDPOINT, { token: decryptToken(tokenEnc) });
      }
    } catch (err) {
      console.error("[google] token revoke failed (continuing):", err);
    }
  }
  await db.delete(gscConnections).where(eq(gscConnections.userId, userId));
}

export type GscStatus = "indexed" | "notIndexed" | "crawled" | "discovered" | "excluded" | "error";

export interface GscInspectionResult {
  coverageState: string;
  indexingVerdict: string;
  indexingState: string | null;
  lastCrawlTime: string | null;
  googleCanonical: string | null;
  userDeclaredCanonical: string | null;
  robotsTxtState: string | null;
  pageFetchState: string | null;
  crawledAs: string | null;
  referringSitemaps: string[];
  status: GscStatus;
}

/**
 * Maps Search Console's coverage text to our buckets.
 *  indexed    = on Google
 *  crawled / discovered = "currently not indexed" reasons Google reports
 *  excluded   = intentionally or technically left out (noindex, robots.txt, duplicate/canonical, redirect)
 *  error      = server/404/soft-404/redirect errors, access blocked
 *  notIndexed = everything else (e.g. URL unknown to Google)
 */
export function mapCoverageToStatus(coverageState: string, verdict: string): GscStatus {
  const cov = coverageState.toLowerCase();
  if (verdict === "PASS") return "indexed";
  if (cov.includes("crawled")) return "crawled";
  if (cov.includes("discovered")) return "discovered";
  if (/server error|5xx|not found|404|soft 404|redirect error|forbidden|unauthorized|\b40[13]\b|\berror\b/.test(cov)) return "error";
  if (/excluded|noindex|robots\.txt|duplicate|alternate page|page with redirect|canonical/.test(cov)) return "excluded";
  if (/^(submitted and )?indexed/.test(cov) || cov.startsWith("indexed")) return "indexed";
  return "notIndexed";
}

export async function inspectUrlWithGsc(
  userId: number,
  inspectionUrl: string,
  siteUrl: string,
): Promise<GscInspectionResult> {
  const token = await getValidAccessToken(userId);
  const res = await fetch(GSC_INSPECT_ENDPOINT, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ inspectionUrl, siteUrl }),
    signal: AbortSignal.timeout(30_000),
  });

  if (res.status === 429) throw new GscQuotaError("Google Search Console URL Inspection quota exceeded.");
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 || res.status === 403) {
    throw new GscAuthError(data.error?.message || "Google rejected the request. Check property access or reconnect.");
  }
  if (!res.ok) throw new Error(data.error?.message || `GSC Inspection API error (${res.status})`);

  const idx = data.inspectionResult?.indexStatusResult || {};
  const coverageState: string = idx.coverageState || "Unknown";
  const verdict: string = idx.verdict || "VERDICT_UNSPECIFIED";
  return {
    coverageState,
    indexingVerdict: verdict,
    indexingState: idx.indexingState || null,
    lastCrawlTime: idx.lastCrawlTime || null,
    googleCanonical: idx.googleCanonical || null,
    userDeclaredCanonical: idx.userDeclaredCanonical || null,
    robotsTxtState: idx.robotsTxtState || null,
    pageFetchState: idx.pageFetchState || null,
    crawledAs: idx.crawledAs || null,
    referringSitemaps: Array.isArray(idx.sitemap) ? idx.sitemap.filter((x: unknown) => typeof x === "string") : [],
    status: mapCoverageToStatus(coverageState, verdict),
  };
}

// ---------------------------------------------------------------------------
// Sitemaps (Search Console API v3). Submitting requires the read/write scope.
// ---------------------------------------------------------------------------

export async function hasWriteScope(userId: number): Promise<boolean> {
  const [conn] = await db
    .select({ scope: gscConnections.scope })
    .from(gscConnections)
    .where(eq(gscConnections.userId, userId))
    .limit(1);
  return (conn?.scope ?? "").split(/\s+/).includes(SCOPE_WRITE);
}

const sitemapEndpoint = (property: string, sitemapUrl: string) =>
  `${GSC_SITES_ENDPOINT}/${encodeURIComponent(property)}/sitemaps/${encodeURIComponent(sitemapUrl)}`;

async function sitemapRequest(userId: number, method: "PUT" | "GET", property: string, sitemapUrl: string) {
  const token = await getValidAccessToken(userId);
  const res = await fetch(sitemapEndpoint(property, sitemapUrl), {
    method,
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

/** sitemaps.submit: tells Google where the sitemap is. This does NOT guarantee any URL gets indexed. */
export async function submitSitemapToGsc(userId: number, property: string, sitemapUrl: string): Promise<void> {
  if (!(await hasWriteScope(userId))) {
    throw new GscPermissionError("Sitemap submission needs write access to Search Console. Grant it in Integrations.");
  }
  const { res, data } = await sitemapRequest(userId, "PUT", property, sitemapUrl);
  if (res.ok) return;
  if (res.status === 403) {
    throw new GscPermissionError(
      data.error?.message || "Google denied the request. You need Owner or Full user permission on this property.",
    );
  }
  if (res.status === 404) throw new Error("Search Console property not found. Check the property in Integrations.");
  throw new Error(data.error?.message || `Sitemap submission failed (${res.status})`);
}

export interface GscSitemapStatus {
  lastSubmitted: string | null;
  lastDownloaded: string | null;
  isPending: boolean;
  isSitemapsIndex: boolean;
  warnings: number;
  errors: number;
  submittedUrls: number | null;
}

/** sitemaps.get: what Google knows about a submitted sitemap. Returns null when Google has no such sitemap. */
export async function getSitemapStatusFromGsc(
  userId: number,
  property: string,
  sitemapUrl: string,
): Promise<GscSitemapStatus | null> {
  const { res, data } = await sitemapRequest(userId, "GET", property, sitemapUrl);
  if (res.status === 404) return null;
  if (res.status === 403) throw new GscPermissionError(data.error?.message || "No permission to read this property.");
  if (!res.ok) throw new Error(data.error?.message || `Sitemap status failed (${res.status})`);
  const submitted = (data.contents ?? []).reduce(
    (n: number, c: { submitted?: string }) => n + (Number(c.submitted) || 0),
    0,
  );
  return {
    lastSubmitted: data.lastSubmitted || null,
    lastDownloaded: data.lastDownloaded || null,
    isPending: Boolean(data.isPending),
    isSitemapsIndex: Boolean(data.isSitemapsIndex),
    warnings: Number(data.warnings) || 0,
    errors: Number(data.errors) || 0,
    submittedUrls: data.contents ? submitted : null,
  };
}
