import { fetchRobots, runSeoHealthCheck } from "../src/lib/seo-audit";
import { parseRobots } from "../src/lib/robots";
import { script } from "./mocks/safe-fetch";

let pass = 0, fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log("FAIL", name, "\n  got ", JSON.stringify(got), "\n  want", JSON.stringify(want)); } };
const codes = (r: { seoIssues: { code: string }[] }) => r.seoIssues.map((i) => i.code).sort();

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
const page = (o: { title?: string; desc?: string; canonical?: string; robots?: string; n?: number } = {}) =>
  `<html><head>${o.title === "" ? "" : `<title>${o.title ?? "Home"}</title>`}${o.desc === "" ? "" : `<meta name="description" content="${o.desc ?? "d"}">`}` +
  `${o.canonical ? `<link rel="canonical" href="${o.canonical}">` : ""}${o.robots ? `<meta name="robots" content="${o.robots}">` : ""}</head><body><p>${words(o.n ?? 300)}</p></body></html>`;
const html = { "content-type": "text/html; charset=utf-8" };
const U = "https://example.com/page";
const open = { state: "none" as const };

(async () => {
  // 1. healthy
  script.set(U, { status: 200, headers: html, body: page({ canonical: U }) });
  let r = await runSeoHealthCheck(U, { robots: open });
  eq("healthy issues", codes(r), []);
  eq("healthy status", r.httpStatus, 200);
  eq("healthy title", r.title, "Home");
  eq("healthy words", r.wordCount, 300);
  eq("healthy hash set", typeof r.contentHash, "string");
  eq("healthy robotsAllowed", r.robotsAllowed, true);

  // 2. several problems at once
  script.set(U, { status: 200, headers: html, body: page({ title: "", desc: "", canonical: "https://example.com/other", robots: "noindex, nofollow", n: 20 }) });
  r = await runSeoHealthCheck(U, { robots: open });
  eq("multi issues", codes(r), ["canonical_mismatch", "description_missing", "noindex", "thin_content", "title_missing"]);
  eq("multi noindex flag", r.hasNoindex, true);
  eq("multi robotsMeta", r.robotsMeta, "noindex, nofollow");

  // 3. canonical missing; relative self canonical is fine
  script.set(U, { status: 200, headers: html, body: page() });
  eq("canonical missing", codes(await runSeoHealthCheck(U, { robots: open })), ["canonical_missing"]);
  script.set(U, { status: 200, headers: html, body: page({ canonical: "/page" }) });
  eq("relative canonical ok", codes(await runSeoHealthCheck(U, { robots: open })), []);
  script.set(U, { status: 200, headers: html, body: page({ canonical: "https://EXAMPLE.com/page/" }) });
  eq("canonical trailing slash/case ok", codes(await runSeoHealthCheck(U, { robots: open })), []);

  // 4. X-Robots-Tag
  script.set(U, { status: 200, headers: { ...html, "x-robots-tag": "noindex" }, body: page({ canonical: U }) });
  r = await runSeoHealthCheck(U, { robots: open });
  eq("x-robots issues", codes(r), ["noindex"]);
  eq("x-robots stored", r.xRobotsTag, "noindex");

  // 5. googlebot-specific meta
  script.set(U, { status: 200, headers: html, body: page({ canonical: U }).replace("</head>", '<meta name="googlebot" content="noindex"></head>') });
  eq("googlebot meta", codes(await runSeoHealthCheck(U, { robots: open })), ["noindex"]);

  // 6. redirects
  script.set(U, { status: 301, headers: { location: "https://example.com/new" } });
  script.set("https://example.com/new", { status: 200, headers: html, body: page({ canonical: "https://example.com/new" }) });
  r = await runSeoHealthCheck(U, { robots: open });
  eq("redirect issues", codes(r), ["redirect"]);
  eq("redirect target", r.redirectTarget, "https://example.com/new");
  eq("redirect hops", r.redirectHops, 1);
  eq("redirect keeps first status", r.httpStatus, 301);
  eq("redirect blocking", r.seoIssues.some((i) => i.blocking), true);

  script.set("https://example.com/new", { status: 302, headers: { location: "/final" } });
  script.set("https://example.com/final", { status: 200, headers: html, body: page() });
  r = await runSeoHealthCheck(U, { robots: open });
  eq("chain issues", codes(r), ["redirect", "redirect_chain"]);
  eq("chain hops", r.redirectHops, 2);

  script.set(U, { status: 301, headers: { location: "https://example.com/b" } });
  script.set("https://example.com/b", { status: 301, headers: { location: U } });
  r = await runSeoHealthCheck(U, { robots: open });
  eq("loop", codes(r), ["redirect", "redirect_chain"]);

  script.set(U, { status: 301, headers: { location: "https://example.com/gone" } });
  script.set("https://example.com/gone", { status: 404, headers: html, body: "nf" });
  eq("redirect to 404", codes(await runSeoHealthCheck(U, { robots: open })), ["http_error", "redirect"]);

  // 7. status errors / accessibility
  script.set(U, { status: 404, headers: html, body: "nope" });
  eq("404", codes(await runSeoHealthCheck(U, { robots: open })), ["http_error"]);
  script.set(U, { status: 503, headers: html, body: "x" });
  eq("503", codes(await runSeoHealthCheck(U, { robots: open })), ["http_error"]);
  script.set(U, { status: 0, throws: "Request timed out" });
  r = await runSeoHealthCheck(U, { robots: open });
  eq("timeout", codes(r), ["fetch_failed"]);
  eq("timeout status", r.httpStatus, 0);

  // 8. non-HTML
  script.set(U, { status: 200, headers: { "content-type": "application/pdf" }, body: "%PDF" });
  eq("pdf", codes(await runSeoHealthCheck(U, { robots: open })), ["not_html"]);

  // 9. robots.txt
  script.set(U, { status: 200, headers: html, body: page({ canonical: U }) });
  const blocked = { state: "ok" as const, rules: parseRobots("User-agent: *\nDisallow: /page\n") };
  r = await runSeoHealthCheck(U, { robots: blocked });
  eq("robots blocked", codes(r), ["robots_blocked"]);
  eq("robots blocked flag", r.robotsAllowed, false);
  eq("robots blocked is blocking", r.seoIssues[0].blocking, true);
  r = await runSeoHealthCheck(U, { robots: { state: "unreachable", status: 503 } });
  eq("robots unreachable", codes(r), ["robots_unreachable"]);
  eq("robots unreachable not blocking", r.seoIssues.some((i) => i.blocking), false);

  // 10. fetchRobots semantic (Google rules)
  script.set("https://example.com/robots.txt", { status: 200, body: "User-agent: *\nDisallow: /x" });
  eq("fetchRobots ok", (await fetchRobots("https://example.com")).state, "ok");
  script.set("https://example.com/robots.txt", { status: 404, body: "" });
  eq("fetchRobots 404 = none", (await fetchRobots("https://example.com")).state, "none");
  script.set("https://example.com/robots.txt", { status: 500, body: "" });
  eq("fetchRobots 500 = unreachable", (await fetchRobots("https://example.com")).state, "unreachable");
  script.set("https://example.com/robots.txt", { status: 0, throws: "boom" });
  eq("fetchRobots throw = unreachable", (await fetchRobots("https://example.com")).state, "unreachable");

  // end-to-end: no robots option => fetched via safeFetch
  script.set("https://example.com/robots.txt", { status: 200, body: "User-agent: Googlebot\nDisallow: /page" });
  eq("auto robots", codes(await runSeoHealthCheck(U)), ["robots_blocked"]);

  console.log(`${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
})();
