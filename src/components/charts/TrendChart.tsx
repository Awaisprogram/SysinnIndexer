"use client";

import Chart from "chart.js/auto";
import { useApp } from "@/context/AppContext";
import { baseChartOptions, useChart } from "@/hooks/useChart";

/** Indexing trend from the daily snapshots the scanner stores (last 30 days). */
export function TrendChart() {
  const { state, site } = useApp();
  const points = state.trend.filter((t) => t.site === site.id);
  const key = points.map((p) => `${p.date}:${p.indexed}:${p.notIndexed}:${p.error}`).join("|");

  const ref = useChart((canvas) => {
    const labels = points.map((p) =>
      new Date(`${p.date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }),
    );
    const line = (label: string, data: number[], color: string) => ({
      label, data, borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 2, tension: 0.3,
    });
    return new Chart(canvas, {
      type: "line",
      data: {
        labels,
        datasets: [
          line("Indexed", points.map((p) => p.indexed), "#2563eb"),
          line("Not indexed", points.map((p) => p.notIndexed), "#f59e0b"),
          line("Excluded", points.map((p) => p.excluded ?? 0), "#8b5cf6"),
          line("Errors", points.map((p) => p.error), "#dc2626"),
        ],
      },
      options: {
        ...baseChartOptions,
        interaction: { mode: "index", intersect: false },
        scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 7 } }, y: { beginAtZero: true } },
      },
    });
  }, [key]);

  if (points.length < 2) {
    return <div className="empty">The trend appears after at least two days of scans. Run a scan to record today’s snapshot.</div>;
  }
  return (
    <div className="chart">
      <canvas ref={ref} />
    </div>
  );
}
