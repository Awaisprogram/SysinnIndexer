import { csvToImportRows, parseCsv } from "../src/lib/csv-import";
import { normalizeUrlKey, sanitizeAndNormalizeUrl } from "../src/lib/url-utils";
import { isAllowedByRobots, parseRobots } from "../src/lib/robots";
import { extractVisibleText, contentFingerprint } from "../src/lib/seo-audit";
import { mapCoverageToStatus } from "../src/lib/google";
import { ISSUE_DEFS, makeIssue } from "../src/lib/seo-issues";

let fail = 0, pass = 0;
const eq = (name: string, got: unknown, want: unknown) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log("FAIL", name, "\n  got ", JSON.stringify(got), "\n  want", JSON.stringify(want)); } };

// ---------- CSV
eq("csv header", csvToImportRows("url,category,priority\n/a,Blog,high\nhttps://e.com/b,,low\n").rows,
  [{ url: "/a", category: "Blog", priority: "High" }, { url: "https://e.com/b", priority: "Low" }]);
eq("csv no header", csvToImportRows("/a\n/b\n").rows.map((r) => r.url), ["/a", "/b"]);
eq("csv header detected", csvToImportRows("URL\n/a").hadHeader, true);
eq("csv quoted comma", parseCsv('url,note\n"https://e.com/a?x=1,2","he said ""hi"""\n'), [["url", "note"], ["https://e.com/a?x=1,2", 'he said "hi"']]);
eq("csv semicolon", csvToImportRows("loc;category\n/a;News\n").rows, [{ url: "/a", category: "News" }]);
eq("csv bom+crlf", csvToImportRows("\uFEFFurl\r\n/a\r\n\r\n/b\r\n").rows.map((r) => r.url), ["/a", "/b"]);
eq("csv blank rows", csvToImportRows("\n\n").rows, []);
eq("csv tab", csvToImportRows("url\tpriority\n/a\tLOW").rows, [{ url: "/a", priority: "Low" }]);
const big = "url\n" + Array.from({ length: 20000 }, (_, i) => `/p${i}`).join("\n");
eq("csv 20k rows", csvToImportRows(big).rows.length, 20000);

// ---------- duplicate detection keys
const k = (u: string) => normalizeUrlKey(u);
eq("key slash", k("https://Example.com/a/"), k("https://example.com/a"));
eq("key hash", k("https://example.com/a#top"), k("https://example.com/a"));
eq("key utm", k("https://example.com/a?utm_source=x&b=2&a=1"), k("https://example.com/a?a=1&b=2"));
eq("key gclid", k("https://example.com/a?gclid=123"), k("https://example.com/a"));
eq("key http/https", k("http://example.com/a"), k("https://example.com/a"));
eq("key port", k("https://example.com:443/a"), k("https://example.com/a"));
eq("key root", k("https://example.com/"), "example.com/");
eq("key distinct path", k("https://example.com/A") === k("https://example.com/a"), false);
eq("key distinct query", k("https://example.com/a?id=1") === k("https://example.com/a?id=2"), false);
eq("key bad", k("not a url"), null);
eq("sanitize rel", sanitizeAndNormalizeUrl("/x/", "example.com").url, "https://example.com/x/");

// ---------- robots.txt
const robots = parseRobots(`
User-agent: *
Disallow: /private/
Disallow: /*.pdf$
Allow: /private/public/

User-agent: Googlebot
Disallow: /nogoogle/
Allow: /nogoogle/ok
`);
eq("robots group", robots.agent, "googlebot");
eq("google blocked", isAllowedByRobots(robots, "/nogoogle/page").allowed, false);
eq("google allow longest", isAllowedByRobots(robots, "/nogoogle/ok").allowed, true);
eq("google ignores * group", isAllowedByRobots(robots, "/private/x").allowed, true);
const star = parseRobots(`User-agent: *\nDisallow: /private/\nDisallow: /*.pdf$\nAllow: /private/public/\nDisallow: /search?\n`);
eq("star group", star.agent, "*");
eq("star blocked", isAllowedByRobots(star, "/private/x").allowed, false);
eq("star allow override", isAllowedByRobots(star, "/private/public/x").allowed, true);
eq("wildcard $", isAllowedByRobots(star, "/doc/file.pdf").allowed, false);
eq("wildcard $ not end", isAllowedByRobots(star, "/doc/file.pdf?x=1").allowed, true);
eq("query rule", isAllowedByRobots(star, "/search?q=1").allowed, false);
eq("empty disallow", isAllowedByRobots(parseRobots("User-agent: *\nDisallow:\n"), "/anything").allowed, true);
eq("no robots rules", isAllowedByRobots(parseRobots(""), "/x").allowed, true);
eq("disallow all", isAllowedByRobots(parseRobots("User-agent: *\nDisallow: /"), "/x").allowed, false);
eq("comments", isAllowedByRobots(parseRobots("User-agent: * # all\nDisallow: /a # no\n"), "/a/b").allowed, false);
eq("tie -> allow", isAllowedByRobots(parseRobots("User-agent: *\nDisallow: /p\nAllow: /p\n"), "/p").allowed, true);

// ---------- content metrics
const html = `<html><head><title>T</title><style>.a{}</style><script>var x="hello world"</script></head><body><!-- c --><h1>Hello</h1><p>Some&nbsp;real   text here.</p><noscript>hidden</noscript></body></html>`;
eq("visible text", extractVisibleText(html), "Hello Some real text here.");
const a = contentFingerprint(extractVisibleText(html)), b = contentFingerprint("hello some real text here.");
eq("fingerprint same", a.hash, b.hash);
eq("word count", a.words, 5);
eq("fingerprint differs", contentFingerprint("different text").hash === a.hash, false);

// ---------- Google status mapping
for (const [cov, verdict, want] of [
  ["Submitted and indexed", "PASS", "indexed"],
  ["Indexed, not submitted in sitemap", "PASS", "indexed"],
  ["Crawled - currently not indexed", "NEUTRAL", "crawled"],
  ["Discovered - currently not indexed", "NEUTRAL", "discovered"],
  ["Not found (404)", "FAIL", "error"],
  ["Server error (5xx)", "FAIL", "error"],
  ["Soft 404", "FAIL", "error"],
  ["Redirect error", "FAIL", "error"],
  ["Blocked due to access forbidden (403)", "FAIL", "error"],
  ["Excluded by 'noindex' tag", "NEUTRAL", "excluded"],
  ["Blocked by robots.txt", "NEUTRAL", "excluded"],
  ["Duplicate without user-selected canonical", "NEUTRAL", "excluded"],
  ["Duplicate, Google chose different canonical than user", "NEUTRAL", "excluded"],
  ["Alternate page with proper canonical tag", "NEUTRAL", "excluded"],
  ["Page with redirect", "NEUTRAL", "excluded"],
  ["URL is unknown to Google", "NEUTRAL", "notIndexed"],
] as const) eq(`map ${cov}`, mapCoverageToStatus(cov, verdict), want);

// ---------- issue definitions
eq("issue codes unique", new Set(ISSUE_DEFS.map((d) => d.code)).size, ISSUE_DEFS.length);
eq("makeIssue blocking", makeIssue("noindex", "x").blocking, true);
eq("makeIssue non-blocking", makeIssue("thin_content", "x").blocking, false);
eq("makeIssue unknown code", makeIssue("zzz", "x").severity, "warning");

console.log(`${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
