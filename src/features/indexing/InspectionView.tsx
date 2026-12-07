"use client";

import { useState } from "react";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Options } from "@/components/ui/Fields";
import { Note } from "@/components/ui/Note";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pager } from "@/components/ui/Pager";
import { useApp } from "@/context/AppContext";
import { useUi } from "@/context/UiContext";
import { errMsg } from "@/hooks/useActions";
import { useFetch } from "@/hooks/useFetch";
import { api, type InspectResult } from "@/lib/api";
import { STATUS } from "@/lib/constants";
import { fmtDate, fmtTime, num } from "@/lib/format";

type Row = InspectResult & {
  urlId?: number;
  coverageState?: string;
  indexingVerdict?: string;
  lastCrawlTime?: string | null;
  googleCanonical?: string | null;
  userDeclaredCanonical?: string | null;
  robotsTxtState?: string | null;
  pageFetchState?: string | null;
};

const differs = (a?: string | null, b?: string | null) => Boolean(a && b && a.replace(/\/$/, "") !== b.replace(/\/$/, ""));

export function InspectionView() {
  const { site, state, urlsVersion, refresh, refreshUrls } = useApp();
  const { openDrawer, toast } = useUi();
  const [input, setInput] = useState("");
  const [results, setResults] = useState<Row[]>([]);
  const [status, setStatus] = useState("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const list = useFetch(
    () =>
      api.listUrls(site.id, {
        inspected: "yes",
        sort: "checked",
        page: String(page),
        pageSize: state.settings.pageSize,
        status,
        ...(q.trim() ? { q: q.trim() } : {}),
      }),
    [site.id, page, status, q, state.settings.pageSize, urlsVersion],
    Boolean(site.id),
  );

  const inspect = async (urls: string[]) => {
    if (!site.connected) return toast("Link a Search Console property first (Integrations).");
    try {
      const res = await api.inspectUrls(site.id, urls);
      setResults(res.results as Row[]);
      await Promise.all([refresh(), refreshUrls()]);
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const run = () => {
    const urls = input.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!urls.length) return toast("Enter at least one URL or path.");
    if (urls.length > 10) return toast("Up to 10 URLs per run here. Use the Processing Queue for more.");
    return inspect(urls);
  };

  const queueUninspected = async () => {
    try {
      const r = await api.queueAction(site.id, "enqueue_uninspected");
      toast(r.message);
      await refresh();
    } catch (e) {
      toast(errMsg(e));
    }
  };

  if (!site.id) {
    return (
      <>
        <PageHeader title="URL Inspection" subtitle="Add a website first." />
        <div className="card empty">No website yet.</div>
      </>
    );
  }

  const data = list.data;
  return (
    <>
      <PageHeader title="URL Inspection" subtitle={`What Google reports for URLs on ${site.domain}`}>
        <Button icon="layers" disabled={!site.connected} onClick={queueUninspected}>Queue all uninspected ({num(site.counts.unknown)})</Button>
      </PageHeader>

      {!site.connected && <Note>Link a Search Console property in Integrations to inspect URLs.</Note>}

      <div className="card">
        <h2 className="mb-2">Inspect now</h2>
        <label className="field">
          URLs or paths (one per line, max 10). New URLs are added to this website.
          <textarea rows={4} value={input} onChange={(e) => setInput(e.target.value)} placeholder={"/\n/blog/new-post\nhttps://" + site.domain + "/pricing"} />
        </label>
        <Button variant="primary" icon="search-check" disabled={!site.connected} onClick={run}>Inspect with Google</Button>
      </div>

      {results.length > 0 && (
        <div className="card flush">
          <DataTable columns={["URL", "Status", "Coverage", "Last crawl", "Google canonical", "User-declared canonical", "Fetch / robots"]} isEmpty={false}>
            {results.map((r) => (
              <tr key={r.url}>
                <td className="break-all">{r.urlId ? <button type="button" className="link" onClick={() => openDrawer(r.urlId!)}>{r.url}</button> : r.url}</td>
                {r.ok ? (
                  <>
                    <td><StatusBadge status={r.status as keyof typeof STATUS} /></td>
                    <td>{r.coverageState}<div className="small muted">{r.indexingVerdict}</div></td>
                    <td>{fmtTime(r.lastCrawlTime)}</td>
                    <td className="break-all small">{r.googleCanonical ?? "—"}</td>
                    <td className="break-all small">
                      {r.userDeclaredCanonical ?? "—"} {differs(r.googleCanonical, r.userDeclaredCanonical) && <Badge tone="orange">Differs</Badge>}
                    </td>
                    <td className="small">{r.pageFetchState ?? "—"}<div className="muted">{r.robotsTxtState ?? ""}</div></td>
                  </>
                ) : (
                  <td colSpan={6} style={{ color: "var(--red)" }}>{r.error}</td>
                )}
              </tr>
            ))}
          </DataTable>
        </div>
      )}

      <div className="head mt-4"><h2>Inspected URLs</h2></div>
      <div className="card flush">
        <div className="toolbar">
          <input placeholder="Search by URL" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <Options options={[["all", "All statuses"], ...Object.entries(STATUS).filter(([k]) => k !== "unknown").map(([k, v]): [string, string] => [k, v[0]])]} />
          </select>
        </div>
        {list.error && <div className="empty" role="alert">{list.error}</div>}
        <DataTable
          columns={["URL", "Status", "Coverage", "Last crawled (Google)", "Google canonical", "User-declared canonical", "Inspected", ""]}
          isEmpty={!list.loading && !(data?.items.length)}
          empty="No inspected URLs yet. Inspect a URL above or queue URLs for inspection."
        >
          {(data?.items ?? []).map((u) => (
            <tr key={u.id}>
              <td className="break-all"><button type="button" className="link" onClick={() => openDrawer(u.id)}>{u.path}</button></td>
              <td><StatusBadge status={u.status} /></td>
              <td className="small">{u.coverageState ?? "—"}</td>
              <td>{fmtDate(u.lastCrawlTime)}</td>
              <td className="break-all small">{u.googleCanonical ?? "—"}</td>
              <td className="break-all small">
                {u.userDeclaredCanonical ?? "—"} {differs(u.googleCanonical, u.userDeclaredCanonical) && <Badge tone="orange">Differs</Badge>}
              </td>
              <td>{fmtTime(u.lastCheckedAt)}</td>
              <td><Button size="sm" icon="refresh-cw" disabled={!site.connected} onClick={() => inspect([u.url])}>Again</Button></td>
            </tr>
          ))}
        </DataTable>
        {data && <Pager page={data.page} totalPages={data.totalPages} total={data.total} pageSize={data.pageSize} loading={list.loading} noun="URLs" onPage={setPage} />}
      </div>
    </>
  );
}
