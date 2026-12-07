"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Note } from "@/components/ui/Note";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pager } from "@/components/ui/Pager";
import { StatCard } from "@/components/ui/StatCard";
import { useApp } from "@/context/AppContext";
import { useUi } from "@/context/UiContext";
import { useActions } from "@/hooks/useActions";
import { useFetch } from "@/hooks/useFetch";
import { api } from "@/lib/api";
import { SEVERITY_TONE, STATUS } from "@/lib/constants";
import { num } from "@/lib/format";
import { ISSUE_BY_CODE, ISSUE_DEFS } from "@/lib/seo-issues";
import type { StatusKey } from "@/lib/types";

const GOOGLE_STATUSES: StatusKey[] = ["error", "excluded", "crawled", "discovered", "notIndexed"];

export function IssuesView() {
  const router = useRouter();
  const { site, urlsVersion, resetExplorer } = useApp();
  const { openDrawer } = useUi();
  const { startScan } = useActions();
  const [code, setCode] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const issues = useFetch(() => api.indexingIssues(site.id), [site.id, urlsVersion], Boolean(site.id));
  const overview = useFetch(() => api.indexingOverview(site.id), [site.id, urlsVersion], Boolean(site.id));
  const affected = useFetch(
    () => api.listUrls(site.id, { issue: code ?? "", page: String(page), pageSize: "25", sort: "checked" }),
    [site.id, code, page, urlsVersion],
    Boolean(site.id && code),
  );

  if (!site.id) {
    return (
      <>
        <PageHeader title="SEO Issues" subtitle="Add a website first." />
        <div className="card empty">No website yet.</div>
      </>
    );
  }

  const counts = new Map((issues.data?.issues ?? []).map((i) => [i.code, i.count]));
  const audited = overview.data?.seo.audited ?? 0;
  const def = code ? ISSUE_BY_CODE.get(code) : null;

  const viewGoogle = (status: StatusKey) => {
    resetExplorer({ status });
    router.push("/urls");
  };

  return (
    <>
      <PageHeader title="SEO Issues" subtitle={`Problems that may prevent Google from indexing pages on ${site.domain}`}>
        <Button variant="primary" icon="shield-check" onClick={() => startScan("SEO audit")}>Run SEO pre-check</Button>
      </PageHeader>

      <div className="grid g4">
        <StatCard label="URLs that may not index" value={overview.data?.seo.blockingUrls ?? 0} icon="triangle-alert" tone="red" hint="Blocking issues found" />
        <StatCard label="URLs with any issue" value={overview.data?.seo.urlsWithIssues ?? 0} icon="files" tone="orange" />
        <StatCard label="Pre-checked URLs" value={audited} icon="shield-check" tone="blue" hint={overview.data ? `of ${num(overview.data.totals.total)}` : undefined} />
        <StatCard label="Errors reported by Google" value={overview.data?.totals.error ?? 0} icon="circle-x" tone="red" />
      </div>

      {audited === 0 && (
        <Note>
          No URL has been pre-checked yet. Run the SEO pre-check (robots.txt, status code, redirects, meta robots, canonical, thin and duplicate content).
          Google inspections run it automatically as well.
        </Note>
      )}

      <div className="head mt-2"><h2>Pre-indexing checks</h2></div>
      <div className="card flush">
        <DataTable columns={["Check", "Severity", "Can block indexing", "Affected URLs", ""]} isEmpty={false}>
          {ISSUE_DEFS.map((d) => {
            const n = counts.get(d.code) ?? 0;
            return (
              <tr key={d.code}>
                <td><b>{d.label}</b></td>
                <td><Badge tone={SEVERITY_TONE[d.severity]}>{d.severity}</Badge></td>
                <td>{d.blocking ? <Badge tone="red">Yes</Badge> : "No"}</td>
                <td>{audited === 0 ? <span className="muted">Not scanned</span> : n > 0 ? num(n) : <Badge tone="green">None</Badge>}</td>
                <td>
                  <Button size="sm" icon="arrow-right" disabled={n === 0} onClick={() => { setCode(d.code); setPage(1); }}>View URLs</Button>
                </td>
              </tr>
            );
          })}
        </DataTable>
      </div>

      {def && (
        <div className="card">
          <div className="row between">
            <h2>{def.label}</h2>
            <Button size="sm" icon="x" aria-label="Close" onClick={() => setCode(null)} />
          </div>
          <p className="my-2">{def.fix}</p>
          <DataTable columns={["URL", "HTTP", "Google status", "Detail"]} isEmpty={!affected.loading && !(affected.data?.items.length)}>
            {(affected.data?.items ?? []).map((u) => (
              <tr key={u.id}>
                <td className="break-all"><button type="button" className="link" onClick={() => openDrawer(u.id)}>{u.path}</button></td>
                <td>{u.httpStatus || "—"}</td>
                <td><StatusBadge status={u.status} /></td>
                <td className="small">{(u.seoIssues ?? []).find((i) => i.code === code)?.message ?? ""}</td>
              </tr>
            ))}
          </DataTable>
          {affected.data && (
            <Pager page={affected.data.page} totalPages={affected.data.totalPages} total={affected.data.total} pageSize={affected.data.pageSize}
              loading={affected.loading} noun="URLs" onPage={setPage} />
          )}
        </div>
      )}

      <div className="head mt-4"><h2>Reported by Google (URL Inspection)</h2></div>
      <div className="card flush">
        <DataTable columns={["Status", "URLs", ""]} isEmpty={false}>
          {GOOGLE_STATUSES.map((s) => (
            <tr key={s}>
              <td><b>{STATUS[s][0]}</b></td>
              <td>{num(site.counts[s])}</td>
              <td><Button size="sm" icon="arrow-right" disabled={!site.counts[s]} onClick={() => viewGoogle(s)}>View URLs</Button></td>
            </tr>
          ))}
        </DataTable>
      </div>
    </>
  );
}
