import { STATUS } from "./constants";
import { fmtDate } from "./format";
import type { UrlRecord } from "./types";

const cell = (v: unknown) => `"${String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;

export function buildCsv(list: UrlRecord[]) {
  const rows = [
    ["URL", "Category", "Indexing Status", "Coverage", "HTTP", "Last Crawled", "Last Checked", "Priority", "SEO issues"],
    ...list.map((u) => [
      u.url,
      u.category,
      STATUS[u.status][0],
      u.coverageState ?? "",
      u.httpStatus || "",
      fmtDate(u.lastCrawlTime),
      fmtDate(u.lastCheckedAt),
      u.priority,
      (u.seoIssues ?? []).map((i) => i.message).join(" | "),
    ]),
  ];
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

export function downloadFile(filename: string, content: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
