import type { Site } from "./types";

export const cn = (...parts: (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(" ");

export const num = (n: number) => Number(n).toLocaleString("en-US");
export const total = (s: Site) =>
  Object.values(s.counts).reduce((a, b) => a + b, 0);
/** Not indexed = excluded + crawled-not-indexed + discovered-not-indexed (URLs never inspected are NOT counted). */
export const notIndexed = (s: Site) =>
  s.counts.notIndexed + s.counts.crawled + s.counts.discovered;
export const pct = (n: number, t: number) =>
  t ? ((n / t) * 100).toFixed(1) + "%" : "0%";

export const fmtDate = (d: string | null | undefined) =>
  d
    ? new Date(d).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";

export const fmtTime = (d: string | null | undefined) =>
  d
    ? fmtDate(d) +
      ", " +
      new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    : "—";
