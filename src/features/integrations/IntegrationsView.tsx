"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Note } from "@/components/ui/Note";
import { PageHeader } from "@/components/ui/PageHeader";
import { useApp } from "@/context/AppContext";
import { useUi } from "@/context/UiContext";
import { errMsg, useActions } from "@/hooks/useActions";
import { api, type GoogleStatus } from "@/lib/api";
import { downloadFile } from "@/lib/csv";
import { num } from "@/lib/format";

function Card({ icon, status, title, description, children }: { icon: IconName; status: ReactNode; title: string; description: ReactNode; children: ReactNode }) {
  return (
    <div className="card">
      <div className="row between">
        <span className="ico"><Icon name={icon} /></span>
        {status}
      </div>
      <h2 className="mt-3 mb-1">{title}</h2>
      <p className="muted small mb-3">{description}</p>
      {children}
    </div>
  );
}

const GSC_ERRORS: Record<string, string> = {
  access_denied: "Google access was denied.",
  invalid_state: "The sign-in session expired. Please try again.",
  missing_code: "Google did not return an authorisation code.",
  oauth_failed: "Connecting to Google failed. Please try again.",
};

export function IntegrationsView() {
  const router = useRouter();
  const { state, site: s, urlsTotal, refresh } = useApp();
  const { toast } = useUi();
  const { addAndFetchSitemap, copyText } = useActions();
  const maps = state.sitemaps.filter((m) => m.site === s.id);

  const [gsc, setGsc] = useState<(GoogleStatus & { loaded: boolean }) | null>(null);
  const [gscError, setGscError] = useState("");
  const [property, setProperty] = useState(s.property);
  const [inMsg, setInMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Result of the Google OAuth round trip (?gsc_connected / ?gsc_error)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.has("gsc_connected")) toast("Google account connected.");
    if (q.has("gsc_error")) setGscError(GSC_ERRORS[q.get("gsc_error") ?? ""] ?? "Connecting to Google failed.");
    if (q.has("gsc_connected") || q.has("gsc_error")) router.replace("/integrations");
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let active = true;
    api
      .googleStatus()
      .then((res) => active && setGsc({ ...res, loaded: true }))
      .catch(() => active && setGsc({ loaded: true, connected: false, needsReconnect: false, canSubmitSitemaps: false, email: null, properties: [] }));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => setProperty(s.property), [s.id, s.property]);

  const run = async (fn: () => Promise<void>) => {
    setGscError("");
    try {
      await fn();
    } catch (e) {
      setGscError(errMsg(e));
    }
  };

  const grantSitemapAccess = () =>
    run(async () => {
      const { url } = await api.googleAuthUrlWrite();
      window.location.href = url;
    });

  const connectGoogle = () =>
    run(async () => {
      const { url } = await api.googleAuthUrl();
      window.location.href = url;
    });

  const refreshProperties = () =>
    run(async () => {
      const { properties } = await api.googleRefreshProperties();
      setGsc((g) => (g ? { ...g, properties } : g));
      toast(`${properties.length} Search Console propert${properties.length === 1 ? "y" : "ies"} found.`);
    });

  const saveProperty = () =>
    run(async () => {
      await api.updateWebsite(s.id, { gscProperty: property });
      await refresh();
      toast(property ? "Search Console property saved." : "Search Console property cleared.");
    });

  const disconnectGoogle = () =>
    run(async () => {
      if (!window.confirm("Disconnect Google Search Console? Scheduled inspections will stop.")) return;
      await api.googleDisconnect();
      setGsc({ loaded: true, connected: false, needsReconnect: false, canSubmitSitemaps: false, email: null, properties: [] });
      await refresh();
    });

  const keyUrl = s.id ? `https://${s.domain}/${s.indexnowKey}.txt` : "";
  const verify = async () => {
    try {
      const r = await api.verifyIndexNow(s.id);
      setInMsg({ ok: r.verified, text: r.verified ? "Key file found and valid. You can submit URLs." : `${r.error ?? "Verification failed"} (${r.keyLocation})` });
    } catch (e) {
      setInMsg({ ok: false, text: errMsg(e) });
    }
  };
  const submitAll = async () => {
    if (!urlsTotal) return toast("Import URLs first.");
    if (!window.confirm(`Notify IndexNow about all ${num(urlsTotal)} URLs of ${s.domain}? Only do this for new or changed pages.`)) return;
    try {
      const r = await api.submitIndexNow(s.id);
      setInMsg({ ok: r.ok, text: r.message });
    } catch (e) {
      setInMsg({ ok: false, text: errMsg(e) });
    }
  };

  if (!s.id) {
    return (
      <>
        <PageHeader title="Integrations" subtitle="Add a website first." />
        <div className="card empty">No website yet.</div>
      </>
    );
  }

  const connected = Boolean(gsc?.connected);

  return (
    <>
      <PageHeader title="Integrations" subtitle={`Search Console, IndexNow and sitemap connections for ${s.domain}`} />

      <div className="grid g3">
        <Card
          icon="search"
          status={!gsc ? <Badge>Checking…</Badge> : connected ? <Badge tone="green">Connected</Badge> : gsc.needsReconnect ? <Badge tone="red">Reconnect needed</Badge> : <Badge tone="orange">Not connected</Badge>}
          title="Google Search Console"
          description={connected && gsc?.email ? `Connected as ${gsc.email}` : "Inspect URLs and read index status via OAuth 2.0. Read-only by default; sitemap submission is an optional extra permission."}
        >
          {connected && gsc && gsc.properties.length > 0 && (
            <label className="field">
              Property for {s.domain}
              <select value={property} onChange={(e) => setProperty(e.target.value)}>
                <option value="">Select a property…</option>
                {gsc.properties.map((p) => (
                  <option key={p.siteUrl} value={p.siteUrl}>{p.siteUrl} ({p.permissionLevel})</option>
                ))}
              </select>
            </label>
          )}
          {connected && gsc && gsc.properties.length === 0 && <p className="muted small mb-3">No properties found in this Google account. Refresh after adding one in Search Console.</p>}
          {connected && gsc && (
            <p className="small muted mb-3">
              Access: {gsc.canSubmitSitemaps ? "read + sitemap submission" : "read-only (inspection)"}.{" "}
              {!gsc.canSubmitSitemaps && (
                <button type="button" className="link" onClick={grantSitemapAccess}>Allow sitemap submission</button>
              )}
            </p>
          )}
          {gscError && <p className="small mb-2" style={{ color: "var(--red)" }} role="alert">{gscError}</p>}
          {connected ? (
            <div className="row">
              <Button variant="primary" icon="save" disabled={property === s.property} onClick={saveProperty}>Save property</Button>
              <Button icon="refresh-cw" onClick={refreshProperties}>Refresh</Button>
              <Button icon="unplug" onClick={disconnectGoogle}>Disconnect</Button>
            </div>
          ) : (
            <Button variant="primary" icon="log-in" onClick={connectGoogle}>Connect Google Account</Button>
          )}
        </Card>

        <Card
          icon="send"
          status={inMsg ? <Badge tone={inMsg.ok ? "green" : "orange"}>{inMsg.ok ? "OK" : "Action needed"}</Badge> : <Badge>Not verified</Badge>}
          title="IndexNow"
          description="Instantly notify Bing, Yandex and other participating engines about new or changed URLs. IndexNow does not notify Google."
        >
          <p className="small mb-1">1. Create a text file at:</p>
          <p className="small break-all mb-2"><code>{keyUrl}</code></p>
          <p className="small mb-3">2. Its content must be exactly the key: <code className="break-all">{s.indexnowKey}</code></p>
          <div className="row mb-3">
            <Button size="sm" icon="download" onClick={() => downloadFile(`${s.indexnowKey}.txt`, s.indexnowKey, "text/plain")}>Download key file</Button>
            <Button size="sm" icon="copy" onClick={() => copyText(s.indexnowKey)}>Copy key</Button>
          </div>
          {inMsg && <p className="small mb-2" role="status" style={{ color: inMsg.ok ? "var(--green)" : "var(--orange)" }}>{inMsg.text}</p>}
          <div className="row">
            <Button icon="circle-check" onClick={verify}>Verify key file</Button>
            <Button variant="primary" icon="send" onClick={submitAll}>Submit all URLs</Button>
          </div>
        </Card>

        <Card
          icon="map"
          status={maps.some((m) => m.count) ? <Badge tone="green">Synced</Badge> : <Badge tone="orange">Not fetched</Badge>}
          title="Sitemap Integration"
          description="Works with any technology that publishes XML sitemaps (plain or .gz)."
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void addAndFetchSitemap({ url: String(f.get("url") ?? ""), type: "XML" });
            }}
          >
            <label className="field">
              XML Sitemap URL
              <input name="url" type="url" required defaultValue={maps[0]?.url ?? `https://${s.domain}/sitemap.xml`} key={s.id} />
            </label>
            <Button type="submit" icon="download">Add &amp; fetch sitemap</Button>
          </form>
        </Card>
      </div>

      <Note>
        IndexPilot inspects URLs and reads index status with read-only access by default. Submitting sitemaps needs the optional write permission. There is no
        Google API to request indexing of ordinary pages, and neither inspection nor sitemap submission guarantees indexing.
      </Note>
    </>
  );
}
