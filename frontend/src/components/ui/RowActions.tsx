// src/components/ui/RowActions.tsx
// Компактные действия в строке таблицы: иконки с подсказкой вместо ряда текстовых кнопок
import type { ButtonHTMLAttributes, ReactNode } from "react";
import clsx from "clsx";

export function RowActions({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={clsx("mezon-row-actions", className)} data-prevent-row-click>
      {children}
    </div>
  );
}

interface RowActionProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Подпись для подсказки и screen reader */
  label: string;
  icon: ReactNode;
  tone?: "default" | "danger" | "success";
}

export function RowAction({ label, icon, tone = "default", className, ...props }: RowActionProps) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={clsx("mezon-row-action", tone !== "default" && `mezon-row-action--${tone}`, className)}
      {...props}
    >
      {icon}
    </button>
  );
}
