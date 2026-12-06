import tokens from "@repo/design-system/tokens.json" with { type: "json" };
import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge, twMerge } from "tailwind-merge";

const DEFAULT_SHADOWS = new Set(["2xs", "xs", "sm", "md", "lg", "xl", "2xl", "none"]);

export const cnFor = (groups: Record<string, unknown>) => {
  const names = (group: string) => Object.keys(groups[group] ?? {});
  const text = names("text");
  const radius = names("rounded");
  const shadow = names("shadow").filter((name) => !DEFAULT_SHADOWS.has(name));
  const blur = names("blur");
  const animate = names("animate");
  const fontWeight = names("weight");
  const leading = names("leading");
  const tracking = names("tracking");
  const z = names("z");
  if (
    text.length + radius.length + shadow.length + blur.length + animate.length
    + fontWeight.length + leading.length + tracking.length + z.length === 0
  ) {
    return (...inputs: ClassValue[]) => twMerge(clsx(inputs));
  }
  const merge = extendTailwindMerge({
    extend: {
      theme: {
        text, radius, shadow, blur, animate,
        "font-weight": fontWeight, leading, tracking,
      },
      classGroups: { z: [{ z }] },
    },
  });
  return (...inputs: ClassValue[]) => merge(clsx(inputs));
};

/** Joins class names; a later Tailwind utility replaces an earlier one it conflicts with. */
export const cn = cnFor(tokens);

/** The ring every control shows under keyboard focus. */
export const focusRing = "outline-none focus-visible:outline-solid focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-ring";
