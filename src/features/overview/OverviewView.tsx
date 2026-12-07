"use client";

import { useRouter } from "next/navigation";
import { DonutChart } from "@/components/charts/DonutChart";
import { TrendChart } from "@/components/charts/TrendChart";
import { Button } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { PageHeader } from "@/components/ui/PageHeader";
import { useApp } from "@/context/AppContext";
import { useUi } from "@/context/UiContext";
import { useActions } from "@/hooks/useActions";
import { cn, fmtTime, notIndexed, num, pct, total } from "@/lib/format";
import type { Tone } from "@/lib/types";

interface StatCardProps {
  label: string;
  n: number;
  t: number;
  icon: IconName;
  color: Tone;
}

function StatCard({ label, n, t, icon, color }: StatCardProps) {
  return (
    <div className="card stat">
      <div className="row between">
        <span className="muted">{label}</span>
        <span className={cn("ico", color)}>
          <Icon name={icon} />
        </span>
      </div>
      <b>{num(n)}</b>
      <div className="small muted">{pct(n, t)} of total</div>
    </div>
  );
}

export function OverviewView() {
  const router = useRouter();
  const { state, site } = useApp();
  const { openModal } = useUi();
  const { exportCsv, startScan } = useActions();
  const siteReady = Boolean(site.id);

  const t = total(site);
  const c = site.counts;
  const activity = state.activity.filter((a) => a.site === site.id).slice(0, 5);

  if (!siteReady) {
    return (
      <>
        <PageHeader title="Overview" subtitle="Welcome to IndexPilot" />
        <div className="card empty">
          <p className="mb-3">You have no website yet. Add your first one to start monitoring indexing.</p>
          <Button variant="primary" icon="plus" onClick={() => openModal({ kind: "addSite" })}>Add Website</Button>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Overview" subtitle={`${site.domain} · ${site.platform} · Last scan ${site.lastScan ? fmtTime(site.lastScan) : "never"}`}>
        <Button icon="download" onClick={exportCsv}>Export CSV</Button>
        <Button variant="primary" icon="play" disabled={!siteReady} onClick={() => startScan()}>Run Full Scan</Button>
      </PageHeader>

      <div className="grid g4">
        <StatCard label="Total URLs" n={t} t={t} icon="files" color="" />
        <StatCard label="Indexed" n={c.indexed} t={t} icon="circle-check" color="green" />
        <StatCard label="Not Indexed" n={notIndexed(site)} t={t} icon="clock" color="orange" />
        <StatCard label="Errors" n={c.error} t={t} icon="circle-x" color="red" />
      </div>

      <div className="grid g12">
        <div className="card">
          <h2>Indexing distribution</h2>
          <DonutChart />
        </div>
        <div className="card">
          <h2>Indexing trend · last 30 days</h2>
          <TrendChart />
        </div>
      </div>

      <div className="grid g21">
        <div className="card">
          <h2>Recent Activity</h2>
          <div className="list">
            {activity.length ? (
              activity.map((a, i) => (
                <div key={i}>
                  <span className={cn("ico", a.color)}>
                    <Icon name={a.icon} />
                  </span>
                  <div>
                    {a.text}
                    <div className="small muted">{fmtTime(a.at)}</div>
                  </div>
                </div>
              ))
            ) : (
              <div className="muted">No activity yet.</div>
            )}
          </div>
        </div>

        <div className="card">
          <h2 className="mb-3">Quick Actions</h2>
          <div className="grid gap-2 mb-0">
            <Button icon="upload" disabled={!siteReady} onClick={() => openModal({ kind: "sitemap" })}>Import Sitemap</Button>
            <Button icon="play" disabled={!siteReady} onClick={() => startScan()}>Run Full Scan</Button>
            <Button icon="search" disabled={!siteReady} onClick={() => openModal({ kind: "inspect" })}>Inspect URL</Button>
            <Button icon="plug" onClick={() => router.push("/integrations")}>Integrations (Google, IndexNow)</Button>
          </div>
        </div>
      </div>
    </>
  );
}
