"use client";

import { num } from "@/lib/format";
import { Button } from "./Button";

interface PagerProps {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  loading?: boolean;
  noun?: string;
  onPage: (page: number) => void;
}

export function Pager({ page, totalPages, total, pageSize, loading, noun = "items", onPage }: PagerProps) {
  const from = total ? (page - 1) * pageSize + 1 : 0;
  return (
    <div className="pager">
      <span className="muted">
        {num(from)}–{num(Math.min(page * pageSize, total))} of {num(total)} {noun}
      </span>
      <div className="row">
        <Button size="sm" icon="chevron-left" disabled={page <= 1 || loading} onClick={() => onPage(page - 1)}>Previous</Button>
        <span className="small">Page {page} of {totalPages}</span>
        <Button size="sm" icon="chevron-right" disabled={page >= totalPages || loading} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </div>
  );
}
