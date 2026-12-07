"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { useUi } from "@/context/UiContext";
import type { FormValues } from "@/lib/types";

export function Modal({ title, children }: { title: string; children: ReactNode }) {
  const { closeAll } = useUi();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    el?.querySelector<HTMLElement>("input")?.focus() ?? el?.querySelector<HTMLElement>("button")?.focus();
  }, []);

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
      <div className="row between mb-4">
        <h2>{title}</h2>
        <Button size="icon" icon="x" aria-label="Close" onClick={closeAll} />
      </div>
      {children}
    </div>
  );
}

interface ModalFormProps {
  submitLabel: string;
  onSubmit: (values: FormValues) => void | Promise<void>;
  children: ReactNode;
}

/** A form inside a modal with Cancel / Submit actions. */
export function ModalForm({ submitLabel, onSubmit, children }: ModalFormProps) {
  const { closeAll } = useUi();
  const [busy, setBusy] = useState(false);
  const handle = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const values = Object.fromEntries(new FormData(e.currentTarget)) as FormValues;
    setBusy(true);
    try {
      await onSubmit(values);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={handle}>
      {children}
      <div className="row justify-end">
        <Button onClick={closeAll}>Cancel</Button>
        <Button type="submit" variant="primary" loading={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
