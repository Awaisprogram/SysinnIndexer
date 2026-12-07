import crypto from "crypto";
import type { SeoIssue } from "@/db/schema";
import { isAllowedByRobots, parseRobots, type RobotsRules } from "./robots";
import { safeFetch } from "./safe-fetch";
import { makeIssue, THIN_CONTENT_WORDS } from "./seo-issues";

export type RobotsLookup =
  | { state: "ok"; rules: RobotsRules }
  | { state: "none" }
  | { state: "unreachable"; status: number };

export interface SeoAuditResult {
  httpStatus: number;
  canonicalUrl: string | null;
  robotsMeta: string | null;
  xRobotsTag: string | null;
  hasNoindex: boolean;
  redirectTarget: string | null;
  redirectHops: number;
  robotsAllowed: boolean | null;
  title: string | null;
  wordCount: number | null;
  contentHash: string | null;
  seoIssues: SeoIssue[];
}

const MAX_HOPS = 5;

/** Fetches and parses robots.txt for an origin. 4xx = no restrictions, 5xx/network = unreachable (Google's rules). */
export async function fetchRobots(origin: string): Promise<RobotsLookup> {
  try {
    const res = await safeFetch(`${origin}/robots.txt`, {
      timeoutMs: 8000,
      maxRedirects: 3,
      maxBytes: 512 * 1024,
      headers: { "User-Agent": "IndexPilot-SEO-Bot/1.0" },
    });
    if (res.status >= 200 && res.status < 300) return { state: "ok", rules: parseRobots(res.text(), "googlebot") };
    if (res.status >= 500) return { state: "unreachable", status: res.status };
    return { state: "none" };
  } catch {
    return { state: "unreachable", status: 0 };
  }
}

function getAttr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[1] ?? m[2] ?? m[3] ?? "").trim() : null;
}

function findTag(html: string, tagName: "meta" | "link", attr: string, value: string): string | null {
  for (const m of html.matchAll(new RegExp(`<${tagName}\\b[^>]*>`, "gi"))) {
    if (getAttr(m[0], attr)?.toLowerCase() === value) return m[0];
  }
  return null;
}

function normalizeForCompare(u: string, base: string): string {
  try {
    const p = new URL(u, base);
    p.hash = "";
    p.hostname = p.hostname.toLowerCase();
    return p.toString().replace(/\/$/, "");
  } catch {
    return u;
  }
}

/** Visible text of an HTML document (scripts, styles, comments and tags removed). */
export function extractVisibleText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&[a-z]+;|&#\d+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function contentFingerprint(text: string): { words: number; hash: string } {
  const normalized = text.toLowerCase();
  const words = normalized ? normalized.split(" ").length : 0;
  return { words, hash: crypto.createHash("sha256").update(normalized.slice(0, 200_000)).digest("hex").slice(0, 32) };
}

/**
 * Pre-indexing health check for one URL: robots.txt, HTTP status, redirect chain, meta robots / X-Robots-Tag,
 * canonical, title/description and thin-content indicators. Duplicate-content flags are added afterwards
 * (they need the other URLs of the site, see audit-store.flagDuplicates).
 */
export async function runSeoHealthCheck(
  targetUrl: string,
  opts: { robots?: RobotsLookup } = {},
): Promise<SeoAuditResult> {
  const issues: SeoIssue[] = [];
  const add = (code: string, message: string) => issues.push(makeIssue(code, message));
  const out: SeoAuditResult = {
    httpStatus: 0, canonicalUrl: null, robotsMeta: null, xRobotsTag: null, hasNoindex: false,
    redirectTarget: null, redirectHops: 0, robotsAllowed: null, title: null, wordCount: null, contentHash: null,
    seoIssues: issues,
  };

  // 1. robots.txt
  try {
    const u = new URL(targetUrl);
    const robots = opts.robots ?? (await fetchRobots(u.origin));
    if (robots.state === "ok") {
      const verdict = isAllowedByRobots(robots.rules, u.pathname + u.search);
      out.robotsAllowed = verdict.allowed;
      if (!verdict.allowed) add("robots_blocked", `Blocked for Googlebot by robots.txt (${verdict.rule})`);
    } else if (robots.state === "none") {
      out.robotsAllowed = true;
    } else {
      add("robots_unreachable", `robots.txt could not be fetched (${robots.status || "network error"})`);
    }
  } catch {
    /* invalid URL: handled by the fetch below */
  }

  // 2. fetch, following redirects manually so the chain can be inspected
  try {
    let current = targetUrl;
    const seen = new Set<string>([targetUrl]);
    let first = true;
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      const res = await safeFetch(current, {
        timeoutMs: 10_000,
        maxRedirects: 0,
        maxBytes: 2 * 1024 * 1024,
        headers: { "User-Agent": "IndexPilot-SEO-Bot/1.0", Accept: "text/html,application/xhtml+xml" },
      });
      if (first) {
        out.httpStatus = res.status;
        out.xRobotsTag = res.headers.get("x-robots-tag");
      }

      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        const next = new URL(location, current).toString();
        out.redirectHops++;
        if (first) add("redirect", `Redirects (${res.status}) to ${next}`);
        if (seen.has(next)) {
          add("redirect_chain", "Redirect loop detected");
          out.redirectTarget = next;
          return out;
        }
        seen.add(next);
        current = next;
        first = false;
        continue;
      }

      // final destination reached
      if (out.redirectHops > 0) {
        out.redirectTarget = current;
        if (out.redirectHops > 1) add("redirect_chain", `Redirect chain of ${out.redirectHops} hops ends at ${current}`);
        if (res.status >= 400) add("http_error", `Redirect target responds with HTTP ${res.status}`);
        return out; // content of the destination belongs to another URL
      }

      if (res.status >= 400) add("http_error", `HTTP ${res.status}: search engines cannot index error pages`);

      const xrt = res.headers.get("x-robots-tag");
      if (xrt && /noindex/i.test(xrt)) {
        out.hasNoindex = true;
        add("noindex", `X-Robots-Tag header contains "noindex" (${xrt})`);
      }

      const contentType = res.headers.get("content-type") || "";
      if (res.status >= 200 && res.status < 300) {
        if (!/text\/html|application\/xhtml/i.test(contentType)) {
          add("not_html", `Serves ${contentType || "an unknown content type"}`);
          return out;
        }
        const html = res.text();

        for (const name of ["robots", "googlebot"]) {
          const tag = findTag(html, "meta", "name", name);
          const content = tag ? getAttr(tag, "content") : null;
          if (content) out.robotsMeta = out.robotsMeta ? `${out.robotsMeta}; ${name}: ${content}` : content;
          if (content && /noindex/i.test(content)) {
            out.hasNoindex = true;
            add("noindex", `Meta ${name} tag contains "noindex" (${content})`);
          }
        }

        const canonicalTag = findTag(html, "link", "rel", "canonical");
        out.canonicalUrl = canonicalTag ? getAttr(canonicalTag, "href") : null;
        if (!out.canonicalUrl) {
          add("canonical_missing", 'Missing <link rel="canonical"> tag');
        } else if (normalizeForCompare(out.canonicalUrl, targetUrl) !== normalizeForCompare(targetUrl, targetUrl)) {
          add("canonical_mismatch", `Canonical points to a different URL: ${out.canonicalUrl}`);
        }

        out.title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, " ").trim().slice(0, 300) || null;
        if (!out.title) add("title_missing", "Missing <title> tag");

        const descTag = findTag(html, "meta", "name", "description");
        if (!descTag || !getAttr(descTag, "content")) add("description_missing", "Missing meta description");

        const fp = contentFingerprint(extractVisibleText(html));
        out.wordCount = fp.words;
        out.contentHash = fp.words > 0 ? fp.hash : null;
        if (fp.words < THIN_CONTENT_WORDS) {
          add("thin_content", `Only ${fp.words} words of visible text (under ${THIN_CONTENT_WORDS})`);
        }
      }
      return out;
    }
    add("redirect_chain", `More than ${MAX_HOPS} redirects`);
  } catch (err) {
    out.httpStatus = 0;
    add("fetch_failed", `Fetch failed: ${err instanceof Error ? err.message : "network error"}`);
  }
  return out;
}
