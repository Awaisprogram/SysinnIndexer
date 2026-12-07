const HOSTNAME_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** Validates + normalises a bare domain ("Example.com", "https://example.com/x" -> "example.com"). */
export function normalizeDomain(input: string): { valid: boolean; domain?: string; error?: string } {
  let raw = input.trim();
  if (!raw) return { valid: false, error: "Domain is required" };
  if (/\s|@/.test(raw)) return { valid: false, error: "Invalid domain" };
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
  let host: string;
  try {
    host = new URL(raw).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return { valid: false, error: "Invalid domain" };
  }
  if (IPV4_RE.test(host) || host.includes(":") || host.startsWith("[")) {
    return { valid: false, error: "IP addresses are not allowed. Use a domain name" };
  }
  if (!HOSTNAME_RE.test(host)) return { valid: false, error: "Enter a valid public domain (e.g. example.com)" };
  if (/\.(local|localhost|internal|lan|home|corp|intranet|localdomain)$/.test(host)) {
    return { valid: false, error: "Private or local domains are not allowed" };
  }
  return { valid: true, domain: host };
}

/** True when the URL's host is the site's domain or one of its subdomains (www included). */
export function belongsToDomain(url: string, domain: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
    const base = domain.toLowerCase();
    return host === base || host.endsWith(`.${base}`);
  } catch {
    return false;
  }
}

/** Normalises a URL or path and makes sure it belongs to `baseDomain`. */
export function sanitizeAndNormalizeUrl(
  raw: string,
  baseDomain: string,
): { valid: boolean; url?: string; path?: string; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, error: "Empty URL" };

  const cleanDomain = baseDomain.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  let candidate = trimmed;
  if (candidate.startsWith("/")) {
    candidate = `https://${cleanDomain}${candidate}`;
  } else if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { valid: false, error: "Only HTTP/HTTPS URLs are allowed" };
    }
    if (parsed.username || parsed.password) return { valid: false, error: "URLs with credentials are not allowed" };
    if (!belongsToDomain(parsed.toString(), cleanDomain)) {
      return { valid: false, error: `URL must belong to ${cleanDomain}` };
    }
    if (parsed.toString().length > 2048) return { valid: false, error: "URL is too long" };

    parsed.hash = "";
    return {
      valid: true,
      url: parsed.toString(),
      path: (parsed.pathname + parsed.search) || "/",
    };
  } catch {
    return { valid: false, error: "Invalid URL format" };
  }
}

const TRACKING_PARAM = /^(utm_[a-z0-9_]+|gclid|gbraid|wbraid|fbclid|msclkid|mc_cid|mc_eid|yclid|_ga|ref_src)$/i;

/**
 * Canonical comparison key used to detect duplicate URLs:
 * lower-case host, no hash, no default port, no tracking params, sorted query, no trailing slash (except "/"),
 * http and https are treated as the same page.
 */
export function normalizeUrlKey(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    u.hash = "";
    const host = u.hostname.toLowerCase();
    const port = u.port && u.port !== "80" && u.port !== "443" ? `:${u.port}` : "";
    const params = [...u.searchParams.entries()]
      .filter(([k]) => !TRACKING_PARAM.test(k))
      .sort(([a], [b]) => a.localeCompare(b));
    const query = params.length ? `?${new URLSearchParams(params).toString()}` : "";
    let path = u.pathname || "/";
    if (path.length > 1) path = path.replace(/\/+$/, "") || "/";
    return `${host}${port}${path}${query}`;
  } catch {
    return null;
  }
}
