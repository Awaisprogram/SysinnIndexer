import type { ReactNode } from "react";
import { Icon } from "./Icon";

export function Note({ children }: { children: ReactNode }) {
  return (
    <div className="note">
      <Icon name="info" />
      <div>{children}</div>
    </div>
  );
}
