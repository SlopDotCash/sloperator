import { cn } from "@repo/ui";

export interface SlopMarkProps {
  size?: number;
  inverse?: boolean;
  className?: string;
}

export function SlopMark({ size = 28, inverse = false, className }: SlopMarkProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true" className={cn("shrink-0", className)}>
      <rect width="64" height="64" rx="6" className={inverse ? "fill-primary-foreground" : "fill-primary"} />
      <g transform="translate(4.5 4) scale(0.86)">
        <path
          d="M44 18C40 12 22 11 21 22C20 32 44 31 43 42C42 53 24 53 19 46"
          strokeWidth="9"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={inverse ? "fill-none stroke-primary" : "fill-none stroke-primary-foreground"}
        />
        <path
          d="M16 46h6v9a3 3 0 0 1-6 0ZM25 51h6v7a3 3 0 0 1-6 0ZM34.5 49.5h5v5.5a2.5 2.5 0 0 1-5 0ZM41 18h6v10a3 3 0 0 1-6 0ZM28.9 13.6h5v6.5a2.5 2.5 0 0 1-5 0Z"
          className={inverse ? "fill-primary" : "fill-primary-foreground"}
        />
      </g>
    </svg>
  );
}

export interface SlopWordmarkProps {
  className?: string;
}

export function SlopWordmark({ className }: SlopWordmarkProps) {
  return (
    <span className={cn("font-display text-lg leading-none font-extrabold tracking-tight text-foreground", className)}>
      sloperator<span className="text-primary">.</span>
    </span>
  );
}
