import type { ComponentProps, KeyboardEvent, MouseEvent } from "react";
import { Slot, Slottable } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn, focusRing } from "../lib/cn.ts";
import { Spinner } from "./Spinner.tsx";

const buttonVariants = cva(
  [
    focusRing,
    "inline-flex items-center justify-center gap-2 rounded-sm text-sm font-bold whitespace-nowrap transition-colors duration-fast ease-standard disabled:pointer-events-none disabled:border-transparent disabled:bg-surface-raised disabled:text-faint aria-disabled:pointer-events-none aria-disabled:border-transparent aria-disabled:bg-surface-raised aria-disabled:text-faint",
  ],
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-pressed",
        secondary: "border border-border-strong bg-transparent text-foreground hover:border-foreground hover:bg-foreground/6 active:bg-foreground/12",
        outline: "border border-border-strong bg-transparent text-foreground hover:border-foreground hover:bg-foreground/6 active:bg-foreground/12",
        ghost: "border border-transparent bg-transparent text-foreground hover:bg-foreground/8",
        destructive: "border border-destructive/45 bg-transparent text-destructive hover:border-destructive hover:bg-destructive/10",
      },
      size: { sm: "h-8 px-3", md: "h-9 px-4", lg: "h-10 px-6", icon: "size-9" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export type ButtonProps = ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    /** Shows a spinner and refuses clicks while work is in flight. */
    loading?: boolean;
    /** Renders the single child element with the button's styles, for a link that looks like a button. */
    asChild?: boolean;
  };

/** An action a person can take. Give one without text, such as an icon, an `aria-label`. */
export function Button({ variant, size, loading = false, asChild = false, type = "button", disabled, className, children, onClickCapture, onKeyDownCapture, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  const off = disabled || loading;
  const state = asChild
    ? off
      ? {
          "aria-disabled": true,
          tabIndex: -1,
          onClickCapture: (event: MouseEvent<HTMLButtonElement>) => {
            event.preventDefault();
            event.stopPropagation();
          },
          onKeyDownCapture: (event: KeyboardEvent<HTMLButtonElement>) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              event.stopPropagation();
            }
          },
        }
      : { onClickCapture, onKeyDownCapture }
    : { type, disabled: off, onClickCapture, onKeyDownCapture };
  return (
    <Comp aria-busy={loading || undefined} className={cn(buttonVariants({ variant, size }), className)} {...props} {...state}>
      {loading && <Spinner size="sm" aria-hidden />}
      {asChild ? <Slottable>{children}</Slottable> : children}
    </Comp>
  );
}
