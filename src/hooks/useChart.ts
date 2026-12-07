"use client";

import Chart from "chart.js/auto";
import { useEffect, useRef, type DependencyList } from "react";
import { useApp } from "@/context/AppContext";

/** Reads the current theme's CSS variables and applies them as Chart.js defaults. */
export function readChartTheme() {
  const css = getComputedStyle(document.documentElement);
  const col = (name: string) => css.getPropertyValue(name).trim();
  Chart.defaults.color = col("--muted");
  Chart.defaults.borderColor = col("--line");
  return col;
}

export const baseChartOptions = {
  responsive: true,
  maintainAspectRatio: false,
  animation: { duration: 300 },
  plugins: { legend: { position: "bottom" as const, labels: { usePointStyle: true, boxWidth: 7 } } },
};

/**
 * Creates a chart on a canvas and re-creates it when the website, its data (via `deps`) or the theme change.
 * `create` receives the canvas element and returns the Chart instance.
 */
export function useChart(create: (canvas: HTMLCanvasElement) => Chart, deps: DependencyList = []) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { state, site } = useApp();
  const countsKey = site.id + JSON.stringify(site.counts);

  useEffect(() => {
    if (!ref.current) return;
    readChartTheme();
    const chart = create(ref.current);
    return () => chart.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countsKey, state.theme, ...deps]);

  return ref;
}
