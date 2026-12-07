import crypto from "crypto";
import {
  buildAssertion, indexingApiDailyLimit, indexingApiEnabled, IndexingPermissionError, IndexingQuotaError, publishUrl, resetIndexingTokenCache,
} from "../src/lib/indexing-api";

let pass = 0, fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log("FAIL", name, "\n  got ", JSON.stringify(got), "\n  want", JSON.stringify(want)); } };

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const sa = { client_email: "indexer@proj.iam.gserviceaccount.com", private_key: privateKey };
const setEnv = (o: Record<string, string | undefined>) => { for (const [k, v] of Object.entries(o)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };

// a scripted fake of Google's token + indexing endpoints
let calls: { url: string; body?: string; auth?: string }[] = [];
let publishStatus = 200;
let publishBody: unknown = { urlNotificationMetadata: { url: "x", latestUpdate: { url: "x", type: "URL_UPDATED", notifyTime: "2026-12-07T10:00:00Z" } } };
let tokenStatus = 200;
globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
  const url = String(input);
  calls.push({ url, body: init?.body ? String(init.body) : undefined, auth: (init?.headers as Record<string, string> | undefined)?.Authorization });
  if (url.includes("oauth2.googleapis.com/token")) {
    return new Response(JSON.stringify(tokenStatus === 200 ? { access_token: "tok-1", expires_in: 3600 } : { error: "invalid_grant", error_description: "bad key" }), { status: tokenStatus });
  }
  return new Response(JSON.stringify(publishBody), { status: publishStatus });
}) as typeof fetch;

(async () => {
  // ---- feature gating
  setEnv({ INDEXING_API_ENABLED: undefined, GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON: undefined });
  eq("disabled by default", indexingApiEnabled(), false);
  setEnv({ INDEXING_API_ENABLED: "true" });
  eq("flag without key", indexingApiEnabled(), false);
  setEnv({ GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON: JSON.stringify(sa) });
  eq("flag + key", indexingApiEnabled(), true);
  setEnv({ INDEXING_API_ENABLED: "yes" });
  eq("only 'true' enables", indexingApiEnabled(), false);
  setEnv({ INDEXING_API_ENABLED: "true" });
  eq("default limit", indexingApiDailyLimit(), 200);
  setEnv({ INDEXING_API_DAILY_LIMIT: "50" });
  eq("custom limit", indexingApiDailyLimit(), 50);
  setEnv({ INDEXING_API_DAILY_LIMIT: "abc" });
  eq("bad limit falls back", indexingApiDailyLimit(), 200);

  // ---- JWT assertion
  const jwt = buildAssertion(sa, 1_800_000_000);
  const [h, c, sig] = jwt.split(".");
  eq("jwt header", JSON.parse(Buffer.from(h, "base64url").toString()), { alg: "RS256", typ: "JWT" });
  const claims = JSON.parse(Buffer.from(c, "base64url").toString());
  eq("jwt iss", claims.iss, sa.client_email);
  eq("jwt scope", claims.scope, "https://www.googleapis.com/auth/indexing");
  eq("jwt aud", claims.aud, "https://oauth2.googleapis.com/token");
  eq("jwt ttl", claims.exp - claims.iat, 3600);
  eq("jwt signature valid", crypto.createVerify("RSA-SHA256").update(`${h}.${c}`).verify(publicKey, Buffer.from(sig, "base64url")), true);
  eq("jwt signature breaks on tamper", crypto.createVerify("RSA-SHA256").update(`${h}.${c}x`).verify(publicKey, Buffer.from(sig, "base64url")), false);

  // ---- publish: success + token reuse
  calls = [];
  const r1 = await publishUrl("https://example.com/loc/a");
  eq("publish ok", r1, { url: "https://example.com/loc/a", notifyTime: "2026-12-07T10:00:00Z" });
  await publishUrl("https://example.com/loc/b");
  eq("one token request for two publishes", calls.filter((x) => x.url.includes("/token")).length, 1);
  const pub = calls.filter((x) => x.url.includes("urlNotifications:publish"));
  eq("publish endpoint", pub[0].url, "https://indexing.googleapis.com/v3/urlNotifications:publish");
  eq("publish body", JSON.parse(pub[0].body!), { url: "https://example.com/loc/a", type: "URL_UPDATED" });
  eq("bearer token sent", pub[0].auth, "Bearer tok-1");
  const tokenCall = calls.find((x) => x.url.includes("/token"))!;
  eq("token grant type", new URLSearchParams(tokenCall.body).get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");

  // ---- error mapping
  publishStatus = 403; publishBody = { error: { message: "Permission denied. Failed to verify the URL ownership." } };
  let err: unknown; try { await publishUrl("https://example.com/x"); } catch (e) { err = e; }
  eq("403 -> permission error", err instanceof IndexingPermissionError, true);
  eq("403 message from Google", (err as Error).message, "Permission denied. Failed to verify the URL ownership.");
  publishStatus = 429; publishBody = { error: { message: "Quota exceeded" } };
  err = undefined; try { await publishUrl("https://example.com/x"); } catch (e) { err = e; }
  eq("429 -> quota error", err instanceof IndexingQuotaError, true);
  publishStatus = 401; publishBody = {};
  err = undefined; try { await publishUrl("https://example.com/x"); } catch (e) { err = e; }
  eq("401 -> permission error w/ default text", err instanceof IndexingPermissionError && /Owner/.test((err as Error).message), true);
  publishStatus = 500; publishBody = { error: { message: "backend" } };
  err = undefined; try { await publishUrl("https://example.com/x"); } catch (e) { err = e; }
  eq("500 -> generic error (retryable)", err instanceof Error && !(err instanceof IndexingPermissionError) && !(err instanceof IndexingQuotaError), true);

  // ---- bad credentials never leak the key
  resetIndexingTokenCache();
  setEnv({ GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON: "{not json " + privateKey.slice(0, 40) });
  err = undefined; try { await publishUrl("https://example.com/x"); } catch (e) { err = e; }
  eq("invalid JSON -> permission error", err instanceof IndexingPermissionError, true);
  eq("error text has no key material", /BEGIN|PRIVATE/.test((err as Error).message), false);

  // ---- key pasted with literal \n sequences still signs
  setEnv({ GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: sa.client_email, private_key: privateKey.replace(/\n/g, "\\n") }) });
  publishStatus = 200; publishBody = { urlNotificationMetadata: {} };
  resetIndexingTokenCache();
  calls = [];
  const ok = await publishUrl("https://example.com/escaped").then(() => true).catch(() => false);
  eq("escaped-newline key accepted", ok, true);
  eq("fresh token requested after reset", calls.some((x) => x.url.includes("/token")), true);

  // ---- a rejected key (bad service account) is a permission problem, not a retryable one
  resetIndexingTokenCache();
  tokenStatus = 400;
  err = undefined; try { await publishUrl("https://example.com/x"); } catch (e) { err = e; }
  eq("token rejection -> permission error", err instanceof IndexingPermissionError, true);
  tokenStatus = 200;

  console.log(`${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
})();
