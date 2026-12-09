import { Button, cn } from "@repo/ui";
import { Check, Copy } from "lucide-react";
import { memo, useState } from "react";
import type { LogLine } from "../world.ts";
import { clock, keyedLogs, useDirectory } from "./here.ts";

const none: readonly LogLine[] = [];
const toneClass: Record<LogLine["tone"], string> = { Plain: "text-foreground", Good: "text-ok", Bad: "text-destructive" };

const LogRow = memo(function LogRow({ line }: { line: LogLine }) {
  return (
    <li className="flex gap-3">
      <time dateTime={new Date(line.at * 1000).toISOString()} className="shrink-0 text-muted-foreground tabular-nums">{clock(line.at)}</time>
      <span className={cn("min-w-0 wrap-break-word whitespace-pre-wrap", toneClass[line.tone])}>{line.text}</span>
    </li>
  );
});

export interface LogViewProps {
  name: string;
  label?: string;
  empty?: string;
  fill?: boolean;
  className?: string;
}

export function LogView({ name, label = "Log", empty = "Nothing yet", fill = false, className }: LogViewProps) {
  const lines = keyedLogs(useDirectory((directory) => directory.logs[name]) ?? none);
  const [copiedKey, setCopiedKey] = useState("");
  const lastKey = lines.length > 0 ? lines[lines.length - 1].key : "";
  const copied = copiedKey !== "" && copiedKey === lastKey;
  const copyAll = () => {
    if (lines.length === 0 || typeof navigator === "undefined" || !navigator.clipboard) return;
    const text = lines.map(({ line }) => `${clock(line.at)} ${line.text}`).join("\n");
    void navigator.clipboard.writeText(text).then(() => { setCopiedKey(lastKey); }, () => undefined);
  };
  return (
    <div className={cn("relative flex flex-col rounded-md", fill ? "h-full min-h-0 flex-1" : "h-72", className)}>
      {lines.length > 0 && (
        <div className="absolute top-2 right-2 z-10">
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Copy ${label}`}
            onClick={copyAll}
            className="h-7 gap-1.5 border border-border bg-card/90 px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </Button>
        </div>
      )}
      <div
        role="log"
        aria-label={label}
        tabIndex={0}
        className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto rounded-md border border-border bg-surface-well px-3.5 py-3 font-mono text-xs leading-relaxed text-foreground tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {lines.length === 0 ? <p className="m-auto text-muted-foreground">{empty}</p> : (
          <ol className="mb-auto flex flex-col gap-1 pr-16">
            {lines.map(({ key, line }) => <LogRow key={key} line={line} />)}
          </ol>
        )}
      </div>
    </div>
  );
}
