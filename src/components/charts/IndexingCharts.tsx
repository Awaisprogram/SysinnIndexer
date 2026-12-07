"use client";

import Chart from "chart.js/auto";
import { baseChartOptions, useChart } from "@/hooks/useChart";
import type { IndexingOverview } from "@/lib/api";

type Daily = IndexingOverview["daily"];

const label = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Indexing progress over time: daily snapshots stored by the scanner (last 30 days). */
export function ProgressChart({ daily }: { daily: Daily }) {
  const key = daily.map((d) => `${d.date}:${d.indexed}:${d.notIndexed}:${d.excluded}:${d.error}`).join("|");
  const ref = useChart(
    (canvas) => {
      const line = (name: string, data: number[], color: string) => ({
        label: name, data, borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 2, tension: 0.3,
      });
      return new Chart(canvas, {
        type: "line",
        data: {
          labels: daily.map((d) => label(d.date)),
          datasets: [
            line("Indexed", daily.map((d) => d.indexed), "#16a34a"),
            line("Not indexed", daily.map((d) => d.notIndexed), "#f59e0b"),
            line("Excluded", daily.map((d) => d.excluded), "#8b5cf6"),
            line("Errors", daily.map((d) => d.error), "#dc2626"),
          ],
        },
        options: {
          ...baseChartOptions,
          interaction: { mode: "index", intersect: false },
          scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 7 } }, y: { beginAtZero: true } },
        },
      });
    },
    [key],
  );

  if (daily.length < 2) {
    return <div className="empty">Progress appears after at least two days of data. Each inspection run records a snapshot.</div>;
  }
  return (
    <div className="chart">
      <canvas ref={ref} />
    </div>
  );
}

/** URLs inspected by Google per day, next to the daily limit. */
export function ActivityChart({ daily, limit }: { daily: Daily; limit: number }) {
  const key = daily.map((d) => `${d.date}:${d.inspected}:${d.submitted}`).join("|") + limit;
  const ref = useChart(
    (canvas) =>
      new Chart(canvas, {
        data: {
          labels: daily.map((d) => label(d.date)),
          datasets: [
            { type: "bar", label: "Inspected by Google", data: daily.map((d) => d.inspected), backgroundColor: "#2563eb", borderRadius: 4 },
            { type: "bar", label: "IndexNow submissions", data: daily.map((d) => d.submitted), backgroundColor: "#94a3b8", borderRadius: 4 },
            {
              type: "line", label: `Daily limit (${limit})`, data: daily.map(() => limit),
              borderColor: "#dc2626", borderDash: [6, 4], borderWidth: 1.5, pointRadius: 0,
            },
          ],
        },
        options: {
          ...baseChartOptions,
          scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 7 } }, y: { beginAtZero: true } },
        },
      }),
    [key],
  );

  if (daily.every((d) => d.inspected === 0 && d.submitted === 0)) {
    return <div className="empty">No inspections yet. Queue URLs and run the queue to see daily activity.</div>;
  }
  return (
    <div className="chart">
      <canvas ref={ref} />
    </div>
  );
}
