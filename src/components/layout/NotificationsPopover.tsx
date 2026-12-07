"use client";

import { Icon } from "@/components/ui/Icon";
import { useApp } from "@/context/AppContext";
import { fmtTime } from "@/lib/format";
import { cn } from "@/lib/format";

export function NotificationsPopover() {
  const { state } = useApp();

  return (
    <div className="pop">
      <h2 className="py-1.5">Notifications</h2>
      <div className="list">
        {state.activity.slice(0, 5).map((a, i) => (
          <div key={i}>
            <span className={cn("ico", a.color)}>
              <Icon name={a.icon} />
            </span>
            <div>
              {a.text}
              <div className="small muted">
                {state.sites.find((s) => s.id === a.site)?.domain ?? ""} · {fmtTime(a.at)}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
