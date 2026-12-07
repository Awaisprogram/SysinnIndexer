import { isBlockedIp, assertPublicHost } from "../src/lib/net-guard";
import { normalizeDomain, belongsToDomain, sanitizeAndNormalizeUrl } from "../src/lib/url-utils";
import { mapCoverageToStatus } from "../src/lib/google";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) { fail++; console.log("FAIL", name, "got", got, "want", want); } };

// IP blocking
for (const ip of ["127.0.0.1","127.5.5.5","10.0.0.1","172.16.0.1","172.31.255.255","192.168.1.1","169.254.169.254","100.64.0.1","0.0.0.0","224.0.0.1","255.255.255.255","::1","::","fe80::1","fc00::1","fd12:3456::1","::ffff:127.0.0.1","::ffff:7f00:1","::ffff:169.254.169.254","64:ff9b::1","2001:db8::1"]) eq("blocked "+ip, isBlockedIp(ip), true);
for (const ip of ["8.8.8.8","1.1.1.1","172.32.0.1","93.184.216.34","2606:4700:4700::1111","::ffff:8.8.8.8"]) eq("public "+ip, isBlockedIp(ip), false);

// domain normalisation
eq("dom1", normalizeDomain("Example.COM").domain, "example.com");
eq("dom2", normalizeDomain("https://www.example.com/path?x=1").domain, "www.example.com");
eq("dom3", normalizeDomain("localhost").valid, false);
eq("dom4", normalizeDomain("169.254.169.254").valid, false);
eq("dom5", normalizeDomain("http://[::1]/").valid, false);
eq("dom6", normalizeDomain("user@evil.com").valid, false);
eq("dom7", normalizeDomain("foo.internal").valid, false);
eq("dom8", normalizeDomain("a b.com").valid, false);
eq("dom9", normalizeDomain("xn--bcher-kva.example").valid, true);
eq("dom10", normalizeDomain("2130706433").valid, false);
eq("dom11", normalizeDomain("exa mple.com").valid, false);

// belongsTo
eq("b1", belongsToDomain("https://example.com/a", "example.com"), true);
eq("b2", belongsToDomain("https://blog.example.com/a", "example.com"), true);
eq("b3", belongsToDomain("https://evilexample.com/a", "example.com"), false);
eq("b4", belongsToDomain("https://example.com.evil.com/a", "example.com"), false);
eq("b5", belongsToDomain("http://169.254.169.254/", "example.com"), false);
eq("b6", belongsToDomain("not a url", "example.com"), false);

// sanitize
eq("s1", sanitizeAndNormalizeUrl("/pricing#x", "example.com").url, "https://example.com/pricing");
eq("s2", sanitizeAndNormalizeUrl("https://other.com/x", "example.com").valid, false);
eq("s3", sanitizeAndNormalizeUrl("javascript:alert(1)", "example.com").valid, false);
eq("s4", sanitizeAndNormalizeUrl("https://user:pw@example.com/", "example.com").valid, false);
eq("s5", sanitizeAndNormalizeUrl("https://example.com/a?b=1", "example.com").path, "/a?b=1");
eq("s6", sanitizeAndNormalizeUrl("pricing", "example.com").valid, false); // no domain match -> https://pricing

// GSC status mapping
eq("m1", mapCoverageToStatus("Submitted and indexed", "PASS"), "indexed");
eq("m2", mapCoverageToStatus("Crawled - currently not indexed", "NEUTRAL"), "crawled");
eq("m3", mapCoverageToStatus("Discovered - currently not indexed", "NEUTRAL"), "discovered");
eq("m4", mapCoverageToStatus("Not found (404)", "FAIL"), "error");
eq("m5", mapCoverageToStatus("Excluded by 'noindex' tag", "NEUTRAL"), "excluded");

(async () => {
  for (const h of ["localhost","127.0.0.1","169.254.169.254","[::1]","foo.internal","intranet","10.1.2.3","service.local"]) {
    let blocked = false; try { await assertPublicHost(h); } catch { blocked = true; }
    eq("host blocked "+h, blocked, true);
  }
  let ok = true; try { await assertPublicHost("8.8.8.8"); } catch { ok = false; }
  eq("host public 8.8.8.8", ok, true);
  console.log(fail ? `${fail} FAILED` : "ALL PASSED");
  process.exitCode = fail ? 1 : 0;
})();
