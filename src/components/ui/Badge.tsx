import type { ReactNode } from "react";
import { STATUS } from "@/lib/constants";
import { cn } from "@/lib/format";
import type { StatusKey, Tone } from "@/lib/types";

export function Badge({ tone = "", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cn("badge", tone)}>{children}</span>;
}

export function StatusBadge({ status }: { status: StatusKey }) {
  const [label, tone] = STATUS[status];
  return <Badge tone={tone}>{label}</Badge>;
}
