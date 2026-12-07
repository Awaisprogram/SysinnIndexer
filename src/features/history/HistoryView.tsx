"use client";

import { Badge } from "@/components/ui/Badge";
import { DataTable } from "@/components/ui/DataTable";
import { useApp } from "@/context/AppContext";
import { fmtTime, num } from "@/lib/format";

export function ScansTable() {
  const { state } = useApp();

  return (
    <>
      <div className="card flush">
        <DataTable
          columns={["Scan ID", "Website", "Scan Type", "Total URLs", "Processed", "Failed items", "Started At", "Status"]}
          isEmpty={!state.scans.length}
        >
          {state.scans.map((x) => {
            const s = state.sites.find((s) => s.id === x.site);
            const p = x.total ? Math.round((x.processed / x.total) * 100) : 100;
            return (
              <tr key={x.id}>
                <td><b>{x.id}</b></td>
                <td>{s?.domain ?? "Removed site"}</td>
                <td>{x.type}</td>
                <td>{num(x.total)}</td>
                <td>
                  <div className="progress"><i style={{ width: `${p}%` }} /></div>
                  <span className="small muted">{num(x.processed)} ({p}%)</span>
                </td>
                <td>{x.issues}</td>
                <td>{fmtTime(x.started)}</td>
                <td><Badge tone={x.status === "Running" ? "blue" : "green"}>{x.status}</Badge></td>
              </tr>
            );
          })}
        </DataTable>
      </div>
    </>
  );
}
