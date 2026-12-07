/** Pure CSV helpers: safe to use in the browser and on the server. */

export interface ImportRow {
  url: string;
  category?: string;
  priority?: string;
}

/** RFC 4180 parser: quoted fields, escaped quotes, CRLF/LF, auto-detects , ; or tab as delimiter. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = [",", ";", "\t"].sort(
    (a, b) => firstLine.split(b).length - firstLine.split(a).length,
  )[0];

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === "") {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows.map((r) => r.map((c) => c.trim()));
}

const URL_HEADERS = ["url", "urls", "loc", "address", "link", "page", "page url", "landing page"];
const CATEGORY_HEADERS = ["category", "type", "group", "section"];
const PRIORITY_HEADERS = ["priority"];

/**
 * Turns CSV text into import rows. Uses the header row when present (url / category / priority columns),
 * otherwise treats the first column as the URL.
 */
export function csvToImportRows(text: string): { rows: ImportRow[]; hadHeader: boolean } {
  const table = parseCsv(text);
  if (table.length === 0) return { rows: [], hadHeader: false };

  const head = table[0].map((h) => h.toLowerCase());
  const urlIdx = head.findIndex((h) => URL_HEADERS.includes(h));
  const hadHeader = urlIdx >= 0;
  const col = hadHeader ? urlIdx : 0;
  const catIdx = hadHeader ? head.findIndex((h) => CATEGORY_HEADERS.includes(h)) : -1;
  const priIdx = hadHeader ? head.findIndex((h) => PRIORITY_HEADERS.includes(h)) : -1;

  const rows: ImportRow[] = [];
  for (const r of table.slice(hadHeader ? 1 : 0)) {
    const url = r[col]?.trim();
    if (!url) continue;
    const category = catIdx >= 0 ? r[catIdx]?.trim() : "";
    const priority = priIdx >= 0 ? r[priIdx]?.trim() : "";
    rows.push({
      url,
      ...(category ? { category } : {}),
      ...(priority ? { priority: normalizePriority(priority) } : {}),
    });
  }
  return { rows, hadHeader };
}

export function normalizePriority(p: string): string {
  const v = p.trim().toLowerCase();
  if (v === "high" || v === "h" || v === "1") return "High";
  if (v === "low" || v === "l" || v === "3") return "Low";
  return "Medium";
}
