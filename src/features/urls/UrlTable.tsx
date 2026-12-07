"use client";

import { useEffect, useState } from "react";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { useApp } from "@/context/AppContext";
import { useUi } from "@/context/UiContext";
import { errMsg, useActions } from "@/hooks/useActions";
import { api, type UrlPage } from "@/lib/api";
import { fmtDate, num } from "@/lib/format";

/** Server-side pagination, filtering and search: only the visible page is fetched. */
export function UrlTable() {
  const { state, site, filters, setFilters, selected, setSelected, clearSelected, urlsVersion } = useApp();
  const { openDrawer } = useUi();
  const { bulkInspect, bulkSeoAudit, bulkIndexNow, bulkIndexingApi, bulkDelete } = useActions();

  const [data, setData] = useState<UrlPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!site.id) {
      setData(null);
      return;
    }
    let active = true;
    setLoading(true);
    const params: Record<string, string> = {
      page: String(filters.page),
      pageSize: state.settings.pageSize,
      status: filters.status,
      category: filters.category,
      priority: filters.priority,
    };
    if (filters.q.trim()) params.q = filters.q.trim();
    if (filters.sitemapId !== "all") params.sitemapId = filters.sitemapId;
    api
      .listUrls(site.id, params)
      .then((res) => {
        if (!active) return;
        setData(res);
        setError("");
        // Page no longer exists (e.g. after deleting rows): go to the last one.
        if (res.page > res.totalPages) setFilters({ page: res.totalPages });
      })
      .catch((e) => active && setError(errMsg(e)))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [site.id, filters, state.settings.pageSize, urlsVersion, setFilters]);

  const rows = data?.items ?? [];
  const total = data?.total ?? 0;
  const size = data?.pageSize ?? +state.settings.pageSize;
  const page = data?.page ?? 1;
  const pages = data?.totalPages ?? 1;
  const allOnPage = rows.length > 0 && rows.every((u) => selected.has(u.id));

  return (
    <>
      {selected.size > 0 && (
        <div className="toolbar">
          <b>{selected.size} selected</b>
          <Button size="sm" variant="primary" icon="search-check" onClick={bulkInspect}>Inspect (Google)</Button>
          <Button size="sm" icon="shield-check" onClick={bulkSeoAudit}>SEO audit</Button>
          <Button size="sm" icon="send" onClick={bulkIndexNow}>IndexNow</Button>
          {state.features.indexingApi && <Button size="sm" icon="send" onClick={bulkIndexingApi}>Indexing API</Button>}
          <Button size="sm" icon="trash-2" onClick={bulkDelete}>Delete</Button>
          <Button size="sm" icon="x" onClick={clearSelected}>Clear</Button>
        </div>
      )}

      {error && <div className="empty" role="alert">{error}</div>}

      <DataTable
        columns={[
          <input
            key="all"
            type="checkbox"
            checked={allOnPage}
            aria-label="Select page"
            onChange={(e) => setSelected(rows.map((u) => u.id), e.target.checked)}
          />,
          "URL", "Category", "Indexing Status", "Last Crawled", "Last Checked", "Priority", "Actions",
        ]}
        isEmpty={!loading && !rows.length}
        empty="No URLs match. Adjust the filters, add URLs or import a sitemap."
      >
        {rows.map((u) => (
          <tr key={u.id}>
            <td>
              <input
                type="checkbox"
                checked={selected.has(u.id)}
                aria-label={`Select ${u.path}`}
                onChange={(e) => setSelected([u.id], e.target.checked)}
              />
            </td>
            <td>
              <button type="button" className="link" onClick={() => openDrawer(u.id)}>{u.path}</button>
            </td>
            <td>{u.category}</td>
            <td><StatusBadge status={u.status} /></td>
            <td>{fmtDate(u.lastCrawlTime)}</td>
            <td>{fmtDate(u.lastCheckedAt)}</td>
            <td><Badge tone={u.priority === "High" ? "red" : u.priority === "Medium" ? "orange" : ""}>{u.priority}</Badge></td>
            <td><Button size="sm" icon="eye" onClick={() => openDrawer(u.id)}>Details</Button></td>
          </tr>
        ))}
      </DataTable>

      <div className="pager">
        <span className="muted">
          {loading && !data ? "Loading…" : `${total ? num((page - 1) * size + 1) : 0}–${num(Math.min(page * size, total))} of ${num(total)} URLs`}
        </span>
        <div className="row">
          <Button size="sm" icon="chevron-left" disabled={page <= 1 || loading} onClick={() => setFilters({ page: Math.max(1, page - 1) })}>Previous</Button>
          <span className="small">Page {page} of {pages}</span>
          <Button size="sm" icon="chevron-right" disabled={page >= pages || loading} onClick={() => setFilters({ page: page + 1 })}>Next</Button>
        </div>
      </div>
    </>
  );
}
