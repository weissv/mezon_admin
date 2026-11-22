// src/components/ui/Badge.tsx
import { HTMLAttributes, forwardRef } from "react";
import clsx from "clsx";

export type BadgeVariant = "default" | "success" | "warning" | "danger" | "purple" | "neutral" | "outline" | "glass";

export interface BadgeProps extends HTMLAttributes<HTMLDivElement> {
  variant?: BadgeVariant;
  dot?: boolean;
}

const base = "inline-flex items-center gap-1.5 px-2 h-[22px] rounded-md text-[12px] font-medium leading-none whitespace-nowrap";

const variants: Record<BadgeVariant, string> = {
  default: "bg-accent-tint text-accent",
  success: "bg-tint-green text-[var(--text-success)]",
  warning: "bg-tint-orange text-[var(--text-warning)]",
  danger:  "bg-tint-red text-[var(--text-danger)]",
  purple:  "bg-tint-purple text-macos-purple",
  neutral: "bg-fill-tertiary text-text-secondary",
  outline: "border border-border-field text-text-secondary bg-surface-primary",
  glass:   "border border-border-card text-text-secondary bg-surface-primary",
};

const dotColors: Record<BadgeVariant, string> = {
  default: "bg-accent",
  success: "bg-macos-green",
  warning: "bg-macos-orange",
  danger:  "bg-macos-red",
  purple:  "bg-macos-purple",
  neutral: "bg-text-tertiary",
  outline: "bg-text-tertiary",
  glass:   "bg-accent",
};

export const Badge = forwardRef<HTMLDivElement, BadgeProps>(
  ({ className, variant = "default", dot = false, children, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={clsx(base, variants[variant], className)}
        {...props}
      >
        {dot && <span className={clsx("w-1.5 h-1.5 rounded-full shrink-0", dotColors[variant])} />}
        {children}
      </div>
    );
  }
);
Badge.displayName = "Badge";

