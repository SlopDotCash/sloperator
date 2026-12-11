import type { ComponentProps } from "react";
import { cn } from "../lib/cn.ts";

export type TextareaProps = Omit<ComponentProps<"textarea">, "children"> & {
  /** Marks the value as refused, visibly and through `aria-invalid`. */
  invalid?: boolean;
};

/** A text field that starts `rows` lines tall and grows with what it holds. Name it with a `Label` or `aria-label`. */
export function Textarea({ invalid = false, rows = 1, className, style, ...props }: TextareaProps) {
  return (
    <textarea
      aria-invalid={invalid || undefined}
      rows={rows}
      style={{ minHeight: `calc(${rows}lh + 1rem + 2px)`, ...style }}
      className={cn(
        "field-sizing-content w-full resize-y rounded-sm border border-input bg-background px-3 py-2 text-sm font-medium text-foreground placeholder:text-muted-foreground transition-colors duration-fast ease-standard hover:border-border-strong focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-primary/25 focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-card disabled:text-faint aria-invalid:border-destructive aria-invalid:focus-visible:border-destructive aria-invalid:focus-visible:ring-destructive/25",
        className,
      )}
      {...props}
    />
  );
}
