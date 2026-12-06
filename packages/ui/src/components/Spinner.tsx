import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";
import { cn } from "../lib/cn.ts";

const spinnerVariants = cva("animate-spin motion-reduce:animate-none", {
  variants: { size: { sm: "size-4", md: "size-6", lg: "size-8" } },
  defaultVariants: { size: "md" },
});

export type SpinnerProps = Omit<ComponentProps<"svg">, "children"> &
  VariantProps<typeof spinnerVariants> & {
    /** What is loading, for assistive technology. */
    label?: string;
  };

/** A turning ring for work whose length is unknown. */
export function Spinner({ size, label = "Loading", className, ...props }: SpinnerProps) {
  const hidden = props["aria-hidden"] === true || props["aria-hidden"] === "true";
  return (
    <LoaderCircle
      role={hidden ? undefined : "status"}
      aria-label={hidden ? undefined : label}
      aria-hidden={hidden || undefined}
      strokeWidth={2.25}
      className={cn(spinnerVariants({ size }), className)}
      {...props}
    />
  );
}
