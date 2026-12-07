import { assertPublicHost } from "./net-guard";

export interface SafeFetchOptions {
  method?: "GET" | "HEAD" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  /** 0 = never follow redirects (3xx is returned as-is). Every hop is re-validated. */
  maxRedirects?: number;
  maxBytes?: number;
}

export interface SafeFetchResult {
  status: number;
  headers: Headers;
  url: string;
  body: Buffer;
  truncated: boolean;
  text(): string;
}

const ALLOWED_PORTS = new Set(["", "80", "443"]);

/**
 * fetch() for user-supplied URLs: http(s) only, standard ports, no credentials,
 * public hosts only (DNS-resolved), redirects re-validated per hop, response size capped.
 *
 * Note: Node's fetch re-resolves DNS after our check, so a hostile DNS server could
 * still race the lookup (DNS rebinding). Host/domain ownership checks elsewhere in the app
 * (URLs must belong to the user's own domain) are the second layer.
 */
export async function safeFetch(inputUrl: string, opts: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const { method = "GET", headers = {}, body, timeoutMs = 10_000, maxRedirects = 0, maxBytes = 5 * 1024 * 1024 } = opts;
  const deadline = Date.now() + timeoutMs;
  let current = inputUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = new URL(current);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("Only HTTP/HTTPS URLs are allowed");
    }
    if (parsed.username || parsed.password) throw new Error("URLs with credentials are not allowed");
    if (!ALLOWED_PORTS.has(parsed.port)) throw new Error("Only standard ports (80/443) are allowed");
    await assertPublicHost(parsed.hostname);

    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("Request timed out");

    const res = await fetch(parsed, {
      method,
      headers,
      body: hop === 0 ? body : undefined,
      redirect: "manual",
      signal: AbortSignal.timeout(remaining),
    });

    if (res.status >= 300 && res.status < 400 && maxRedirects > 0) {
      const location = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      if (!location) throw new Error(`Redirect (${res.status}) without Location header`);
      if (hop === maxRedirects) throw new Error("Too many redirects");
      current = new URL(location, parsed).toString();
      continue;
    }

    const chunks: Uint8Array[] = [];
    let size = 0;
    let truncated = false;
    if (res.body) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          truncated = true;
          await reader.cancel().catch(() => {});
          break;
        }
        chunks.push(value);
      }
    }
    const buf = Buffer.concat(chunks);
    return {
      status: res.status,
      headers: res.headers,
      url: parsed.toString(),
      body: buf,
      truncated,
      text: () => buf.toString("utf8"),
    };
  }
  throw new Error("Too many redirects");
}
