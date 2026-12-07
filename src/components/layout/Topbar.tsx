"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Options } from "@/components/ui/Fields";
import { Icon } from "@/components/ui/Icon";
import { useApp } from "@/context/AppContext";
import { useUi } from "@/context/UiContext";
import { useActions } from "@/hooks/useActions";
import { initials } from "./Sidebar";

export function Topbar() {
  const router = useRouter();
  const { state, update, resetExplorer } = useApp();
  const { openNav, openModal, popoverOpen, setPopoverOpen } = useUi();
  const { switchSite, toggleTheme } = useActions();

  const onSearch = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const q = (new FormData(e.currentTarget).get("q") as string) ?? "";
    resetExplorer({ q });
    router.push("/urls");
  };

  const toggleNotifications = () => {
    const open = !popoverOpen;
    setPopoverOpen(open);
    if (open)
      update((d) => {
        d.lastSeen = new Date().toISOString();
      });
  };

  const unreadCount = state.activity.filter((a) => a.at > state.lastSeen).length;
  const unread = state.settings.inApp && unreadCount ? unreadCount : "";

  return (
    <header className="topbar">
      <Button size="icon" className="menu-btn" icon="menu" aria-label="Open menu" onClick={openNav} />
      <select id="siteSelect" aria-label="Current website" value={state.current} onChange={(e) => switchSite(e.target.value)}>
        {state.sites.length ? <Options options={state.sites.map((s) => [s.id, s.domain])} /> : <option value="">No website yet</option>}
      </select>
      <form className="search" onSubmit={onSearch}>
        <Icon name="search" />
        <input name="q" placeholder="Search URLs and press Enter" aria-label="Search URLs" />
      </form>
      <span className="spacer" />
      <Button size="icon" icon="moon" aria-label="Toggle theme" onClick={toggleTheme} />
      <Button size="icon" icon="bell" aria-label="Notifications" data-pop-trigger onClick={toggleNotifications}>
        <span className="small blue">{unread}</span>
      </Button>
      <Button size="icon" className="hide-xs" icon="circle-help" aria-label="Help" onClick={() => openModal({ kind: "help" })} />
      <Link className="avatar" href="/settings" aria-label="Profile">
        {initials(state.settings.name)}
      </Link>
    </header>
  );
}
