"use client";

import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { buildCsv, downloadFile } from "@/lib/csv";
import { clearUiPrefs } from "@/lib/ui-state";
import { useApp } from "@/context/AppContext";
import { useUi } from "@/context/UiContext";
import { num } from "@/lib/format";
import type { FormValues } from "@/lib/types";

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** Every action talks to the real API; the server is the single source of truth. */
export function useActions() {
  const router = useRouter();
  const { state, site, urls, urlsTotal, update, refresh, refreshUrls, selected, clearSelected } = useApp();
  const { toast, closeAll } = useUi();

  const reload = async () => {
    await Promise.all([refresh(), refreshUrls()]);
  };

  const requireSite = () => {
    if (!site.id) {
      toast("Add a website first.");
      return false;
    }
    return true;
  };

  const switchSite = (id: string) => {
    update((d) => {
      d.current = id;
    });
  };

  const openSite = (id: string) => {
    switchSite(id);
    router.push("/overview");
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied to clipboard.");
    } catch {
      toast("Could not copy. Select the text manually.");
    }
  };

  const toggleTheme = () =>
    update((d) => {
      d.theme = d.theme === "dark" ? "light" : "dark";
    });

  const logout = async () => {
    try {
      await api.logout();
    } finally {
      clearUiPrefs();
      router.replace("/login");
      router.refresh();
    }
  };

  /** Processes the queue batch by batch until nothing is due (or the daily quota is hit). */
  const runQueue = async (body: { websiteId: string; scanType?: string }) => {
    let scanId: string | undefined;
    let first = true;
    let processed = 0;
    let failed = 0;
    let quota = false;
    for (let i = 0; i < 500; i++) {
      const res = await api.processQueue({
        websiteId: body.websiteId,
        scanType: first ? body.scanType : undefined,
        scanId,
        batchSize: 10,
      });
      first = false;
      scanId = res.scanId ?? scanId;
      processed += res.processed;
      failed += res.failed;
      quota ||= res.quotaReached;
      if (res.scan) {
        const scan = res.scan;
        update((d) => {
          const idx = d.scans.findIndex((s) => s.id === scan.id);
          if (idx >= 0) d.scans[idx] = scan;
          else d.scans.unshift(scan);
        });
      }
      if (res.claimed === 0 || res.due === 0 || res.quotaReached) break;
    }
    await reload();
    return { processed, failed, quota };
  };

  const summary = (r: { processed: number; failed: number; quota: boolean }, label: string) =>
    `${label} finished: ${num(r.processed)} processed${r.failed ? `, ${num(r.failed)} failed` : ""}${
      r.quota ? ". Daily Google quota reached, the rest continues tomorrow" : ""
    }.`;

  const startScan = async (type = "Full scan") => {
    if (!requireSite()) return;
    closeAll();

    if (type === "Sitemap fetch") {
      const maps = state.sitemaps.filter((s) => s.site === site.id);
      if (!maps.length) return toast("No sitemaps yet. Import one first.");
      let found = 0;
      let fresh = 0;
      for (const m of maps) {
        try {
          const r = await api.fetchSitemap(m.id);
          found += r.totalFound;
          fresh += r.newUrls;
        } catch (e) {
          toast(`${m.url}: ${errMsg(e)}`);
        }
      }
      await reload();
      return toast(`Sitemaps synced: ${num(found)} URLs found, ${num(fresh)} new.`);
    }

    let scanType = type;
    if (!site.connected && (type === "Full scan" || type === "URL inspection")) {
      if (type === "URL inspection") return toast("Connect Google Search Console and pick a property first (Integrations).");
      scanType = "SEO audit";
      toast("Search Console is not connected, so only the SEO audit will run.");
    } else {
      toast(`${type} started.`);
    }
    try {
      toast(summary(await runQueue({ websiteId: site.id, scanType }), scanType));
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const exportCsv = () => {
    if (!urls.length) return toast("No URLs to export.");
    downloadFile(`${site.domain}-urls.csv`, buildCsv(urls), "text/csv;charset=utf-8");
    toast(`Exported ${num(urls.length)} URLs to CSV${urlsTotal > urls.length ? ` (first ${num(urls.length)} of ${num(urlsTotal)})` : ""}.`);
  };

  /** Inspect specific URLs right now (max 10 per call on the server). */
  const inspectUrls = async (fullUrls: string[]) => {
    if (!requireSite()) return;
    if (!site.connected) return toast("Connect Google Search Console and pick a property first (Integrations).");
    try {
      const { results } = await api.inspectUrls(site.id, fullUrls.slice(0, 10));
      await reload();
      const ok = results.filter((r) => r.ok).length;
      const firstError = results.find((r) => !r.ok)?.error;
      toast(`Inspected ${ok} of ${results.length} URL(s).${firstError ? ` ${firstError}` : ""}`);
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const selectedIds = () => [...selected];

  const bulkInspect = async () => {
    const ids = selectedIds();
    if (!ids.length || !requireSite()) return;
    if (!site.connected) return toast("Connect Google Search Console first (Integrations).");
    try {
      await api.enqueueUrls(site.id, ids, "gsc_inspect");
      toast(summary(await runQueue({ websiteId: site.id }), "Inspection"));
      clearSelected();
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const bulkSeoAudit = async () => {
    const ids = selectedIds();
    if (!ids.length || !requireSite()) return;
    try {
      await api.enqueueUrls(site.id, ids, "seo_audit");
      toast(summary(await runQueue({ websiteId: site.id }), "SEO audit"));
      clearSelected();
    } catch (e) {
      toast(errMsg(e));
    }
  };

  /** Optional, advanced: Google Indexing API notifications (officially for JobPosting / livestream pages only). */
  const confirmIndexingApi = (count: number) =>
    window.confirm(
      `Send ${count} URL(s) to the Google Indexing API?\n\n` +
        "Google officially supports this API only for JobPosting and livestream pages. For other pages the request may be accepted but ignored, " +
        "it does NOT guarantee crawling or indexing, and Google can restrict the project. The quota is shared per Google Cloud project (default 200/day).",
    );

  const bulkIndexingApi = async () => {
    const ids = selectedIds();
    if (!ids.length || !requireSite()) return;
    if (!confirmIndexingApi(ids.length)) return;
    try {
      await api.enqueueUrls(site.id, ids, "indexing_api");
      toast(summary(await runQueue({ websiteId: site.id }), "Indexing API"));
      clearSelected();
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const bulkIndexNow = async () => {
    const ids = selectedIds();
    if (!ids.length || !requireSite()) return;
    try {
      const res = await api.submitIndexNow(site.id, ids);
      toast(res.message);
      await refresh();
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const bulkDelete = async () => {
    const ids = selectedIds();
    if (!ids.length || !requireSite()) return;
    if (!window.confirm(`Delete ${ids.length} URL(s) from IndexPilot? This does not affect your live website.`)) return;
    try {
      const res = await api.bulkDeleteUrls(site.id, ids);
      clearSelected();
      await reload();
      toast(`Deleted ${num(res.deleted)} URL(s).`);
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const runSeoAuditForUrl = async (urlId: number) => {
    if (!requireSite()) return;
    try {
      await api.runSeoAuditForUrl(site.id, urlId);
      await reload();
      toast("SEO audit updated.");
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const submitAddSite = async (v: FormValues) => {
    try {
      const { website } = await api.createWebsite({ name: v.name, domain: v.domain, platform: v.platform || "Other" });
      let note = "";
      if (v.sitemap?.trim()) {
        try {
          const { sitemap } = await api.addSitemap(website.id, v.sitemap.trim());
          const r = await api.fetchSitemap(sitemap.id);
          note = ` ${num(r.totalFound)} URLs imported from the sitemap.`;
        } catch (e) {
          note = ` Sitemap could not be imported: ${errMsg(e)}`;
        }
      }
      await refresh();
      update((d) => {
        d.current = website.id;
      });
      closeAll();
      toast(`Added ${v.domain}.${note}`);
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const removeSite = async (id: string) => {
    const s = state.sites.find((x) => x.id === id);
    if (!s) return;
    if (!window.confirm(`Delete ${s.domain} and ALL its URLs, scans and history from IndexPilot? This cannot be undone.`)) return;
    try {
      await api.deleteWebsite(id);
      await refresh();
      toast(`${s.domain} deleted.`);
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const importUrls = async (v: FormValues) => {
    if (!requireSite()) return;
    const list = (v.urls || "")
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (!list.length) return toast("Paste at least one URL or path.");
    try {
      const r = await api.bulkImportUrls({
        websiteId: site.id,
        urls: list,
        category: v.category?.trim() || "General",
        priority: v.priority || state.settings.defaultPriority,
      });
      closeAll();
      await reload();
      const dups = r.duplicatesInInput + r.duplicatesExisting;
      const skipped = r.invalidCount ? ` ${r.invalidCount} invalid (${r.invalid[0]?.error}).` : "";
      toast(`Imported ${num(r.inserted)} new URL(s), ${num(dups)} duplicate(s) skipped.${skipped}`);
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const fetchSitemap = async (id: number) => {
    try {
      const r = await api.fetchSitemap(id);
      await reload();
      toast(`Sitemap synced: ${num(r.totalFound)} URLs found, ${num(r.newUrls)} new${r.ignoredForeign ? `, ${num(r.ignoredForeign)} ignored (other domains)` : ""}.`);
    } catch (e) {
      await refresh();
      toast(errMsg(e));
    }
  };

  const addAndFetchSitemap = async (v: FormValues) => {
    if (!requireSite()) return;
    try {
      const { sitemap } = await api.addSitemap(site.id, v.url, v.type || "XML");
      closeAll();
      await refresh();
      await fetchSitemap(sitemap.id);
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const submitSettings = async (v: FormValues) => {
    try {
      await api.updateSettings({
        name: v.name,
        workspace: v.workspace,
        timezone: v.timezone,
        language: v.language,
        pageSize: Number(v.pageSize),
        defaultPriority: v.defaultPriority,
        dailyLimit: Number(v.dailyLimit),
        frequency: v.frequency,
        inApp: "inApp" in v,
      });
      await refresh();
      toast("Settings saved.");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : errMsg(e));
    }
  };

  return {
    switchSite, openSite, copyText, toggleTheme, logout, startScan, exportCsv, inspectUrls,
    bulkInspect, bulkSeoAudit, bulkIndexNow, bulkIndexingApi, confirmIndexingApi, bulkDelete, runSeoAuditForUrl,
    runQueue, summary, reload, submitAddSite, removeSite, importUrls, fetchSitemap, addAndFetchSitemap, submitSettings,
  };
}
