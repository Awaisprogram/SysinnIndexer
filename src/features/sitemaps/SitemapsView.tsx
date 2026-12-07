"use client";

import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Note } from "@/components/ui/Note";
import { PageHeader } from "@/components/ui/PageHeader";
import { useApp } from "@/context/AppContext";
import { useUi } from "@/context/UiContext";
import { errMsg, useActions } from "@/hooks/useActions";
import { useFetch } from "@/hooks/useFetch";
import { api } from "@/lib/api";
import { fmtTime, num } from "@/lib/format";
import type { Sitemap, Tone } from "@/lib/types";

const GSC_LABEL: Record<Sitemap["gscStatus"], [string, Tone]> = {
  not_submitted: ["Not submitted", ""],
  submitted: ["Submitted", "blue"],
  pending: ["Pending at Google", "orange"],
  processed: ["Processed by Google", "green"],
  warnings: ["Warnings", "orange"],
  errors: ["Errors", "red"],
  failed: ["Submission failed", "red"],
};

const localTone = (s: string): Tone => (s === "Synced" ? "green" : s.startsWith("Error") ? "red" : "orange");

export function SitemapsView() {
  const router = useRouter();
  const { state, site, resetExplorer, refresh } = useApp();
  const { openModal, toast } = useUi();
  const { fetchSitemap } = useActions();
  const list = state.sitemaps.filter((m) => m.site === state.current);
  const google = useFetch(() => api.googleStatus(), []);

  const g = google.data;
  const canSubmit = Boolean(site.connected && site.property && g?.canSubmitSitemaps);

  const grantWriteAccess = async () => {
    try {
      const { url } = await api.googleAuthUrlWrite();
      window.location.href = url;
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const submit = async (m: Sitemap) => {
    try {
      const r = await api.submitSitemap(m.id);
      await refresh();
      toast(r.message);
    } catch (e) {
      await refresh();
      toast(errMsg(e));
    }
  };

  const checkStatus = async (m: Sitemap) => {
    try {
      const r = await api.sitemapStatus(m.id);
      await refresh();
      toast(r.message);
    } catch (e) {
      await refresh();
      toast(errMsg(e));
    }
  };

  const remove = async (m: Sitemap) => {
    if (!window.confirm("Remove this sitemap from IndexPilot? Its URLs stay. Google is not told to forget it.")) return;
    try {
      await api.deleteSitemap(m.id);
      await refresh();
      toast("Sitemap removed.");
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const viewUrls = (m: Sitemap) => {
    resetExplorer({ sitemapId: String(m.id) });
    router.push("/urls");
  };

  return (
    <>
      <PageHeader title="Sitemap Manager" subtitle={`Sitemaps for ${site.domain}`}>
        <Button icon="refresh-cw" onClick={google.reload}>Refresh</Button>
        <Button variant="primary" icon="plus" disabled={!site.id} onClick={() => openModal({ kind: "sitemap" })}>Add Sitemap</Button>
      </PageHeader>

      {site.id && !site.connected && (
        <Note>Link a Search Console property to this website in Integrations to submit sitemaps to Google.</Note>
      )}
      {site.connected && g && g.connected && !g.canSubmitSitemaps && (
        <Note>
          Submitting sitemaps needs write access to Search Console (IndexPilot currently has read-only access).{" "}
          <button type="button" className="link" onClick={grantWriteAccess}>Grant sitemap access</button>
        </Note>
      )}
      <Note>
        “Submit to Google” calls the Search Console Sitemaps API. It tells Google where your sitemap is; it does <b>not</b> guarantee that any URL will be
        indexed. You need Owner or Full user permission on the property.
      </Note>

      <div className="card flush">
        <DataTable
          columns={["Sitemap", "URLs found", "Fetched by IndexPilot", "Google status", "Submitted / last read by Google", "Actions"]}
          isEmpty={!list.length}
          empty="No sitemaps yet. Add one to discover URLs and submit it to Google."
        >
          {list.map((m) => {
            const [label, tone] = GSC_LABEL[m.gscStatus] ?? GSC_LABEL.not_submitted;
            return (
              <tr key={m.id}>
                <td>
                  <div className="break-all"><b>{new URL(m.url).pathname}</b></div>
                  <div className="small muted break-all">{m.url} · {m.type}</div>
                </td>
                <td>{num(m.count)}</td>
                <td>
                  <Badge tone={localTone(m.status)}>{m.status}</Badge>
                  <div className="small muted">{m.submitted ? fmtTime(m.submitted) : "Never"}</div>
                </td>
                <td>
                  <Badge tone={tone}>{label}</Badge>
                  {(m.gscErrors > 0 || m.gscWarnings > 0) && <div className="small muted">{m.gscErrors} errors · {m.gscWarnings} warnings</div>}
                  {m.gscMessage && <div className="small" style={{ color: "var(--red)" }}>{m.gscMessage}</div>}
                </td>
                <td className="small">
                  <div>Submitted: {m.gscSubmittedAt ? fmtTime(m.gscSubmittedAt) : "—"}</div>
                  <div className="muted">Read: {m.gscLastDownloaded ? fmtTime(m.gscLastDownloaded) : "—"}</div>
                </td>
                <td>
                  <div className="row">
                    <Button size="sm" icon={m.count ? "refresh-cw" : "download"} onClick={() => fetchSitemap(m.id)}>{m.count ? "Re-fetch" : "Fetch URLs"}</Button>
                    <Button size="sm" variant="primary" icon="send" disabled={!canSubmit} title={canSubmit ? undefined : "Needs a linked property and write access"} onClick={() => submit(m)}>
                      {m.gscStatus === "not_submitted" || m.gscStatus === "failed" ? "Submit to Google" : "Resubmit"}
                    </Button>
                    <Button size="sm" icon="search-check" disabled={!site.connected || !site.property} onClick={() => checkStatus(m)}>Google status</Button>
                    <Button size="sm" icon="eye" onClick={() => viewUrls(m)}>URLs</Button>
                    <Button size="sm" icon="trash-2" onClick={() => remove(m)} aria-label="Remove sitemap" />
                  </div>
                </td>
              </tr>
            );
          })}
        </DataTable>
      </div>
    </>
  );
}
