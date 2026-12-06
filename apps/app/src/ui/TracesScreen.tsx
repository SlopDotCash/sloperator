// spec/app/traces/index.md, "Story: Store my traces in slop.cash"
import { Button, Checkbox, Dialog, DialogContent, DialogTitle, EmptyState, Label } from "@repo/ui";
import { useState } from "react";
import { useMachine } from "../../gen/app__traces.react.ts";
import { waitsForSignIn, type Trace } from "../../gen/app__traces.ts";
import * as Traces from "../traces.vibe";
import type { TraceEntry } from "../world.ts";
import { Dot, Failed, Row, Screen, type Tone } from "./bits.tsx";
import { SlopSignIn } from "./SlopSignIn.tsx";
import { useAct, useDirectory, useSloperator } from "./here.ts";

type Standing = "Recording" | "Stored" | "Refused" | "Withheld" | "Waiting" | "Here";

const shown: Record<Standing, { tone: Tone; label: string }> = {
  Recording: { tone: "Live", label: "Recording" },
  Stored: { tone: "Ok", label: "Stored in slop.cash" },
  Refused: { tone: "Bad", label: "Refused by slop.cash" },
  Withheld: { tone: "Idle", label: "Withheld" },
  Waiting: { tone: "Warn", label: "Waiting for your approval on slop.cash" },
  Here: { tone: "Idle", label: "Stays on this Mac" },
};

function standing(state: Trace, entry: TraceEntry): Standing {
  if (state.stage === "Stored" || state.stage === "Refused" || state.stage === "Recording") return state.stage;
  if (!state.share) return "Withheld";
  return entry.kind === "Contributor" && waitsForSignIn(state) ? "Waiting" : "Here";
}

function size(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : bytes < 1_048_576 ? `${(bytes / 1024).toFixed(1)} kB` : `${(bytes / 1_048_576).toFixed(1)} MB`;
}

function age(seconds: number): string {
  const past = Math.max(0, seconds);
  return past < 60 ? "now" : past < 3600 ? `${Math.floor(past / 60)} min` : past < 86_400 ? `${Math.floor(past / 3600)} h` : `${Math.floor(past / 86_400)} d`;
}

interface TraceRowProps {
  entry: TraceEntry;
  onOpen: (entry: TraceEntry) => void;
}

function TraceRow({ entry, onOpen }: TraceRowProps) {
  const { world } = useSloperator();
  const { state, can } = useMachine(world.trace(entry.id));
  const at = useDirectory((directory) => directory.at);
  const { act, busy, failed } = useAct();
  if (!state) return null;
  const now = standing(state, entry);
  return (
    <Row>
      <Dot tone={shown[now].tone} label={shown[now].label} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">
          {entry.project}{" "}
          {entry.url !== "" ? <a className="text-primary underline" href={entry.url} target="_blank" rel="noreferrer">#{entry.pull}</a> : entry.pull > 0 ? `#${entry.pull}` : null}
        </span>
        {now === "Refused" && <span className="truncate text-xs text-destructive">{entry.why}</span>}
        {now === "Waiting" && <span className="truncate text-xs text-muted-foreground">{shown.Waiting.label}</span>}
      </div>
      <span className="w-16 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{size(entry.bytes)}</span>
      <time className="w-14 shrink-0 text-right text-xs text-muted-foreground tabular-nums" dateTime={new Date(entry.at * 1000).toISOString()}>{age(at - entry.at)}</time>
      <Button variant="ghost" size="sm" disabled={busy} aria-label={`Open the cleaned trace of ${entry.project} #${entry.pull}`} onClick={() => onOpen(entry)}>Open</Button>
      {can({ type: "withhold" }) && <Button variant="outline" size="sm" disabled={busy} aria-label={`Withhold the trace of ${entry.project} #${entry.pull}`} onClick={() => void act(Traces.withhold(entry.id))}>Withhold</Button>}
      <Button variant="ghost" size="sm" disabled={busy} aria-label={`Remove the trace of ${entry.project} #${entry.pull} from this Mac`} onClick={() => void act(Traces.remove(entry.id))}>Remove</Button>
      <Failed tag={failed} />
    </Row>
  );
}

export function TracesScreen() {
  const traces = useDirectory((directory) => directory.traces);
  const sharing = useDirectory((directory) => directory.shareTraces);
  const { act, busy, failed } = useAct();
  const [opened, setOpened] = useState<{ title: string; text: string }>();

  const open = async (entry: TraceEntry) => {
    const text = await act(Traces.read(entry.id));
    if (text !== undefined) setOpened({ title: `${entry.project}${entry.pull > 0 ? ` #${entry.pull}` : ""}`, text });
  };

  return (
    <Screen title="Traces" actions={<SlopSignIn />}>
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Checkbox id="share-traces" checked={sharing} disabled={busy} onCheckedChange={(next) => void act(Traces.setShare(next === true))} />
          <Label htmlFor="share-traces">Store new contribution traces in slop.cash, private and for good</Label>
        </div>
        <p className="text-sm text-muted-foreground">A stored trace doubles the Points of its pull request. Nothing is sold. Maintainer traces stay on this Mac.</p>
      </div>
      {traces.length === 0 ? <EmptyState title="No runs yet" /> : (
        <ul>
          {traces.map((entry) => <TraceRow key={entry.id} entry={entry} onOpen={(found) => void open(found)} />)}
        </ul>
      )}
      <Failed tag={failed} />
      <Dialog open={opened !== undefined} onOpenChange={(next) => { if (!next) setOpened(undefined); }}>
        <DialogContent>
          <DialogTitle>{opened?.title}</DialogTitle>
          <pre className="max-h-96 overflow-auto rounded-md bg-muted p-3 font-mono text-xs whitespace-pre-wrap">{opened?.text}</pre>
        </DialogContent>
      </Dialog>
    </Screen>
  );
}
