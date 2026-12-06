import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../lib/cn.ts";

const alertVariants = cva("rounded-md border px-4 py-3 text-sm font-medium", {
  variants: {
    variant: {
      info: "border-info/35 bg-info/10 text-info",
      ok: "border-ok/35 bg-ok/10 text-ok",
      warn: "border-warn/35 bg-warn/10 text-warn",
      destructive: "border-destructive/40 bg-destructive/10 text-destructive",
    },
  },
  defaultVariants: { variant: "info" },
});

export type AlertProps = ComponentProps<"div"> & VariantProps<typeof alertVariants>;

/** A message about what just happened. `warn` and `destructive` interrupt a screen reader; the others wait their turn. */
export function Alert({ variant, className, ...props }: AlertProps) {
  const urgent = variant === "warn" || variant === "destructive";
  return <div role={urgent ? "alert" : "status"} className={cn(alertVariants({ variant }), className)} {...props} />;
}
