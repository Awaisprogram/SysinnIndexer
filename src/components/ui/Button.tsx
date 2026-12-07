"use client";

import { useState, type ButtonHTMLAttributes, type MouseEvent } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/format";
import { Icon, type IconName } from "./Icon";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "default" | "primary";
  size?: "md" | "sm" | "icon";
  icon?: IconName;
  loading?: boolean;
}

export function Button({
  variant = "default",
  size = "md",
  icon,
  loading = false,
  disabled,
  onClick,
  type = "button",
  className,
  children,
  ...rest
}: ButtonProps) {
  const [pending, setPending] = useState(false);
  const isLoading = loading || pending;

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (isLoading || disabled || !onClick) return;
    const result = onClick(e) as unknown;
    if (result && typeof (result as Promise<unknown>).then === "function") {
      setPending(true);
      (result as Promise<unknown>).finally(() => {
        setPending(false);
      });
    }
  };

  return (
    <button
      type={type}
      disabled={disabled || isLoading}
      onClick={handleClick}
      aria-busy={isLoading}
      className={cn(
        "btn",
        size !== "md" && size,
        variant === "primary" && "primary",
        isLoading && "opacity-70 cursor-not-allowed pointer-events-none",
        className
      )}
      {...rest}
    >
      {isLoading ? (
        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
      ) : (
        icon && <Icon name={icon} />
      )}
      {children}
    </button>
  );
}
