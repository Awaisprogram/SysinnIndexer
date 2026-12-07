"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type ModalState =
  | { kind: "scan" }
  | { kind: "addSite" }
  | { kind: "sitemap" }
  | { kind: "inspect" }
  | { kind: "importUrls" }
  | { kind: "help" };

interface Toast {
  id: number;
  message: string;
}

interface UiContextValue {
  toasts: Toast[];
  toast: (message: string) => void;
  modal: ModalState | null;
  openModal: (m: ModalState) => void;
  drawerId: number | null;
  openDrawer: (id: number) => void;
  popoverOpen: boolean;
  setPopoverOpen: (open: boolean) => void;
  navOpen: boolean;
  openNav: () => void;
  closeAll: () => void;
}

const UiContext = createContext<UiContextValue | null>(null);

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [drawerId, setDrawerId] = useState<number | null>(null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const nextId = useRef(0);

  const toast = useCallback((message: string) => {
    const id = nextId.current++;
    setToasts((t) => [...t, { id, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const closeAll = useCallback(() => {
    setModal(null);
    setDrawerId(null);
    setPopoverOpen(false);
    setNavOpen(false);
  }, []);

  const openModal = useCallback((m: ModalState) => {
    closeAll();
    setModal(m);
  }, [closeAll]);

  const openDrawer = useCallback((id: number) => {
    closeAll();
    setDrawerId(id);
  }, [closeAll]);

  const openNav = useCallback(() => setNavOpen(true), []);

  // Escape closes every overlay; clicking outside the popover closes it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeAll();
    };
    const onClick = (e: MouseEvent) => {
      const el = e.target as Element;
      if (!el.closest(".pop") && !el.closest("[data-pop-trigger]")) setPopoverOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick);
    };
  }, [closeAll]);

  const value = useMemo(
    () => ({
      toasts, toast, modal, openModal, drawerId, openDrawer,
      popoverOpen, setPopoverOpen, navOpen, openNav, closeAll,
    }),
    [toasts, toast, modal, openModal, drawerId, openDrawer, popoverOpen, navOpen, openNav, closeAll],
  );

  return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}

export function useUi() {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error("useUi must be used within UiProvider");
  return ctx;
}
