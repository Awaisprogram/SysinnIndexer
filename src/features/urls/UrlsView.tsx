"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Options } from "@/components/ui/Fields";
import { PageHeader } from "@/components/ui/PageHeader";
import { useApp } from "@/context/AppContext";
import { useUi } from "@/context/UiContext";
import { useActions } from "@/hooks/useActions";
import { STATUS } from "@/lib/constants";
import type { StatusKey } from "@/lib/types";
import { UrlTable } from "./UrlTable";

export function UrlsView() {
  const { state, site, urls, filters, setFilters, resetExplorer } = useApp();
  const siteMaps = state.sitemaps.filter((m) => m.site === site.id);
  const { openModal } = useUi();
  const { exportCsv } = useActions();

  // Debounced server-side search (also picks up the top-bar search).
  const [qInput, setQInput] = useState(filters.q);
  useEffect(() => setQInput(filters.q), [filters.q]);
  useEffect(() => {
    if (qInput === filters.q) return;
    const t = setTimeout(() => setFilters({ q: qInput, page: 1 }), 300);
    return () => clearTimeout(t);
  }, [qInput, filters.q, setFilters]);

  const categories = useMemo(() => {
    const set = new Set<string>(urls.map((u) => u.category));
    if (filters.category !== "all") set.add(filters.category);
    return [...set].sort();
  }, [urls, filters.category]);

  /** Changing a filter returns to page 1 and clears the selection. */
  const change = (patch: Partial<typeof filters>) => resetExplorer({ ...filters, ...patch, page: 1 });

  return (
    <>
      <PageHeader title="URL Explorer" subtitle={`Discovered URLs on ${site.domain}`}>
        <Button icon="upload" disabled={!site.id} onClick={() => openModal({ kind: "importUrls" })}>Add URLs</Button>
        <Button icon="download" onClick={exportCsv}>Export CSV</Button>
      </PageHeader>

      <div className="card flush">
        <div className="toolbar">
          <input placeholder="Search by URL" className="min-w-[220px]" value={qInput} onChange={(e) => setQInput(e.target.value)} />
          <select aria-label="Status" value={filters.status} onChange={(e) => change({ status: e.target.value as "all" | StatusKey })}>
            <Options options={[["all", "All statuses"], ...Object.entries(STATUS).map(([k, v]): [string, string] => [k, v[0]])]} />
          </select>
          <select aria-label="Category" value={filters.category} onChange={(e) => change({ category: e.target.value })}>
            <Options options={[["all", "All categories"], ...categories.map((c): [string, string] => [c, c])]} />
          </select>
          <select aria-label="Sitemap" value={filters.sitemapId} onChange={(e) => change({ sitemapId: e.target.value })}>
            <Options options={[["all", "All sources"], ["none", "Not from a sitemap"], ...siteMaps.map((m): [string, string] => [String(m.id), new URL(m.url).pathname])]} />
          </select>
          <select aria-label="Priority" value={filters.priority} onChange={(e) => change({ priority: e.target.value })}>
            <Options options={[["all", "All priorities"], "High", "Medium", "Low"]} />
          </select>
          <Button size="sm" icon="rotate-ccw" onClick={() => resetExplorer()}>Reset</Button>
        </div>
        <UrlTable />
      </div>
    </>
  );
}
