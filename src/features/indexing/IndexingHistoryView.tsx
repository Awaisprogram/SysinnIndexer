"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Options } from "@/components/ui/Fields";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pager } from "@/components/ui/Pager";
import { useApp } from "@/context/AppContext";
import { useUi } from "@/context/UiContext";
import { useFetch } from "@/hooks/useFetch";
import { api, type HistoryItem } from "@/lib/api";
import { fmtTime } from "@/lib/format";
import { ScansTable } from "../history/HistoryView";

const PROVIDER_LABEL: Record<HistoryItem["provider"], string> = {
  gsc_inspect: "Google inspection",
  seo_audit: "SEO pre-check",
  indexnow: "IndexNow",
  sitemap_submit: "Sitemap submission",
  indexing_api: "Indexing API",
};

function detail(h: HistoryItem): string {
  const d = h.details ?? {};
  if (h.provider === "gsc_inspect") return String(d.coverageState ?? h.responseBody ?? "");
  if (h.provider === "seo_audit") {
    const issues = Array.isArray(d.issues) ? (d.issues as string[]) : [];
    return `HTTP ${h.responseCode ?? "?"}${issues.length ? ` · ${issues.join(", ")}` : " · no issues"}`;
  }
  if (h.provider === "indexing_api") return h.status === "success" ? "Notification accepted by Google (not an indexing guarantee)" : (h.responseBody ?? "");
  return h.responseBody ?? (h.responseCode ? `HTTP ${h.responseCode}` : "");
}

export function IndexingHistoryView() {
  const { site, urlsVersion, state } = useApp();
  const { openDrawer, openModal } = useUi();
  const [tab, setTab] = useState<"activity" | "scans">("activity");
  const [provider, setProvider] = useState("all");
  const [result, setResult] = useState("all");
  const [page, setPage] = useState(1);

  const { data, loading, error, reload } = useFetch(
    () => api.indexingHistory(site.id, { provider, status: result, page: String(page), pageSize: "25" }),
    [site.id, provider, result, page, urlsVersion],
    Boolean(site.id) && tab === "activity",
  );

  return (
    <>
      <PageHeader title="Indexing History" subtitle="Every inspection, SEO check, IndexNow and sitemap submission, plus scan runs">
        {tab === "activity" ? <Button icon="refresh-cw" onClick={reload}>Refresh</Button> : (
          <Button variant="primary" icon="play" disabled={!state.sites.length} onClick={() => openModal({ kind: "scan" })}>Run New Scan</Button>
        )}
      </PageHeader>

      <div className="row mb-3">
        <button type="button" className={`chip ${tab === "activity" ? "on" : ""}`} onClick={() => setTab("activity")}>Activity log</button>
        <button type="button" className={`chip ${tab === "scans" ? "on" : ""}`} onClick={() => setTab("scans")}>Scans</button>
      </div>

      {tab === "scans" ? (
        <ScansTable />
      ) : !site.id ? (
        <div className="card empty">No website yet.</div>
      ) : (
        <div className="card flush">
          <div className="toolbar">
            <select aria-label="Type" value={provider} onChange={(e) => { setProvider(e.target.value); setPage(1); }}>
              <Options options={[["all", "All activity"], ...Object.entries(PROVIDER_LABEL).map(([k, v]): [string, string] => [k, v])]} />
            </select>
            <select aria-label="Result" value={result} onChange={(e) => { setResult(e.target.value); setPage(1); }}>
              <Options options={[["all", "Any result"], ["success", "Success"], ["failed", "Failed"]]} />
            </select>
          </div>
          {error && <div className="empty" role="alert">{error}</div>}
          <DataTable
            columns={["Time", "Type", "URL", "Result", "Details"]}
            isEmpty={!loading && !(data?.items.length)}
            empty="No activity recorded yet."
          >
            {(data?.items ?? []).map((h) => (
              <tr key={h.id}>
                <td>{fmtTime(h.createdAt)}</td>
                <td>{PROVIDER_LABEL[h.provider] ?? h.provider}</td>
                <td className="break-all">
                  {h.urlId ? <button type="button" className="link" onClick={() => openDrawer(h.urlId!)}>{h.url}</button> : h.url}
                </td>
                <td><Badge tone={h.status === "success" ? "green" : "red"}>{h.status === "success" ? "Success" : "Failed"}</Badge></td>
                <td className="small">{detail(h)}</td>
              </tr>
            ))}
          </DataTable>
          {data && <Pager page={data.page} totalPages={data.totalPages} total={data.total} pageSize={data.pageSize} loading={loading} noun="events" onPage={setPage} />}
        </div>
      )}
    </>
  );
}
