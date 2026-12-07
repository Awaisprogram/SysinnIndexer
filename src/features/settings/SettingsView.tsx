"use client";

import type { FormEvent, ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { CheckField, Field, SelectField } from "@/components/ui/Fields";
import { Note } from "@/components/ui/Note";
import { PageHeader } from "@/components/ui/PageHeader";
import { useApp } from "@/context/AppContext";
import { useActions } from "@/hooks/useActions";
import type { FormValues } from "@/lib/types";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="card">
      <h2 className="mb-3.5">{title}</h2>
      {children}
    </div>
  );
}

const TIMEZONES = ["UTC", "Europe/Oslo", "Europe/London", "America/New_York", "Asia/Karachi", "Asia/Dubai", "Asia/Kolkata", "Australia/Sydney"];

export function SettingsView() {
  const { state } = useApp();
  const { submitSettings } = useActions();
  const v = state.settings;
  const zones = TIMEZONES.includes(v.timezone) ? TIMEZONES : [v.timezone, ...TIMEZONES];

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const values: FormValues = Object.fromEntries([...data.entries()].map(([k, val]) => [k, String(val)]));
    return submitSettings(values);
  };

  return (
    <>
      <PageHeader title="Settings" subtitle="Saved to your account" />

      {/* Re-keyed so the form always reflects the saved settings */}
      <form key={JSON.stringify(v)} onSubmit={onSubmit}>
        <div className="grid g2">
          <Section title="General Settings">
            <Field label="Workspace name" name="workspace" defaultValue={v.workspace} required maxLength={100} />
            <SelectField label="Timezone" name="timezone" defaultValue={v.timezone} options={zones} />
            <SelectField label="Language" name="language" defaultValue={v.language} options={[["en", "English"], ["no", "Norwegian"]]} />
          </Section>
          <Section title="Website Preferences">
            <SelectField label="URLs per page" name="pageSize" defaultValue={v.pageSize} options={["10", "25", "50", "100"]} />
            <SelectField label="Default URL priority" name="defaultPriority" defaultValue={v.defaultPriority} options={["High", "Medium", "Low"]} />
          </Section>
          <Section title="Scan Frequency">
            <SelectField label="Re-inspect URLs" name="frequency" defaultValue={v.frequency} options={["Manual only", "Daily", "Weekly", "Monthly"]} />
            <Field label="Daily Google inspection limit (per website)" name="dailyLimit" type="number" min={1} max={2000} defaultValue={v.dailyLimit} required />
            <p className="muted small mb-2">
              Scheduled checks run once a day on the server (around 02:00 UTC) for websites with a linked Search Console property. Google allows roughly 2,000 inspections per property per day.
            </p>
          </Section>
          <Section title="Notification Preferences">
            <CheckField label="In-app notifications" name="inApp" defaultChecked={v.inApp} />
            <CheckField label="Email me about new indexing errors (coming soon)" disabled checked={false} readOnly />
            <CheckField label="Weekly summary email (coming soon)" disabled checked={false} readOnly />
          </Section>
          <Section title="Account Settings">
            <Field label="Full name" name="name" type="text" required minLength={2} maxLength={100} defaultValue={v.name} />
            <Field label="Email" type="email" readOnly value={v.email} onChange={() => {}} />
            <p className="muted small">Your email is your login and cannot be changed here yet.</p>
          </Section>
        </div>
        <Button type="submit" variant="primary" icon="save">Save settings</Button>
      </form>
      <div className="mt-4"><Note>Email notifications are not available yet. Those options are shown for planning only.</Note></div>
    </>
  );
}
