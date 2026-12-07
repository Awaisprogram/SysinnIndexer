"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { useApp } from "@/context/AppContext";
import { NAV_GROUPS } from "@/lib/constants";
import { cn } from "@/lib/format";
import { useActions } from "@/hooks/useActions";

export function Sidebar() {
  const pathname = usePathname();
  const { state } = useApp();
  const { logout } = useActions();

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="logo">
          <Icon name="compass" />
        </span>
        IndexPilot
      </div>

      <nav className="nav">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="nav-label">{group.label}</div>
            {group.items.map((item) => (
              <Link key={item.href} href={item.href} className={cn(pathname === item.href && "active")}>
                <Icon name={item.icon} />
                {item.label}
              </Link>
            ))}
          </div>
        ))}
      </nav>

      <div className="side-foot">
        <div className="user">
          <span className="avatar">{initials(state.settings.name)}</span>
          <div>
            <b>{state.settings.name}</b>
            <div className="small muted">{state.user.email}</div>
          </div>
        </div>
        <div className="nav">
          <Link href="/settings">
            <Icon name="user-cog" />
            Account settings
          </Link>
          <button type="button" className="navbtn" onClick={logout}>
            <Icon name="log-out" />
            Sign out
          </button>
        </div>
      </div>
    </aside>
  );
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
