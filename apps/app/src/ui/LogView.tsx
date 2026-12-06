import { cn } from "@repo/ui";
import type { LogLine } from "../world.ts";
import { clock, keyedLogs, useDirectory } from "./here.ts";

const none: readonly LogLine[] = [];
const toneClass: Record<LogLine["tone"], string> = { Plain: "text-foreground", Good: "text-ok", Bad: "text-destructive" };

export interface LogViewProps {
  name: string;
  label?: string;
  empty?: string;
  className?: string;
}

export function LogView({ name, label = "Log", empty = "Nothing yet", className }: LogViewProps) {
  const lines = keyedLogs(useDirectory((directory) => directory.logs[name]) ?? none);
  return (
    <div
      role="log"
      aria-label={label}
      tabIndex={0}
      className={cn(
        "flex h-72 flex-col-reverse overflow-y-auto rounded-md border border-border bg-surface-well px-3.5 py-3 font-mono text-xs leading-relaxed text-foreground tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {lines.length === 0 ? <p className="m-auto text-muted-foreground">{empty}</p> : (
        <ol className="mb-auto flex flex-col gap-1">
          {lines.map(({ key, line }) => (
            <li key={key} className="flex gap-3">
              <time dateTime={new Date(line.at * 1000).toISOString()} className="shrink-0 text-muted-foreground tabular-nums">{clock(line.at)}</time>
              <span className={cn("min-w-0 break-words whitespace-pre-wrap", toneClass[line.tone])}>{line.text}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
