"use client";

import { useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CheckField, Field, SelectField } from "@/components/ui/Fields";
import { Note } from "@/components/ui/Note";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatCard } from "@/components/ui/StatCard";
import { useApp } from "@/context/AppContext";
import { useUi } from "@/context/UiContext";
import { errMsg, useActions } from "@/hooks/useActions";
import { api, type BulkImportReport } from "@/lib/api";
import { csvToImportRows, type ImportRow } from "@/lib/csv-import";
import { downloadFile } from "@/lib/csv";
import { num } from "@/lib/format";

type Tab = "csv" | "paste" | "sitemap";
const MAX_CSV_BYTES = 10 * 1024 * 1024;
const CHUNK = 5000;

const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

export function ImportView() {
  const { state, site } = useApp();
  const { toast } = useUi();
  const { reload, fetchSitemap } = useActions();
  const maps = state.sitemaps.filter((m) => m.site === site.id);

  const [tab, setTab] = useState<Tab>("csv");
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [fileName, setFileName] = useState("");
  const [hadHeader, setHadHeader] = useState(false);
  const [pasted, setPasted] = useState("");
  const [category, setCategory] = useState("General");
  const [priority, setPriority] = useState(state.settings.defaultPriority);
  const [sitemapId, setSitemapId] = useState("");
  const [enqueue, setEnqueue] = useState(false);
  const [sitemapUrl, setSitemapUrl] = useState(`https://${site.domain}/sitemap.xml`);
  const [report, setReport] = useState<BulkImportReport | null>(null);
  const [sitemapResult, setSitemapResult] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  if (!site.id) {
    return (
      <>
        <PageHeader title="Bulk URL Import" subtitle="Add a website first." />
        <div className="card empty">No website yet.</div>
      </>
    );
  }

  const onFile = async (file: File | undefined) => {
    setReport(null);
    if (!file) return;
    if (file.size > MAX_CSV_BYTES) return toast("File is larger than 10 MB.");
    const parsed = csvToImportRows(await file.text());
    setRows(parsed.rows);
    setHadHeader(parsed.hadHeader);
    setFileName(file.name);
    if (!parsed.rows.length) toast("No URLs found in this file.");
  };

  const pastedRows = (): ImportRow[] =>
    pasted.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((url) => ({ url }));

  /** Sends the rows in chunks and merges the per-chunk reports. */
  const run = async (dryRun: boolean) => {
    const source = tab === "csv" ? rows : pastedRows();
    if (!source.length) return toast(tab === "csv" ? "Choose a CSV file first." : "Paste at least one URL.");
    try {
      let merged: BulkImportReport | null = null;
      for (let i = 0; i < source.length; i += CHUNK) {
        const r = await api.bulkImportUrls({
          websiteId: site.id,
          rows: source.slice(i, i + CHUNK),
          category: category.trim() || "General",
          priority,
          sitemapId: sitemapId ? Number(sitemapId) : undefined,
          dryRun,
          enqueue: enqueue && !dryRun,
        });
        merged = merged
          ? {
              ...r,
              totalReceived: merged.totalReceived + r.totalReceived,
              validUnique: merged.validUnique + r.validUnique,
              invalidCount: merged.invalidCount + r.invalidCount,
              invalid: [...merged.invalid, ...r.invalid].slice(0, 50),
              duplicatesInInput: merged.duplicatesInInput + r.duplicatesInInput,
              duplicatesExisting: merged.duplicatesExisting + r.duplicatesExisting,
              duplicates: [...merged.duplicates, ...r.duplicates].slice(0, 50),
              willInsert: merged.willInsert + r.willInsert,
              inserted: merged.inserted + r.inserted,
              enqueued: (merged.enqueued ?? 0) + (r.enqueued ?? 0),
            }
          : r;
      }
      setReport(merged);
      if (!dryRun) {
        await reload();
        toast(`Imported ${num(merged?.inserted ?? 0)} new URL(s).`);
      }
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const importFromSitemap = async () => {
    setSitemapResult("");
    try {
      let target = maps.find((m) => m.url === sitemapUrl.trim());
      let id = target?.id;
      if (!id) {
        const created = await api.addSitemap(site.id, sitemapUrl.trim());
        id = created.sitemap.id;
      }
      const r = await api.fetchSitemap(id);
      let extra = "";
      if (enqueue && site.connected) {
        const q = await api.queueAction(site.id, "enqueue_uninspected");
        extra = ` ${q.message}`;
      }
      await reload();
      setSitemapResult(
        `${num(r.totalFound)} URLs found, ${num(r.newUrls)} new, ${num(r.duplicatesInSitemap)} duplicate spelling(s) skipped, ${num(r.ignoredForeign)} on other domains ignored.${extra}`,
      );
    } catch (e) {
      setSitemapResult(errMsg(e));
    }
  };

  const downloadReport = () => {
    if (!report) return;
    const lines = [
      ["type", "input", "detail"],
      ...report.invalid.map((i) => ["invalid", i.input, i.error]),
      ...report.duplicates.map((d) => ["duplicate", d.input, `duplicate of ${d.duplicateOf} (${d.where})`]),
    ];
    downloadFile("import-report.csv", lines.map((l) => l.map(csvCell).join(",")).join("\r\n"), "text/csv;charset=utf-8");
  };

  const tabBtn = (t: Tab, label: string) => (
    <button type="button" className={`chip ${tab === t ? "on" : ""}`} onClick={() => setTab(t)}>{label}</button>
  );

  return (
    <>
      <PageHeader title="Bulk URL Import" subtitle={`Add hundreds or thousands of URLs to ${site.domain}`} />

      <div className="card">
        <div className="row mb-3">
          {tabBtn("csv", "CSV file")}
          {tabBtn("paste", "Paste list")}
          {tabBtn("sitemap", "From XML sitemap")}
        </div>

        {tab === "csv" && (
          <div>
            <label className="field">
              CSV file (first column or a “url” column; optional “category” and “priority” columns; max 10 MB)
              <input ref={fileRef} type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => void onFile(e.target.files?.[0])} />
            </label>
            {fileName && (
              <p className="small muted mb-3">
                {fileName}: {num(rows.length)} row(s) read{hadHeader ? " (header detected)" : " (no header, first column used)"}.
                {rows.slice(0, 3).map((r) => r.url).join(", ") && <> Preview: <code>{rows.slice(0, 3).map((r) => r.url).join(", ")}</code></>}
              </p>
            )}
          </div>
        )}

        {tab === "paste" && (
          <label className="field">
            URLs or paths, one per line
            <textarea rows={8} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={"/pricing\nhttps://" + site.domain + "/blog/post"} />
          </label>
        )}

        {tab === "sitemap" && (
          <div>
            <Field label="XML sitemap URL (plain or .gz, sitemap indexes supported)" type="url" value={sitemapUrl} onChange={(e) => setSitemapUrl(e.target.value)} />
            {maps.length > 0 && (
              <p className="small muted mb-3">Already added: {maps.map((m) => new URL(m.url).pathname).join(", ")}. Re-importing refreshes it.</p>
            )}
          </div>
        )}

        {tab !== "sitemap" && (
          <div className="grid g3">
            <Field label="Default category" value={category} maxLength={60} onChange={(e) => setCategory(e.target.value)} />
            <SelectField label="Default priority" value={priority} onChange={(e) => setPriority(e.target.value)} options={["High", "Medium", "Low"]} />
            <SelectField
              label="Assign to sitemap"
              value={sitemapId}
              onChange={(e) => setSitemapId(e.target.value)}
              options={[["", "None"], ...maps.map((m): [string, string] => [String(m.id), new URL(m.url).pathname])]}
            />
          </div>
        )}

        <CheckField
          label={tab === "sitemap" ? "Queue all not-yet-inspected URLs for Google inspection afterwards" : "Queue the new URLs for Google inspection after import"}
          checked={enqueue}
          disabled={!site.connected}
          onChange={(e) => setEnqueue(e.target.checked)}
        />
        {!site.connected && <p className="small muted mb-3">Link a Search Console property (Integrations) to queue URLs for inspection.</p>}

        <div className="row mt-3">
          {tab === "sitemap" ? (
            <Button variant="primary" icon="download" onClick={importFromSitemap}>Fetch sitemap &amp; import</Button>
          ) : (
            <>
              <Button icon="circle-check" onClick={() => run(true)}>Validate only</Button>
              <Button variant="primary" icon="upload" onClick={() => run(false)}>Import URLs</Button>
            </>
          )}
        </div>
        {tab === "sitemap" && sitemapResult && <p className="small mt-3" role="status">{sitemapResult}</p>}
        {tab === "sitemap" && (
          <p className="small muted mt-2">
            Manage fetched sitemaps (and submit them to Google) in <b>Sitemap Manager</b>.{" "}
            {maps.length > 0 && (
              <button type="button" className="link" onClick={() => void fetchSitemap(maps[0].id)}>Refresh “{new URL(maps[0].url).pathname}”</button>
            )}
          </p>
        )}
      </div>

      {report && tab !== "sitemap" && (
        <>
          <div className="head mt-4"><h2>{report.dryRun ? "Validation result (nothing imported yet)" : "Import result"}</h2></div>
          <div className="grid g4">
            <StatCard label="Rows received" value={report.totalReceived} icon="files" />
            <StatCard label={report.dryRun ? "Would be added" : "Added"} value={report.dryRun ? report.willInsert : report.inserted} icon="circle-check" tone="green" />
            <StatCard label="Invalid" value={report.invalidCount} icon="circle-x" tone={report.invalidCount ? "red" : ""} />
            <StatCard label="Duplicates" value={report.duplicatesInInput + report.duplicatesExisting} icon="layers" tone="orange"
              hint={`${num(report.duplicatesInInput)} in the file · ${num(report.duplicatesExisting)} already imported`} />
          </div>
          {(report.enqueued ?? 0) > 0 && <Note>{num(report.enqueued ?? 0)} URL(s) queued for Google inspection.</Note>}
          {report.enqueueNote && <Note>{report.enqueueNote}</Note>}
          {report.dryRun && report.totalReceived > CHUNK && <Note>Large file: duplicates across 5,000-row batches are detected during the real import.</Note>}

          {(report.invalid.length > 0 || report.duplicates.length > 0) && (
            <div className="card">
              <div className="row between mb-2">
                <h2>Details (first 50)</h2>
                <Button size="sm" icon="download" onClick={downloadReport}>Download report</Button>
              </div>
              <div className="list">
                {report.invalid.map((i, n) => (
                  <div key={`i${n}`}><Badge tone="red">Invalid</Badge><span className="break-all">{i.input}</span><span className="spacer" /><span className="small muted">{i.error}</span></div>
                ))}
                {report.duplicates.map((d, n) => (
                  <div key={`d${n}`}><Badge tone="orange">Duplicate</Badge><span className="break-all">{d.input}</span><span className="spacer" /><span className="small muted">same as {d.duplicateOf} ({d.where})</span></div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <Note>
        Every URL is validated (must be http/https on {site.domain}) and compared by its normalised form: host case, trailing slash, #fragments, default ports and
        tracking parameters such as utm_* are ignored, so near-identical spellings count as duplicates.
      </Note>
    </>
  );
}
