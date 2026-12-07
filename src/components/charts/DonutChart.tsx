"use client";

import Chart from "chart.js/auto";
import { useApp } from "@/context/AppContext";
import { baseChartOptions, useChart } from "@/hooks/useChart";
import { notIndexed, total } from "@/lib/format";

export function DonutChart() {
  const { site } = useApp();
  const ref = useChart(
    (canvas) =>
      new Chart(canvas, {
        type: "doughnut",
        data: {
          labels: ["Indexed", "Not indexed", "Excluded", "Errors", "Not inspected yet"],
          datasets: [
            {
              data: [site.counts.indexed, notIndexed(site), site.counts.excluded, site.counts.error, site.counts.unknown],
              backgroundColor: ["#16a34a", "#f59e0b", "#8b5cf6", "#dc2626", "#94a3b8"],
              borderWidth: 0,
            },
          ],
        },
        options: { ...baseChartOptions, cutout: "72%" },
      }),
  );

  if (total(site) === 0) return <div className="empty">No URLs yet. Import a sitemap to get started.</div>;
  return (
    <div className="chart">
      <canvas ref={ref} />
    </div>
  );
}
