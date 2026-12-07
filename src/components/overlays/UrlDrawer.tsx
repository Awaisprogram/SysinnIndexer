"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Note } from "@/components/ui/Note";
import { useApp } from "@/context/AppContext";
import { useUi } from "@/context/UiContext";
import { errMsg, useActions } from "@/hooks/useActions";
import { api } from "@/lib/api";
import { STATUS } from "@/lib/constants";
import { cn, fmtTime } from "@/lib/format";
import type { UrlHistoryItem, UrlRecord } from "@/lib/types";

const PROVIDER: Record<string, string> = { gsc_inspect: "Search Console inspection", indexnow: "IndexNow", seo_audit: "SEO audit" };

export function UrlDrawer({ id }: { id: number }) {
  const { site, urls, urlsVersion } = useApp();
  const { closeAll, toast } = useUi();
  const { inspectUrls, runSeoAuditForUrl, copyText } = useActions();

  const [fresh, setFresh] = useState<UrlRecord | null>(null);
  const [history, setHistory] = useState<UrlHistoryItem[]>([]);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let active = true;
    api
      .getUrl(id)
      .then((r) => {
        if (!active) return;
        setFresh(r.url);
        setHistory(r.history);
      })
      .catch((e) => active && setLoadError(errMsg(e)));
    return () => {
      active = false;
    };
  }, [id, urlsVersion]);

  const u = fresh ?? urls.find((x) => x.id === id);
  if (!u) {
    return (
      <div className="drawer" role="dialog" aria-modal="true" aria-label="URL details">
        <div className="row between">
          <h2>URL details</h2>
          <Button size="icon" icon="x" aria-label="Close" onClick={closeAll} />
        </div>
        <p className="muted my-3">{loadError || "Loading…"}</p>
      </div>
    );
  }

  const [statusLabel, statusTone] = STATUS[u.status];
  const inspected = u.status !== "unknown";
  const audited = Boolean(u.auditedAt);
  const issues = u.seoIssues ?? [];

  const submitIndexNow = async () => {
    try {
      const r = await api.submitIndexNow(site.id, [u.id]);
      toast(r.message);
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const rows: [string, ReactNode][] = [
    ["Google Indexing Status", <StatusBadge key="s" status={u.status} />],
    ["Coverage", u.coverageState ?? "—"],
    ["Verdict", u.indexingVerdict ?? "—"],
    ["Page Fetch (Google)", u.pageFetchState ?? "—"],
    ["Robots.txt (Google)", u.robotsTxtState ?? "—"],
    ["Indexing allowed", u.hasNoindex ? <Badge key="n" tone="red">No: noindex detected</Badge> : audited ? "Yes" : "Not audited yet"],
    ["User-declared canonical", u.userDeclaredCanonical ?? u.canonicalUrl ?? "—"],
    ["Google-selected canonical", u.googleCanonical ?? "—"],
    ["Last crawl (Google)", fmtTime(u.lastCrawlTime)],
    ["In a fetched sitemap", u.inSitemap ? "Yes" : "No"],
    ["HTTP status (audit)", audited ? (u.httpStatus || "Unreachable") : "—"],
    ["Last checked", fmtTime(u.lastCheckedAt)],
  ];

  return (
    <div className="drawer" role="dialog" aria-modal="true" aria-label="URL details">
      <div className="row between">
        <h2>URL details</h2>
        <Button size="icon" icon="x" aria-label="Close" onClick={closeAll} />
      </div>
      <p className="break-all my-2.5">{u.url}</p>
      <Note>Data comes from Google’s URL Inspection API and IndexPilot’s own SEO audit. Inspecting only reads status. It does not request indexing.</Note>

      <div className="row mb-3.5">
        <span className={cn("ico", statusTone)}>
          <Icon name={u.status === "indexed" ? "circle-check" : u.status === "error" ? "circle-x" : "clock"} />
        </span>
        <b>{statusLabel}</b>
      </div>

      {rows.map(([k, v]) => (
        <div className="kv" key={k}>
          <span>{k}</span>
          <span>{v}</span>
        </div>
      ))}

      {issues.length > 0 && (
        <>
          <h2 className="mt-4 mb-1.5">SEO issues</h2>
          <div className="list">
            {issues.map((i, n) => (
              <div key={n}>
                <Icon name="triangle-alert" />
                <span>{i.message}</span>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="row my-4">
        <Button variant="primary" icon="search-check" onClick={() => inspectUrls([u.url])}>Inspect (Google)</Button>
        <Button icon="shield-check" onClick={() => runSeoAuditForUrl(u.id)}>SEO audit</Button>
        <Button icon="send" onClick={submitIndexNow}>IndexNow</Button>
        <Button icon="copy" onClick={() => copyText(u.url)}>Copy URL</Button>
      </div>
      {!inspected && <p className="small muted mb-3">This URL has not been inspected by Google yet.</p>}

      <h2>Recent activity</h2>
      <div className="list">
        {history.length === 0 && <div className="muted">No checks recorded yet.</div>}
        {history.map((h) => (
          <div key={h.id}>
            <Icon name="history" />
            <span>{PROVIDER[h.provider] ?? h.provider}</span>
            <span className="spacer" />
            <span className="small muted">{fmtTime(h.createdAt)}</span>
            <Badge tone={h.status === "success" ? "green" : "red"}>{h.status === "success" ? "OK" : "Failed"}</Badge>
          </div>
        ))}
      </div>
    </div>
  );
}
