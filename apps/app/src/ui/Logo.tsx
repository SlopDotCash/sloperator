import { cn } from "@repo/ui";
import type { Provider } from "../world.ts";

export type Product = Provider | "boat.dev";

const logos: Record<Product, string> = {
  Claude: new URL("./logos/claude.svg", import.meta.url).href,
  ChatGPT: new URL("./logos/chatgpt.svg", import.meta.url).href,
  Grok: new URL("./logos/grok.svg", import.meta.url).href,
  Antigravity: new URL("./logos/antigravity.svg", import.meta.url).href,
  "boat.dev": new URL("./logos/boat.svg", import.meta.url).href,
};

export function Logo({ of, className }: { of: Product; className?: string }) {
  return <img src={logos[of]} alt="" width={20} height={20} className={cn("size-5 shrink-0 object-contain", className)} />;
}
