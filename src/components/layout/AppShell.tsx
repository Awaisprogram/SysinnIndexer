"use client";

import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { ModalHost } from "@/components/overlays/ModalHost";
import { Overlay } from "@/components/overlays/Overlay";
import { UrlDrawer } from "@/components/overlays/UrlDrawer";
import { useUi } from "@/context/UiContext";
import { NotificationsPopover } from "./NotificationsPopover";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { navOpen, closeAll, popoverOpen, drawerId, modal, toasts } = useUi();

  // Close overlays and the mobile nav on route changes.
  useEffect(() => {
    closeAll();
  }, [pathname, closeAll]);

  return (
    <div className="shell" data-nav-open={navOpen}>
      <Sidebar />
      <div className="scrim" onClick={closeAll} />

      <div className="main">
        <Topbar />
        <main className="content">{children}</main>
      </div>

      {popoverOpen && <NotificationsPopover />}
      {drawerId !== null && (
        <Overlay>
          <UrlDrawer id={drawerId} />
        </Overlay>
      )}
      {modal && (
        <Overlay>
          <ModalHost modal={modal} />
        </Overlay>
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            {t.message}
          </div>
        ))}
      </div>
    </div>
  );
}
