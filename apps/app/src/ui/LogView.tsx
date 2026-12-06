import { cn } from "@repo/ui";
import type { LogLine } from "../world.ts";
import { useDirectory } from "./here.ts";

const none: readonly LogLine[] = [];
const toneClass: Record<LogLine["tone"], string> = { Plain: "text-foreground", Good: "text-ok", Bad: "text-destructive" };
const clock = (seconds: number) => new Date(seconds * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

export interface LogViewProps {
  name: string;
  className?: string;
}

function keyed(lines: readonly LogLine[]): Array<{ key: string; line: LogLine }> {
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const said = `${line.at} ${line.text}`;
    const times = (seen.get(said) ?? 0) + 1;
    seen.set(said, times);
    return { key: `${said} ${times}`, line };
  });
}

export function LogView({ name, className }: LogViewProps) {
  const lines = keyed(useDirectory((directory) => directory.logs[name]) ?? none);
  return (
    <div role="log" aria-label="Log" tabIndex={0} className={cn("flex h-72 flex-col-reverse overflow-y-auto rounded-md border border-border bg-card px-3 py-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}>
      {lines.length === 0 ? <p className="m-auto text-muted-foreground">Nothing yet</p> : (
        <ol className="flex flex-col gap-1">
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
