"use client";

import type { ReactNode } from "react";
import { useUi } from "@/context/UiContext";

/** Dimmed backdrop; clicking it (not its children) closes everything. */
export function Overlay({ children }: { children: ReactNode }) {
  const { closeAll } = useUi();
  return (
    <div
      className="overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeAll();
      }}
    >
      {children}
    </div>
  );
}
