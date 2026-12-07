"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Field, Options, SelectField } from "@/components/ui/Fields";
import { Note } from "@/components/ui/Note";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pager } from "@/components/ui/Pager";
import { StatCard } from "@/components/ui/StatCard";
import { useApp } from "@/context/AppContext";
import { useUi } from "@/context/UiContext";
import { errMsg, useActions } from "@/hooks/useActions";
import { useFetch } from "@/hooks/useFetch";
import { api, type QueueItem, type QueueOp } from "@/lib/api";
import { fmtTime, num } from "@/lib/format";
import type { Tone } from "@/lib/types";

const ACTION_LABEL: Record<QueueItem["action"], string> = {
  gsc_inspect: "Google inspection",
  seo_audit: "SEO pre-check",
  indexnow_submit: "IndexNow",
  indexing_api: "Indexing API",
};
const STATUS_TONE: Record<QueueItem["status"], Tone> = { pending: "blue", processing: "orange", completed: "green", failed: "red" };

export function QueueView() {
  const { site, urlsVersion, refresh } = useApp();
  const { openDrawer, toast } = useUi();
  const { runQueue, summary, confirmIndexingApi } = useActions();
  const [status, setStatus] = useState("all");
  const [action, setAction] = useState("all");
  const [page, setPage] = useState(1);

  const { data, loading, error, reload } = useFetch(
    () => api.listQueue(site.id, { status, action, page: String(page), pageSize: "25" }),
    [site.id, status, action, page, urlsVersion],
    Boolean(site.id),
  );

  // keep the numbers fresh while jobs are waiting or running
  const active = (data?.counts.pending ?? 0) + (data?.counts.processing ?? 0) > 0;
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => void reload(), 10_000);
    return () => clearInterval(t);
  }, [active, reload]);

  if (!site.id) {
    return (
      <>
        <PageHeader title="Processing Queue" subtitle="Add a website first." />
        <div className="card empty">No website yet.</div>
      </>
    );
  }

  const op = async (name: QueueOp, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    try {
      const r = await api.queueAction(site.id, name);
      toast(r.message);
      setPage(1);
      await Promise.all([reload(), refresh()]);
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const processNow = async () => {
    try {
      const r = await runQueue({ websiteId: site.id });
      toast(summary(r, "Queue"));
      await reload();
    } catch (e) {
      toast(errMsg(e));
      await reload();
    }
  };

  const saveLimits = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api.updateSettings({ dailyLimit: Number(f.get("dailyLimit")), frequency: String(f.get("frequency")) });
      toast("Queue settings saved.");
      await Promise.all([reload(), refresh()]);
    } catch (err) {
      toast(errMsg(err));
    }
  };

  const c = data?.counts;
  const quota = data?.quota;
  const quotaPct = quota && quota.limit ? Math.min(100, Math.round((quota.used / quota.limit) * 100)) : 0;

  return (
    <>
      <PageHeader title="Processing Queue" subtitle={`Background jobs for ${site.domain}`}>
        <Button icon="refresh-cw" onClick={reload}>Refresh</Button>
        <Button variant="primary" icon="play" disabled={!c?.dueNow} onClick={processNow}>Process now ({num(c?.dueNow ?? 0)} due)</Button>
      </PageHeader>

      {error && <div className="empty" role="alert">{error}</div>}

      <div className="grid g4">
        <StatCard label="Pending" value={c?.pending ?? 0} icon="clock" tone="blue" hint={c ? `${num(c.dueNow)} due now` : undefined} />
        <StatCard label="Processing" value={c?.processing ?? 0} icon="activity" tone="orange" />
        <StatCard label="Completed" value={c?.completed ?? 0} icon="circle-check" tone="green" />
        <StatCard label="Failed" value={c?.failed ?? 0} icon="circle-x" tone="red" hint="Retried up to 3 times automatically" />
      </div>

      <div className="grid g2">
        <div className="card">
          <h2 className="mb-2">Daily Google inspection limit</h2>
          <div className="row between small">
            <span>{num(quota?.used ?? 0)} used today ({quota?.date})</span>
            <span className="muted">{num(quota?.remaining ?? 0)} left</span>
          </div>
          <div className="progress my-2"><i style={{ width: `${quotaPct}%` }} /></div>
          <form key={`${quota?.limit}-${data?.schedule.frequency}`} onSubmit={saveLimits}>
            <div className="grid g2">
              <Field label="Daily limit (1-2000, default 200)" name="dailyLimit" type="number" min={1} max={2000} defaultValue={quota?.limit ?? 200} required />
              <SelectField label="Automatic re-inspection" name="frequency" defaultValue={data?.schedule.frequency ?? "Daily"} options={["Manual only", "Daily", "Weekly", "Monthly"]} />
            </div>
            <Button type="submit" icon="save">Save</Button>
          </form>
          <p className="small muted mt-2">
            Jobs over the limit wait for the next day instead of failing. Google itself allows about 2,000 inspections / property / day and 600 / minute.
            Scheduled runs happen daily around 02:00 UTC. <Link href="/settings" className="link">More settings</Link>
          </p>
        </div>

        <div className="card">
          <h2 className="mb-2">Add or clean up jobs</h2>
          <div className="row">
            <Button icon="layers" disabled={!site.connected} onClick={() => op("enqueue_uninspected")}>Queue uninspected URLs</Button>
            <Button icon="refresh-cw" disabled={!site.connected} onClick={() => op("enqueue_stale")}>Queue stale URLs</Button>
            <Button icon="shield-check" onClick={() => op("enqueue_unaudited")}>Queue SEO pre-check</Button>
          </div>
          <div className="row mt-3">
            <Button icon="rotate-ccw" disabled={!c?.failed} onClick={() => op("retry_failed")}>Retry failed</Button>
            <Button icon="x" disabled={!c?.pending} onClick={() => op("cancel_pending", "Cancel all pending jobs of this website?")}>Cancel pending</Button>
            <Button icon="trash-2" disabled={!c?.completed && !c?.failed} onClick={() => op("clear_finished", "Remove all completed and failed jobs from the list?")}>Clear finished</Button>
          </div>
          <p className="small muted mt-3">A URL can only have one active job per action, so duplicates are never created.</p>
          {!site.connected && <p className="small muted">Google jobs need a linked Search Console property (Integrations).</p>}
        </div>
      </div>

      {data && (
        <div className="card">
          <div className="row between">
            <h2>Google Indexing API <Badge tone="orange">advanced, optional</Badge></h2>
            <Badge tone={data.indexingApi.enabled ? "green" : ""}>{data.indexingApi.enabled ? "Enabled" : "Off"}</Badge>
          </div>
          <p className="small my-2">
            Google supports this API officially only for <b>JobPosting</b> and <b>livestream</b> pages. On other pages a request can be accepted
            and still ignored, it does not guarantee crawling or indexing, and Google may restrict the project.
          </p>
          {data.indexingApi.enabled ? (
            <>
              <div className="row between small">
                <span>{num(data.indexingApi.used)} of {num(data.indexingApi.limit)} requests used today (whole Google Cloud project, UTC day)</span>
                <span className="muted">{num(data.indexingApi.remaining)} left</span>
              </div>
              <div className="progress my-2"><i style={{ width: `${Math.min(100, Math.round((data.indexingApi.used / Math.max(1, data.indexingApi.limit)) * 100))}%` }} /></div>
              <Button
                icon="send"
                disabled={!data.indexingApi.remaining}
                onClick={() => confirmIndexingApi(data.indexingApi.remaining) && op("enqueue_indexing_api")}
              >
                Queue not-yet-submitted URLs (up to {num(data.indexingApi.remaining)})
              </Button>
              <p className="small muted mt-2">Needs the service account added as Owner of this property in Search Console. A 403 stops the run with a clear message.</p>
            </>
          ) : (
            <p className="small muted">
              Off. To enable it set <code>INDEXING_API_ENABLED=true</code> and <code>GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON</code> on the server (see README).
            </p>
          )}
        </div>
      )}

      <div className="card flush">
        <div className="toolbar">
          <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <Options options={[["all", "All statuses"], "pending", "processing", "completed", "failed"]} />
          </select>
          <select aria-label="Job type" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
            <Options options={[["all", "All job types"], ["gsc_inspect", "Google inspection"], ["seo_audit", "SEO pre-check"], ["indexnow_submit", "IndexNow"], ["indexing_api", "Indexing API"]]} />
          </select>
        </div>
        <DataTable
          columns={["URL", "Job", "Status", "Attempts", "Scheduled", "Finished", "Last error"]}
          isEmpty={!loading && !(data?.items.length)}
          empty="The queue is empty."
        >
          {(data?.items ?? []).map((j) => (
            <tr key={j.id}>
              <td className="break-all"><button type="button" className="link" onClick={() => openDrawer(j.urlId)}>{new URL(j.url).pathname}</button></td>
              <td>{ACTION_LABEL[j.action]}</td>
              <td><Badge tone={STATUS_TONE[j.status]}>{j.status}</Badge></td>
              <td>{j.attempts} / {j.maxAttempts}</td>
              <td>{fmtTime(j.scheduledFor)}</td>
              <td>{fmtTime(j.processedAt)}</td>
              <td className="small" style={{ color: j.lastError ? "var(--red)" : undefined }}>{j.lastError ?? "—"}</td>
            </tr>
          ))}
        </DataTable>
        {data && <Pager page={data.page} totalPages={data.totalPages} total={data.total} pageSize={data.pageSize} loading={loading} noun="jobs" onPage={setPage} />}
      </div>
      <Note>Processing runs in small batches on the server. “Process now” runs due jobs immediately; the daily cron continues the rest automatically.</Note>
    </>
  );
}
