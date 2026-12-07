import type { SeoIssue } from "@/db/schema";

/** Single source of truth for every SEO / indexability issue the app can flag (server + UI). */
export interface IssueDef {
  code: string;
  label: string;
  severity: "critical" | "warning" | "info";
  /** true = can stop Google from indexing the page */
  blocking: boolean;
  fix: string;
}

export const ISSUE_DEFS: IssueDef[] = [
  { code: "robots_blocked", label: "Blocked by robots.txt", severity: "critical", blocking: true,
    fix: "Googlebot is disallowed by robots.txt. Remove or narrow the Disallow rule if this page should be indexed." },
  { code: "robots_unreachable", label: "robots.txt unreachable", severity: "warning", blocking: false,
    fix: "robots.txt returned a server error. Google may pause crawling the whole site until it responds correctly." },
  { code: "fetch_failed", label: "Page not accessible", severity: "critical", blocking: true,
    fix: "The page could not be fetched (DNS, TLS, timeout, firewall or bot protection). Make sure public crawlers can reach it." },
  { code: "http_error", label: "HTTP 4xx / 5xx", severity: "critical", blocking: true,
    fix: "Restore the page or 301-redirect it to a close equivalent, and remove dead URLs from sitemaps." },
  { code: "redirect", label: "URL redirects", severity: "warning", blocking: true,
    fix: "Redirecting URLs are not indexed themselves. Link to and list the final URL in your sitemap." },
  { code: "redirect_chain", label: "Redirect chain / loop", severity: "warning", blocking: false,
    fix: "Collapse the chain so the first URL redirects straight to the final destination (one hop). Fix redirect loops." },
  { code: "noindex", label: "noindex directive", severity: "critical", blocking: true,
    fix: "Remove the noindex meta tag / X-Robots-Tag header if the page should appear in Google." },
  { code: "not_html", label: "Not an HTML page", severity: "info", blocking: false,
    fix: "The URL serves a non-HTML file. This is fine for PDFs/images, but sitemaps should mainly list HTML pages." },
  { code: "canonical_missing", label: "Canonical tag missing", severity: "warning", blocking: false,
    fix: "Add a self-referencing <link rel=\"canonical\"> so Google picks the URL you want." },
  { code: "canonical_mismatch", label: "Canonical points elsewhere", severity: "warning", blocking: true,
    fix: "This page declares another URL as canonical, so Google will usually index that one instead. Fix it if unintended." },
  { code: "title_missing", label: "Missing <title>", severity: "warning", blocking: false,
    fix: "Give every page a unique, descriptive title." },
  { code: "description_missing", label: "Missing meta description", severity: "info", blocking: false,
    fix: "Write a unique summary for important pages. Google may still choose its own snippet." },
  { code: "not_in_sitemap", label: "Not in a sitemap", severity: "info", blocking: false,
    fix: "Add canonical, indexable URLs to your XML sitemap so Google can discover them." },
  { code: "thin_content", label: "Thin content", severity: "warning", blocking: false,
    fix: "Very little visible text. Add unique, useful content or consolidate the page, since thin pages are often not indexed." },
  { code: "duplicate_content", label: "Duplicate content", severity: "warning", blocking: false,
    fix: "Another URL on this site has identical visible text. Consolidate with a canonical or 301 to avoid indexing only one of them." },
  { code: "duplicate_title", label: "Duplicate title", severity: "info", blocking: false,
    fix: "Several URLs share the same <title>. Make titles unique so each page is distinguishable." },
];

export const ISSUE_BY_CODE = new Map(ISSUE_DEFS.map((d) => [d.code, d]));

export function makeIssue(code: string, message: string): SeoIssue {
  const def = ISSUE_BY_CODE.get(code);
  return { code, message, severity: def?.severity ?? "warning", blocking: def?.blocking ?? false };
}

export const THIN_CONTENT_WORDS = 150;
