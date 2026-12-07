import type { ReactNode } from "react";

interface PageHeaderProps {
  title: string;
  subtitle: ReactNode;
  children?: ReactNode;
}

export function PageHeader({ title, subtitle, children }: PageHeaderProps) {
  return (
    <div className="head">
      <div>
        <h1>{title}</h1>
        <div className="muted">{subtitle}</div>
      </div>
      <div className="row">{children}</div>
    </div>
  );
}
