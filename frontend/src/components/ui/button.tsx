// src/components/ui/button.tsx
import { ButtonHTMLAttributes, forwardRef } from "react";
import clsx from "clsx";
import { Loader2 } from "lucide-react";

export type ButtonVariant = "default" | "outline" | "ghost" | "secondary" | "destructive" | "glass";
export type ButtonSize = "sm" | "md" | "lg" | "icon";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
}

const base = [
  "relative inline-flex items-center justify-center gap-2 font-medium select-none whitespace-nowrap",
  "transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out outline-none",
  "disabled:opacity-45 disabled:pointer-events-none",
  "active:scale-[0.98] touch-manipulation cursor-pointer",
  "focus-visible:ring-[3px] focus-visible:ring-accent/25",
].join(" ");

const variants: Record<ButtonVariant, string> = {
  default: [
    "bg-accent text-white",
    "shadow-[0_1px_2px_rgba(29,27,34,0.12)]",
    "hover:bg-accent-hover active:bg-accent-active",
  ].join(" "),
  outline: [
    "bg-surface-primary text-text-primary",
    "border border-border-field",
    "shadow-[0_1px_1px_rgba(29,27,34,0.04)]",
    "hover:bg-bg-inset hover:border-text-quaternary",
    "active:bg-fill-tertiary",
  ].join(" "),
  glass: [
    "bg-surface-primary text-text-primary",
    "border border-border-card",
    "hover:bg-bg-inset",
    "active:bg-fill-tertiary",
  ].join(" "),
  ghost: [
    "text-text-secondary bg-transparent",
    "hover:bg-fill-tertiary hover:text-text-primary",
    "active:bg-fill-secondary",
  ].join(" "),
  secondary: [
    "bg-fill-tertiary text-text-primary",
    "hover:bg-fill-secondary",
    "active:bg-fill-primary",
  ].join(" "),
  destructive: [
    "bg-macos-red text-white",
    "shadow-[0_1px_2px_rgba(29,27,34,0.12)]",
    "hover:bg-macos-red-hover active:bg-macos-red-active",
    "focus-visible:ring-macos-red/25",
  ].join(" "),
};

const sizes: Record<ButtonSize, string> = {
  sm: "text-[12.5px] px-2.5 h-8 rounded-md [&_svg]:h-3.5 [&_svg]:w-3.5",
  md: "text-[13.5px] px-3.5 h-9 rounded-lg",
  lg: "text-[14px] px-5 h-11 rounded-lg font-semibold",
  icon: "h-9 w-9 px-0 rounded-lg",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "default", size = "md", isLoading = false, children, disabled, ...props }, ref) => {
    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={clsx(base, variants[variant], sizes[size], className)}
        {...props}
      >
        {isLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {children}
      </button>
    );
  }
);
Button.displayName = "Button";

