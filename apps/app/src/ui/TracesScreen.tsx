// spec/app/traces/index.md, "Story: Store my traces in slop.cash"
import { Button, Checkbox, Dialog, DialogContent, DialogTitle, EmptyState, Label } from "@repo/ui";
import { useState } from "react";
import { useMachine } from "../../gen/app__traces.react.ts";
import { onThisMac, waitsForSignIn, type Trace } from "../../gen/app__traces.ts";
import * as Traces from "../traces.vibe";
import type { TraceEntry } from "../world.ts";
import { Dot, Failed, Out, Row, Screen, type Tone } from "./bits.tsx";
import { SlopSignIn } from "./SlopSignIn.tsx";
import { useAct, useDirectory, useSloperator } from "./here.ts";

type Standing = "Recording" | "Sending" | "Stored" | "StoredOnly" | "Refused" | "Withheld" | "Waiting" | "Here";

const shown: Record<Standing, { tone: Tone; label: string }> = {
  Recording: { tone: "Live", label: "Recording" },
  Sending: { tone: "Live", label: "Storing in slop.cash" },
  Stored: { tone: "Ok", label: "Stored in slop.cash" },
  StoredOnly: { tone: "Ok", label: "Stored in slop.cash, removed from this Mac" },
  Refused: { tone: "Bad", label: "Refused by slop.cash" },
  Withheld: { tone: "Idle", label: "Withheld" },
  Waiting: { tone: "Warn", label: "Waiting for your approval on slop.cash" },
  Here: { tone: "Idle", label: "Stays on this Mac" },
};

function standing(state: Trace, entry: TraceEntry): Standing {
  if (state.sending) return "Sending";
  if (state.stage === "Stored") return state.discarded ? "StoredOnly" : "Stored";
  if (state.stage === "Refused" || state.stage === "Recording") return state.stage;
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
  const { act, busy, failed, why } = useAct();
  if (!state) return null;
  const now = standing(state, entry);
  return (
    <Row>
      <Dot tone={shown[now].tone} label={shown[now].label} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">
          {entry.project}{" "}
          {entry.url !== "" ? <Out className="text-primary" href={entry.url}>#{entry.pull}</Out> : entry.pull > 0 ? `#${entry.pull}` : null}
        </span>
        {(now === "Refused" || now === "Withheld") && entry.why !== "" && <span className="truncate text-xs text-destructive">{entry.why}</span>}
        {(now === "Waiting" || now === "Sending" || now === "StoredOnly") && <span className="truncate text-xs text-muted-foreground">{shown[now].label}</span>}
      </div>
      <span className="w-16 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{size(entry.bytes)}</span>
      <time className="w-14 shrink-0 text-right text-xs text-muted-foreground tabular-nums" dateTime={new Date(entry.at * 1000).toISOString()}>{age(at - entry.at)}</time>
      {onThisMac(state) && <Button variant="ghost" size="sm" disabled={busy} aria-label={`Open the trace of ${entry.project} #${entry.pull}`} onClick={() => onOpen(entry)}>Open</Button>}
      {can({ type: "withhold" }) && <Button variant="outline" size="sm" disabled={busy} aria-label={`Withhold the trace of ${entry.project} #${entry.pull}`} onClick={() => void act(Traces.withhold(entry.id))}>Withhold</Button>}
      {entry.kind === "Contributor" && can({ type: "shareAgain" }) && <Button variant="outline" size="sm" disabled={busy} aria-label={`Share the trace of ${entry.project} #${entry.pull} with slop.cash`} onClick={() => void act(Traces.share(entry.id))}>Share</Button>}
      {can({ type: "discard" }) && <Button variant="ghost" size="sm" disabled={busy} onClick={() => void act(Traces.remove(entry.id))}>Remove from this Mac</Button>}
      <Failed tag={failed} why={why} />
    </Row>
  );
}

export function TracesScreen() {
  const traces = useDirectory((directory) => directory.traces);
  const sharing = useDirectory((directory) => directory.shareTraces);
  const { act, busy, failed, why } = useAct();
  const [opened, setOpened] = useState<{ title: string; about: string; text: string }>();

  const open = async (entry: TraceEntry) => {
    const text = await act(Traces.read(entry.id));
    if (text !== undefined) setOpened({ title: `${entry.project}${entry.pull > 0 ? ` #${entry.pull}` : ""}`, about: `${size(entry.bytes)} · ${Traces.mediaOf(entry)} · sha256 ${entry.sha256}`, text });
  };

  return (
    <Screen title="Traces" actions={<SlopSignIn />}>
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Checkbox id="share-traces" checked={sharing} disabled={busy} onCheckedChange={(next) => void act(Traces.setShare(next === true))} />
          <Label htmlFor="share-traces">Store contribution traces in slop.cash, private and for good</Label>
        </div>
        <p className="text-sm text-muted-foreground">A qualifying trace doubles the Points of its pull request. Nothing is sold. Maintainer traces stay on this Mac.</p>
      </div>
      {traces.length === 0 ? <EmptyState title="No runs yet" /> : (
        <ul>
          {traces.map((entry) => <TraceRow key={entry.id} entry={entry} onOpen={(found) => void open(found)} />)}
        </ul>
      )}
      <Failed tag={failed} why={why} />
      <Dialog open={opened !== undefined} onOpenChange={(next) => { if (!next) setOpened(undefined); }}>
        <DialogContent>
          <DialogTitle>{opened?.title}</DialogTitle>
          <p className="truncate font-mono text-xs text-muted-foreground">{opened?.about}</p>
          <pre className="max-h-96 overflow-auto rounded-md bg-muted p-3 font-mono text-xs whitespace-pre-wrap">{opened?.text}</pre>
        </DialogContent>
      </Dialog>
    </Screen>
  );
}
