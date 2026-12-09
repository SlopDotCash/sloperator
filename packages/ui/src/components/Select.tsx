import type { ComponentProps } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "../lib/cn.ts";

export type SelectProps = ComponentProps<"select"> & {
  /** Marks the selection as refused, visibly and through `aria-invalid`. */
  invalid?: boolean;
};

/** A single-choice drop-down list. Name it with a `Label` or `aria-label`. */
export function Select({ invalid = false, className, ...props }: SelectProps) {
  return (
    <div className={cn("relative grid h-9 w-full grid-cols-1 items-center text-sm font-medium", className)}>
      <select
        aria-invalid={invalid || undefined}
        className="peer col-start-1 row-start-1 h-full w-full appearance-none rounded-sm border border-input bg-background pr-9 pl-3 text-foreground transition-colors duration-fast ease-standard hover:border-border-strong focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-primary/25 focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-card disabled:text-faint aria-invalid:border-destructive aria-invalid:focus-visible:border-destructive aria-invalid:focus-visible:ring-destructive/25"
        {...props}
      />
      <ChevronDown aria-hidden className="pointer-events-none col-start-1 row-start-1 mr-3 size-4 justify-self-end text-muted-foreground peer-disabled:text-faint" />
    </div>
  );
}
