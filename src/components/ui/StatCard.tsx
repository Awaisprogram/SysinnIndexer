import { cn } from "@/lib/format";
import type { Tone } from "@/lib/types";
import { Icon, type IconName } from "./Icon";

interface StatCardProps {
  label: string;
  value: string | number;
  hint?: string;
  icon: IconName;
  tone?: Tone;
}

/** KPI card used on the Indexing Manager pages (same markup as the main overview cards). */
export function StatCard({ label, value, hint, icon, tone = "" }: StatCardProps) {
  return (
    <div className="card stat">
      <div className="row between">
        <span className="muted">{label}</span>
        <span className={cn("ico", tone)}>
          <Icon name={icon} />
        </span>
      </div>
      <b>{typeof value === "number" ? Number(value).toLocaleString("en-US") : value}</b>
      {hint && <div className="small muted">{hint}</div>}
    </div>
  );
}
