"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ActivityChart, ProgressChart } from "@/components/charts/IndexingCharts";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Note } from "@/components/ui/Note";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatCard } from "@/components/ui/StatCard";
import { useApp } from "@/context/AppContext";
import { useActions } from "@/hooks/useActions";
import { useFetch } from "@/hooks/useFetch";
import { api } from "@/lib/api";
import { fmtTime, num, pct } from "@/lib/format";

export function IndexingOverviewView() {
  const router = useRouter();
  const { site, urlsVersion, state } = useApp();
  const { startScan } = useActions();
  const { data, loading, error, reload } = useFetch(() => api.indexingOverview(site.id), [site.id, urlsVersion, state.scans.length], Boolean(site.id));

  if (!site.id) {
    return (
      <>
        <PageHeader title="Google Indexing Manager" subtitle="Add a website to get started." />
        <div className="card empty">No website yet. Add one on the Websites page.</div>
      </>
    );
  }

  const t = data?.totals;
  const q = data?.quota;
  const sm = data?.sitemaps;
  const quotaPct = q && q.limit ? Math.min(100, Math.round((q.used / q.limit) * 100)) : 0;

  return (
    <>
      <PageHeader title="Google Indexing Manager" subtitle={`Indexing status of ${site.domain}, as reported by Google Search Console`}>
        <Button icon="refresh-cw" onClick={reload}>Refresh</Button>
        <Button icon="upload" onClick={() => router.push("/indexing/import")}>Import URLs</Button>
        <Button variant="primary" icon="play" disabled={!site.connected} onClick={() => startScan("URL inspection")}>Inspect URLs</Button>
      </PageHeader>

      {!site.connected && (
        <Note>
          Google inspection is off until a Search Console property is linked to this website.{" "}
          <Link href="/integrations" className="link">Open Integrations</Link>.
        </Note>
      )}
      {error && <div className="empty" role="alert">{error}</div>}

      <div className="grid g4">
        <StatCard label="Total URLs discovered" value={t?.total ?? 0} icon="files" hint={t ? `${num(t.inspected)} inspected by Google` : undefined} />
        <StatCard label="Indexed" value={t?.indexed ?? 0} icon="circle-check" tone="green" hint={t ? `${pct(t.indexed, t.total)} of total` : undefined} />
        <StatCard label="Not indexed" value={t?.notIndexed ?? 0} icon="clock" tone="orange" hint="Crawled / discovered, not indexed" />
        <StatCard label="Excluded" value={t?.excluded ?? 0} icon="layers" tone="orange" hint="noindex, robots.txt, duplicates, redirects" />
      </div>
      <div className="grid g4">
        <StatCard label="Errors (Google)" value={t?.error ?? 0} icon="circle-x" tone="red" hint="404, 5xx, soft 404, redirect errors" />
        <StatCard label="Pending inspections" value={data?.queue.pendingInspections ?? 0} icon="clock" tone="blue" hint={data ? `${num(data.queue.failed)} failed jobs` : undefined} />
        <StatCard label="URLs with SEO errors" value={data?.seo.blockingUrls ?? 0} icon="triangle-alert" tone="red" hint={data ? `${num(data.seo.urlsWithIssues)} URLs have any issue` : undefined} />
        <StatCard
          label="Sitemaps submitted to Google"
          value={sm ? `${sm.submitted} / ${sm.total}` : "0 / 0"}
          icon="map"
          tone={sm && (sm.errors || sm.warnings) ? "orange" : "green"}
          hint={sm ? `${sm.processed} processed · ${sm.pending} waiting · ${sm.errors} errors` : undefined}
        />
      </div>

      <div className="grid g2">
        <div className="card">
          <h2 className="mb-3">Indexing progress · last 30 days</h2>
          <ProgressChart daily={data?.daily ?? []} />
        </div>
        <div className="card">
          <h2 className="mb-3">Daily inspection activity</h2>
          <ActivityChart daily={data?.daily ?? []} limit={q?.limit ?? 200} />
        </div>
      </div>

      <div className="grid g2">
        <div className="card">
          <h2 className="mb-2">Daily inspection quota</h2>
          <div className="row between small">
            <span>{num(q?.used ?? 0)} used today</span>
            <span className="muted">limit {num(q?.limit ?? 0)} · {num(q?.remaining ?? 0)} left</span>
          </div>
          <div className="progress my-2"><i style={{ width: `${quotaPct}%` }} /></div>
          <p className="small muted">
            Google allows about 2,000 URL inspections per property per day. The limit is configurable in{" "}
            <Link href="/indexing/queue" className="link">Processing Queue</Link>.
          </p>
        </div>
        <div className="card">
          <h2 className="mb-2">Automatic re-inspection</h2>
          <div className="kv"><span>Frequency</span><span><Badge tone={data?.schedule.frequency === "Manual only" ? "orange" : "green"}>{data?.schedule.frequency ?? "—"}</Badge></span></div>
          <div className="kv"><span>Next scheduled run</span><span>{data ? fmtTime(data.schedule.nextRun) : "—"}</span></div>
          <div className="kv"><span>Last inspection</span><span>{fmtTime(data?.lastInspectedAt)}</span></div>
          <div className="kv"><span>Pre-checked (SEO)</span><span>{num(data?.seo.audited ?? 0)} URLs</span></div>
        </div>
      </div>

      <Note>
        Submitting a sitemap or inspecting a URL does not make Google index it. Google decides what to index and when. IndexPilot only reports status and
        flags problems that may prevent indexing.
      </Note>
      {loading && !data && <div className="empty">Loading…</div>}
    </>
  );
}
