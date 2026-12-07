"use client";

import { Field, SelectField } from "@/components/ui/Fields";
import { useApp } from "@/context/AppContext";
import { useUi, type ModalState } from "@/context/UiContext";
import { useActions } from "@/hooks/useActions";
import { PLATFORMS, SCAN_TYPES } from "@/lib/constants";
import { Modal, ModalForm } from "./Modal";

/** Renders whichever modal is currently open. */
export function ModalHost({ modal }: { modal: ModalState }) {
  switch (modal.kind) {
    case "scan":
      return <ScanModal />;
    case "addSite":
      return <AddSiteModal />;
    case "sitemap":
      return <ImportSitemapModal />;
    case "inspect":
      return <InspectModal />;
    case "importUrls":
      return <ImportUrlsModal />;
    case "help":
      return <HelpModal />;
  }
}

function ScanModal() {
  const { site } = useApp();
  const { startScan } = useActions();
  return (
    <Modal title="Run New Scan">
      <ModalForm submitLabel="Start scan" onSubmit={(v) => startScan(v.type)}>
        <p className="muted mb-3">Website: <b>{site.domain}</b></p>
        <SelectField label="Scan Type" name="type" defaultValue="Full scan" options={SCAN_TYPES} />
        <p className="muted small mb-3.5">
          Full scan = Google inspection + SEO audit of every URL. Inspection is limited by your daily limit (Settings); the remainder continues on the next scheduled run.
        </p>
      </ModalForm>
    </Modal>
  );
}

function AddSiteModal() {
  const { submitAddSite } = useActions();
  return (
    <Modal title="Add Website">
      <ModalForm submitLabel="Add website" onSubmit={submitAddSite}>
        <Field label="Website Name" name="name" required maxLength={100} />
        <Field label="Domain" name="domain" required placeholder="example.com" />
        <Field label="Sitemap URL (optional)" name="sitemap" type="url" placeholder="https://example.com/sitemap.xml" />
        <SelectField label="Platform" name="platform" defaultValue="Other" options={PLATFORMS} />
        <p className="muted small mb-3.5">Connect Search Console and pick the property afterwards in Integrations.</p>
      </ModalForm>
    </Modal>
  );
}

function ImportSitemapModal() {
  const { site } = useApp();
  const { addAndFetchSitemap } = useActions();
  return (
    <Modal title="Import Sitemap">
      <ModalForm submitLabel="Import sitemap" onSubmit={addAndFetchSitemap}>
        <Field label="Sitemap URL" name="url" type="url" required defaultValue={`https://${site.domain}/sitemap.xml`} />
        <SelectField label="Sitemap Type" name="type" defaultValue="XML" options={["XML", "Sitemap index", "Image sitemap", "Video sitemap", "News sitemap"]} />
        <p className="muted small mb-3.5">The sitemap is downloaded now. URLs on other domains are ignored; new URLs start as “Not inspected yet”.</p>
      </ModalForm>
    </Modal>
  );
}

function ImportUrlsModal() {
  const { state } = useApp();
  const { importUrls } = useActions();
  return (
    <Modal title="Add URLs">
      <ModalForm submitLabel="Import URLs" onSubmit={importUrls}>
        <label className="field">
          URLs or paths (one per line, max 5000)
          <textarea name="urls" rows={8} required placeholder={"/pricing\nhttps://example.com/blog/new-post"} />
        </label>
        <Field label="Category" name="category" defaultValue="General" maxLength={60} />
        <SelectField label="Priority" name="priority" defaultValue={state.settings.defaultPriority} options={["High", "Medium", "Low"]} />
      </ModalForm>
    </Modal>
  );
}

function InspectModal() {
  const { site } = useApp();
  const { inspectUrls } = useActions();
  return (
    <Modal title="Inspect URL">
      <ModalForm
        submitLabel="Inspect"
        onSubmit={async (v) => {
          const raw = v.url.trim();
          await inspectUrls([/^https?:\/\//i.test(raw) ? raw : `https://${site.domain}${raw.startsWith("/") ? "" : "/"}${raw}`]);
        }}
      >
        <Field label="URL or path" name="url" required defaultValue="/" />
      </ModalForm>
    </Modal>
  );
}

function HelpModal() {
  return (
    <Modal title="Help & indexing facts">
      <div className="list">
        <div>The URL Inspection API reports index information. It has no general Request Indexing endpoint.</div>
        <div>Google’s Indexing API is only for eligible JobPosting and livestream pages.</div>
        <div>Sitemaps help discovery but do not guarantee indexing.</div>
        <div>IndexNow notifies Bing, Yandex and others, not Google.</div>
        <div>IndexPilot cannot force Google to index pages.</div>
      </div>
    </Modal>
  );
}
