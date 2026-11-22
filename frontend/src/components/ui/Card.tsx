// src/components/ui/Card.tsx
import { HTMLAttributes, forwardRef } from "react";
import clsx from "clsx";

export type CardVariant = "default" | "flat" | "elevated" | "glass" | "interactive";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
}

const variants: Record<CardVariant, string> = {
  default: "bg-surface-primary border border-border-card shadow-card",
  flat: "bg-bg-inset border border-border-card",
  elevated: "bg-surface-primary border border-border-card shadow-[0_8px_24px_rgba(29,27,34,0.07),0_1px_2px_rgba(29,27,34,0.04)]",
  glass: "bg-surface-primary border border-border-card shadow-card",
  interactive: [
    "bg-surface-primary border border-border-card shadow-card cursor-pointer",
    "transition-[border-color,box-shadow] duration-150 ease-out",
    "hover:border-accent/30 hover:shadow-[0_4px_14px_rgba(29,27,34,0.07)]",
  ].join(" "),
};

export const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ className, variant = "default", ...props }, ref) => (
    <div
      ref={ref}
      className={clsx(
        "mezon-surface rounded-[14px] relative overflow-hidden",
        variants[variant],
        className
      )}
      {...props}
    />
  )
);

export const CardHeader = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={clsx("flex flex-col space-y-1.5 p-5 lg:p-6", className)}
      {...props}
    />
  )
);

export const CardTitle = forwardRef<HTMLParagraphElement, HTMLAttributes<HTMLHeadingElement>>(
  ({ className, ...props }, ref) => (
    <h3
      ref={ref}
      className={clsx(
        "text-[15px] font-semibold tracking-[-0.015em] text-text-primary",
        className
      )}
      {...props}
    />
  )
);

export const CardDescription = forwardRef<HTMLParagraphElement, HTMLAttributes<HTMLParagraphElement>>(
  ({ className, ...props }, ref) => (
    <p
      ref={ref}
      className={clsx("text-[13px] text-text-tertiary leading-relaxed", className)}
      {...props}
    />
  )
);

export const CardContent = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={clsx("p-5 lg:p-6 pt-0 lg:pt-0", className)} {...props} />
  )
);

export const CardFooter = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={clsx("flex items-center p-5 lg:p-6 pt-0 lg:pt-0 border-t border-separator mt-4 pt-4 lg:pt-4", className)}
      {...props}
    />
  )
);

Card.displayName = "Card";
CardHeader.displayName = "CardHeader";
CardTitle.displayName = "CardTitle";
CardDescription.displayName = "CardDescription";
CardContent.displayName = "CardContent";
CardFooter.displayName = "CardFooter";

