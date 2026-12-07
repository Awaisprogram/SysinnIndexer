"use client";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { useApp } from "@/context/AppContext";
import { useUi } from "@/context/UiContext";
import { useActions } from "@/hooks/useActions";
import { fmtTime, num, pct, total } from "@/lib/format";

export function WebsitesView() {
  const { state } = useApp();
  const { openModal } = useUi();
  const { openSite, removeSite } = useActions();

  return (
    <>
      <PageHeader title="Websites" subtitle="Manage monitored properties across any platform">
        <Button variant="primary" icon="plus" onClick={() => openModal({ kind: "addSite" })}>Add Website</Button>
      </PageHeader>

      <div className="card flush">
        <DataTable
          columns={["Website", "Platform/CMS", "Total URLs", "Indexed URLs", "Last Scan", "Search Console", "Actions"]}
          isEmpty={!state.sites.length}
          empty="No websites yet. Click “Add Website” to start."
        >
          {state.sites.map((s) => (
            <tr key={s.id}>
              <td>
                <b>{s.name}</b>
                <div className="small muted">{s.domain}</div>
              </td>
              <td>{s.platform}</td>
              <td>{num(total(s))}</td>
              <td>
                {num(s.counts.indexed)} <span className="muted small">({pct(s.counts.indexed, total(s))})</span>
              </td>
              <td>{s.lastScan ? fmtTime(s.lastScan) : "Never"}</td>
              <td>{s.connected ? <Badge tone="green">Property linked</Badge> : <Badge tone="orange">Not linked</Badge>}</td>
              <td>
                <Button size="sm" icon="arrow-right" onClick={() => openSite(s.id)}>Open</Button>{" "}
                <Button size="sm" icon="trash-2" onClick={() => removeSite(s.id)}>Delete</Button>
              </td>
            </tr>
          ))}
        </DataTable>
      </div>
    </>
  );
}
