// spec/app/contributor/index.md, "Story: Contribute where it pays most"; spec/app/contributor/item.md, "Story: Do everything there is to do"; spec/app/traces/index.md, "Story: Store my traces in slop.cash"
import { Alert, Button, Checkbox, Dialog, DialogContent, DialogTitle, EmptyState, Input, Label, Select, Textarea, cn } from "@repo/ui";
import { Effect, Stream } from "effect";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { useMachine as useBoat } from "../../gen/app__boat.react.ts";
import { useMachine as useQueue } from "../../gen/app__contributor.react.ts";
import { useMachine as useItem } from "../../gen/app__contributor__item.react.ts";
import { type Item, type Stage, droppedAsRefused, maxAttempts } from "../../gen/app__contributor__item.ts";
import { Machine as TraceMachine } from "../../gen/app__traces.effect.vibe";
import { useMachine as useTrace } from "../../gen/app__traces.react.ts";
import { onThisMac, waitsForSignIn, type Trace } from "../../gen/app__traces.ts";
import * as Contributor from "../contributor.vibe";
import * as Traces from "../traces.vibe";
import type { FundedEntry, ItemEntry, TraceEntry } from "../world.ts";
import { Dot, Failed, Out, Row, Screen, type Tone } from "./bits.tsx";
import { type Acting, clock, contributorShown, money, providerNames, useAct, useDirectory, useSloperator } from "./here.ts";
import { LogView } from "./LogView.tsx";
import { SlopSignIn } from "./SlopSignIn.tsx";

const kinds: readonly { kind: ItemEntry["kind"]; label: string }[] = [
  { kind: "Gap", label: "Gaps" },
  { kind: "Issue", label: "Issues" },
  { kind: "Review", label: "Reviews" },
  { kind: "Proof", label: "Proof" },
];

const staged: Record<Stage, { tone: Tone; label: string }> = {
  Unseen: { tone: "Idle", label: "Not looked at" },
  Found: { tone: "Idle", label: "To do" },
  Skipped: { tone: "Idle", label: "Skipped: someone has it" },
  Working: { tone: "Live", label: "Working" },
  Submitted: { tone: "Warn", label: "Submitted" },
  Done: { tone: "Ok", label: "Done" },
  Dropped: { tone: "Bad", label: "Dropped: no proof" },
};

const badgeTone: Record<Tone, string> = {
  Ok: "border-ok/35 bg-ok/10 text-ok",
  Warn: "border-warn/35 bg-warn/10 text-warn",
  Bad: "border-destructive/35 bg-destructive/10 text-destructive",
  Live: "border-info/35 bg-info/10 text-info",
  Info: "border-info/35 bg-info/10 text-info",
  Idle: "border-border-strong bg-surface-raised text-muted-foreground",
};

type TraceStanding = "Recording" | "Sending" | "Stored" | "StoredOnly" | "Refused" | "Withheld" | "Waiting" | "Here";

const traceShown: Record<TraceStanding, { tone: Tone; chip: string; label: string }> = {
  Recording: { tone: "Live", chip: "Recording", label: "Recording" },
  Sending: { tone: "Live", chip: "Storing", label: "Storing in slop.cash" },
  Stored: { tone: "Ok", chip: "Stored", label: "Stored in slop.cash · permanent" },
  StoredOnly: { tone: "Ok", chip: "Stored", label: "Stored in slop.cash · permanent · removed from this Mac" },
  Refused: { tone: "Bad", chip: "Refused", label: "Refused by slop.cash" },
  Withheld: { tone: "Idle", chip: "Withheld", label: "Withheld" },
  Waiting: { tone: "Warn", chip: "Waiting", label: "Waiting for your approval on slop.cash" },
  Here: { tone: "Idle", chip: "On Mac", label: "Stays on this Mac" },
};

function traceStanding(state: Trace, entry: TraceEntry): TraceStanding {
  if (state.sending) return "Sending";
  if (state.stage === "Stored") return state.discarded ? "StoredOnly" : "Stored";
  if (state.stage === "Refused" || state.stage === "Recording") return state.stage;
  if (!state.share) return "Withheld";
  return entry.kind === "Contributor" && waitsForSignIn(state) ? "Waiting" : "Here";
}

function traceSize(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : bytes < 1_048_576 ? `${(bytes / 1024).toFixed(1)} kB` : `${(bytes / 1_048_576).toFixed(1)} MB`;
}

function traceAge(seconds: number): string {
  const past = Math.max(0, seconds);
  return past < 60 ? "now" : past < 3600 ? `${Math.floor(past / 60)} min` : past < 86_400 ? `${Math.floor(past / 3600)} h` : `${Math.floor(past / 86_400)} d`;
}

const traceRef = (entry: TraceEntry): string => (entry.pull > 0 ? `${entry.project} #${entry.pull}` : entry.project);

function useWaitingTraces(traces: readonly TraceEntry[]): number {
  const { world } = useSloperator();
  const idsKey = traces.filter((entry) => entry.kind === "Contributor").map((entry) => entry.id).join("\0");
  const countRef = useRef(0);
  const subscribe = useCallback((notify: () => void) => {
    const ids = idsKey === "" ? [] : idsKey.split("\0");
    if (ids.length === 0) {
      countRef.current = 0;
      return () => undefined;
    }
    const waiting = new Map<string, boolean>();
    const fibers = ids.map((id) =>
      world.trace(id).runFork(
        Effect.gen(function* () {
          const machine = yield* TraceMachine;
          yield* Stream.runForEach(machine.changes, (state) =>
            Effect.sync(() => {
              const next = waitsForSignIn(state);
              if (waiting.get(id) === next) return;
              waiting.set(id, next);
              let total = 0;
              for (const value of waiting.values()) if (value) total += 1;
              if (countRef.current === total) return;
              countRef.current = total;
              notify();
            }),
          );
        }),
      ),
    );
    return () => {
      for (const fiber of fibers) fiber.interruptUnsafe();
    };
  }, [world, idsKey]);
  const getSnapshot = useCallback(() => (idsKey === "" ? 0 : countRef.current), [idsKey]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

const shownOf = (item: Item): { tone: Tone; label: string } => (droppedAsRefused(item) ? { tone: "Bad", label: "Dropped: GitHub refused it" } : item.stage === "Working" && item.refusals > 0 ? { tone: "Warn", label: "Submission refused: trying again" } : staged[item.stage]);
const pullOf = (entry: ItemEntry): number => (entry.kind === "Proof" ? entry.number : Number(/\/pull\/(\d+)$/.exec(entry.result)?.[1] ?? 0));

function ItemRow({ entry, fees }: { entry: ItemEntry; fees: readonly string[] }) {
  const { world } = useSloperator();
  const { state } = useItem(world.item(entry.id));
  if (!state) return null;
  const { tone, label } = shownOf(state);
  const out = state.stage === "Skipped" || state.stage === "Dropped";
  const fee = pullOf(entry) > 0 && fees.includes(String(pullOf(entry)));
  return (
    <li className="flex items-center gap-3 px-4 py-2.5 text-sm transition-colors duration-fast ease-standard hover:bg-surface-raised/40">
      <Dot tone={tone} label={label} />
      <Out className={cn("min-w-0 flex-1 truncate no-underline hover:underline", out && "text-muted-foreground line-through")} href={entry.result || entry.url}>
        {entry.number > 0 ? <span className="mr-1.5 font-mono text-xs text-muted-foreground tabular-nums">#{entry.number}</span> : null}
        {entry.title}
      </Out>
      {state.attempts > 0 && state.stage !== "Done" && <span aria-label="Attempts used" className="font-mono text-xs text-muted-foreground tabular-nums">{state.attempts}/{maxAttempts}</span>}
      {fee && <span title="Pay it on slop.cash yourself if you want this pull request counted. Sloperator never pays." className="inline-flex shrink-0 items-center rounded-sm border border-warn/35 bg-warn/10 px-2 py-0.5 text-xs font-bold text-warn">fee asked</span>}
      {entry.result !== "" && <Out className="shrink-0 font-mono text-xs font-medium text-primary" href={entry.result}>{entry.kind === "Review" ? "review" : "pull request"}</Out>}
    </li>
  );
}

function Inventory({ project }: { project: FundedEntry }) {
  const fees = useDirectory((directory) => directory.kept[`contributor/${project.id}/fees`] ?? "").split(",");
  return (
    <section aria-label={`Work in ${project.repo}`} className="flex flex-col gap-4">
      {project.items.length === 0 ? <EmptyState title={project.inventoried ? "Nothing to do here" : "No inventory yet"} /> : kinds.map(({ kind, label }) => {
        const items = project.items.filter((entry) => entry.kind === kind);
        return items.length === 0 ? null : (
          <div key={kind} className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-xs font-semibold tracking-widest text-muted-foreground uppercase">{label}</h2>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">{items.length}</span>
            </div>
            <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">{items.map((entry) => <ItemRow key={entry.id} entry={entry} fees={fees} />)}</ul>
          </div>
        );
      })}
      <LogView name={`contributor/${project.id}`} label={`Log of ${project.repo}`} className="h-56 bg-surface-well" />
    </section>
  );
}

interface TraceRowProps {
  entry: TraceEntry;
  opening: boolean;
  onOpen: (entry: TraceEntry) => void;
  onAskRemove: (entry: TraceEntry, stored: boolean) => void;
}

function TraceRow({ entry, opening, onOpen, onAskRemove }: TraceRowProps) {
  const { world } = useSloperator();
  const { state, can } = useTrace(world.trace(entry.id));
  const at = useDirectory((directory) => directory.at);
  const { act, busy, failed, why } = useAct();
  if (!state) return null;
  const now = traceStanding(state, entry);
  const ref = traceRef(entry);
  const disabled = busy || opening;
  const subtitle = (now === "Refused" || now === "Withheld") && entry.why !== "" ? `${traceShown[now].label} · ${entry.why}` : traceShown[now].label;
  return (
    <li className="flex flex-col gap-2 px-4 py-3 transition-colors duration-fast ease-standard hover:bg-surface-raised/40">
      <div className="flex min-h-8 items-center gap-3">
        <Dot tone={traceShown[now].tone} label={traceShown[now].label} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <span className="truncate font-mono text-sm font-semibold text-foreground">
              {entry.project}{" "}
              {entry.url !== "" ? <Out className="font-mono text-primary tabular-nums" href={entry.url}>#{entry.pull}</Out> : entry.pull > 0 ? <span className="font-mono text-muted-foreground tabular-nums">#{entry.pull}</span> : null}
            </span>
            <span className={cn("inline-flex shrink-0 items-center rounded-sm border px-2 py-0.5 text-xs font-bold", badgeTone[traceShown[now].tone])}>{traceShown[now].chip}</span>
          </div>
          <span className={now === "Refused" ? "truncate text-xs font-medium text-destructive" : "truncate text-xs text-muted-foreground"}>{subtitle}</span>
        </div>
        <span className="w-16 shrink-0 text-right font-mono text-xs text-muted-foreground tabular-nums">{now === "StoredOnly" ? "–" : traceSize(entry.bytes)}</span>
        <time className="w-14 shrink-0 text-right font-mono text-xs text-muted-foreground tabular-nums" dateTime={new Date(entry.at * 1000).toISOString()}>{traceAge(at - entry.at)}</time>
        <div className="flex shrink-0 items-center gap-1.5">
          {onThisMac(state) && <Button variant="ghost" size="sm" disabled={disabled} aria-label={`Open the trace of ${ref}`} onClick={() => onOpen(entry)}>Open</Button>}
          {entry.kind === "Contributor" && (state.linked || state.stage === "Recording") && can({ type: "withhold" }) && <Button variant="outline" size="sm" disabled={disabled} aria-label={`Withhold the trace of ${ref}`} onClick={() => void act(Traces.withhold(entry.id))}>Withhold</Button>}
          {entry.kind === "Contributor" && (state.linked || state.stage === "Recording") && can({ type: "shareAgain" }) && <Button variant="outline" size="sm" disabled={disabled} aria-label={`Share the trace of ${ref} with slop.cash`} onClick={() => void act(Traces.share(entry.id))}>Share</Button>}
          {can({ type: "discard" }) && <Button variant="ghost" size="sm" disabled={disabled} aria-label={`Remove the trace of ${ref} from this Mac`} onClick={() => onAskRemove(entry, state.stage === "Stored")}>Remove from this Mac</Button>}
        </div>
      </div>
      <Failed tag={failed} why={why} />
    </li>
  );
}

function RecentTraces({ traces, waitingCount }: { traces: readonly TraceEntry[]; waitingCount: number }) {
  const { act, busy, failed, why } = useAct();
  const [toggled, setToggled] = useState<boolean>();
  const [opened, setOpened] = useState<{ title: string; about: string; text: string }>();
  const [removing, setRemoving] = useState<{ entry: TraceEntry; stored: boolean }>();
  const open = toggled ?? waitingCount > 0;

  const inspect = async (entry: TraceEntry) => {
    const text = await act(Traces.read(entry.id));
    if (text !== undefined) setOpened({ title: traceRef(entry), about: `${traceSize(entry.bytes)} · ${Traces.mediaOf(entry)} · sha256 ${entry.sha256}`, text });
  };

  const confirmRemove = async () => {
    if (!removing) return;
    const target = removing.entry;
    setRemoving(undefined);
    await act(Traces.remove(target.id));
  };

  return (
    <section aria-label="Recent traces" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setToggled(!open)}
          className="inline-flex items-center gap-2 rounded-sm font-display text-xs font-semibold tracking-widest text-muted-foreground uppercase outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>{open ? "▾" : "▸"} Recent traces</span>
          <span className="font-mono tabular-nums">{traces.length}</span>
          {waitingCount > 0 && (
            <span className={cn("inline-flex items-center rounded-sm border px-1.5 py-0.5 text-xs font-bold tracking-normal normal-case", badgeTone.Warn)}>
              {waitingCount} waiting
            </span>
          )}
        </button>
      </div>
      {open && (
        traces.length === 0 ? <EmptyState title="No runs yet" /> : (
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
            {traces.map((entry) => (
              <TraceRow
                key={entry.id}
                entry={entry}
                opening={busy}
                onOpen={(found) => void inspect(found)}
                onAskRemove={(target, stored) => setRemoving({ entry: target, stored })}
              />
            ))}
          </ul>
        )
      )}
      <Failed tag={failed} why={why} />
      <Dialog open={opened !== undefined} onOpenChange={(next) => { if (!next) setOpened(undefined); }}>
        <DialogContent className="max-w-3xl">
          <DialogTitle className="font-mono">{opened?.title}</DialogTitle>
          <p className="truncate rounded-md border border-border bg-surface-well px-3 py-1.5 font-mono text-xs text-muted-foreground tabular-nums">{opened?.about}</p>
          <pre className="max-h-96 overflow-auto rounded-md border border-border bg-surface-well p-4 font-mono text-xs whitespace-pre-wrap text-foreground tabular-nums">{opened?.text}</pre>
        </DialogContent>
      </Dialog>
      <Dialog open={removing !== undefined} onOpenChange={(next) => { if (!next) setRemoving(undefined); }}>
        <DialogContent>
          <DialogTitle>Remove {removing ? traceRef(removing.entry) : ""} from this Mac?</DialogTitle>
          <p className="text-sm text-muted-foreground">
            {removing?.stored
              ? "Deletes the cleaned trace copy on this Mac. What slop.cash already holds is permanent and stays there."
              : "Deletes the cleaned trace file from this Mac."}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRemoving(undefined)}>Keep</Button>
            <Button variant="destructive" onClick={() => void confirmRemove()}>Remove from this Mac</Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function SettingsForm({ acting, queueTraces, waitingCount }: { acting: Acting; queueTraces: boolean; waitingCount: number }) {
  const { world } = useSloperator();
  const settings = useDirectory((directory) => directory.contributor);
  const accounts = useDirectory((directory) => directory.accounts);
  const boat = useBoat(world.boat).state;
  const [model, setModel] = useState(settings.model);
  const [prompt, setPrompt] = useState(settings.prompt);
  const { act, busy } = acting;
  const removed = settings.account !== "" && !accounts.some((account) => account.id === settings.account);
  const changed = model.trim() !== settings.model || prompt !== settings.prompt;
  const boatSignedIn = boat?.link === "SignedIn";
  const sharing = settings.traces && queueTraces;
  return (
    <form aria-label="Contributor settings" className="grid grid-cols-1 gap-x-4 gap-y-4 rounded-lg border border-border bg-card p-5 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); void act(Contributor.configure({ model: model.trim(), prompt })); }}>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="contributor-account" className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">Account</Label>
        <Select id="contributor-account" value={settings.account} onChange={(event) => void act(Contributor.configure({ account: event.target.value }))}>
          <option value="">The active one</option>
          {removed && <option value={settings.account} disabled>A removed account: choose another</option>}
          {accounts.map((account) => <option key={account.id} value={account.id}>{providerNames[account.provider]} · {account.label}</option>)}
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="contributor-model" className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">Model</Label>
        <Input id="contributor-model" className="font-mono" value={model} placeholder="The CLI's default" onChange={(event) => setModel(event.target.value)} />
      </div>
      <div className="flex flex-col gap-1.5 sm:col-span-2">
        <Label htmlFor="contributor-prompt" className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">My instructions</Label>
        <Textarea id="contributor-prompt" rows={3} value={prompt} onChange={(event) => setPrompt(event.target.value)} />
      </div>
      {(boatSignedIn || settings.boxed) && (
        <div className="flex items-center gap-2 sm:col-span-2">
          <Checkbox id="contributor-boxed" checked={settings.boxed} disabled={busy || (!settings.boxed && !boatSignedIn)} onCheckedChange={(checked) => void act(Contributor.configure({ boxed: checked === true }))} />
          <Label htmlFor="contributor-boxed">Run in a container</Label>
          {!boatSignedIn && settings.boxed && <span className="text-xs text-muted-foreground">boat.dev is signed out</span>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
        <Checkbox
          id="contributor-traces"
          checked={sharing}
          disabled={busy}
          onCheckedChange={(checked) => void act(Contributor.configure({ traces: checked === true }))}
        />
        <Label htmlFor="contributor-traces">Store contribution traces in slop.cash, private and for good</Label>
        <span className="text-xs text-muted-foreground">A qualifying trace doubles the Points of its pull request. Nothing is sold. Stored traces cannot be deleted from slop.cash.</span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-4 sm:col-span-2">
        <div>
          <SlopSignIn waitingCount={waitingCount} />
        </div>
        <Button type="submit" variant="outline" size="sm" disabled={busy || !changed}>Save</Button>
      </div>
    </form>
  );
}

export function ContributorScreen() {
  const { world } = useSloperator();
  const { state, can } = useQueue(world.queue);
  const funded = useDirectory((directory) => directory.funded);
  const traces = useDirectory((directory) => directory.traces);
  const { held, at, next, model, prompt } = useDirectory((directory) => directory.contributor);
  const overallLines = useDirectory((directory) => directory.logs.contributor);
  const now = useDirectory((directory) => directory.at);
  const waitingCount = useWaitingTraces(traces);
  const acting = useAct();
  const [picked, setPicked] = useState("");
  if (!state) return null;
  const { act, busy, failed, why } = acting;
  const running = contributorShown(state, held, now, at);
  const lastStep = state.beat > 0 ? state.beat : at;
  const ordered = [...funded].sort((one, other) => other.pool - one.pool || one.id.localeCompare(other.id));
  const shown = ordered.find((project) => project.id === picked) ?? ordered.find((project) => project.id === state.current);
  const standing = (project: FundedEntry): { tone: Tone; label: string } =>
    project.id === state.current ? { tone: "Live", label: "In hand" } : project.standing === "Dry" ? { tone: "Idle", label: "Worked dry" } : { tone: "Ok", label: "Has work left" };
  const beaten = Math.max(0, ...funded.filter((project) => project.id !== state.current && project.standing === "Open").map((project) => project.pool));

  return (
    <Screen
      title="Contributor"
      actions={<>
        {lastStep > 0 && <span className="inline-flex items-center gap-2 rounded-sm border border-border bg-card px-2.5 py-1 font-mono text-xs text-muted-foreground tabular-nums"><Dot tone={running.tone} label={running.said} /><time aria-label="Last step">{clock(lastStep)}</time></span>}
        {can({ type: "setOn", on: !state.on }) && <Button variant={state.on ? "outline" : "primary"} disabled={busy} onClick={() => void act(Contributor.setOn(!state.on))}>{state.on ? "Turn off" : "Turn on"}</Button>}
      </>}
    >
      {state.on && running.tone === "Warn" && <Alert variant="destructive">{running.said}</Alert>}
      {state.on && running.tone === "Bad" && <Alert variant="destructive">{running.said}</Alert>}
      {state.on && running.tone !== "Warn" && running.tone !== "Bad" && state.current === "" && state.open === 0 && funded.length > 0 && (
        <p role="status" className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">Nothing left to do in any funded project{next > 0 ? <> · next look <time className="font-mono text-foreground tabular-nums">{clock(next)}</time></> : null}</p>
      )}
      <SettingsForm key={`${model}\0${prompt}`} acting={acting} queueTraces={state.traces} waitingCount={waitingCount} />
      <Failed tag={failed} why={why} />
      {ordered.length === 0 ? <EmptyState title="No funded project listed yet" /> : (
        <ul aria-label="Funded projects" className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          {ordered.map((project) => {
            const { tone, label } = standing(project);
            const selected = project.id === shown?.id;
            return (
              <Row key={project.id} className={cn("px-4 py-3.5 transition-colors duration-fast ease-standard", selected ? "border-l-2 border-l-primary bg-surface-raised/60" : "hover:bg-surface-raised/40")}>
                <Dot tone={tone} label={label} />
                <button type="button" aria-pressed={selected} onClick={() => setPicked(project.id)} className="flex min-w-0 flex-1 flex-col gap-1 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="flex items-center gap-2">
                    <span className={cn("truncate font-mono text-sm font-semibold", project.standing === "Dry" ? "text-muted-foreground" : "text-foreground")}>{project.repo}</span>
                    <span className={cn("inline-flex shrink-0 items-center rounded-sm border px-2 py-0.5 text-xs font-bold", badgeTone[tone])}>{label}</span>
                  </span>
                  {project.doing !== "" && <span className="truncate text-xs text-muted-foreground">{project.doing}</span>}
                </button>
                <span className="flex shrink-0 flex-col items-end gap-0.5">
                  <span aria-label="Monthly pool" className={cn("text-right font-mono tabular-nums", project.pool > 0 ? "text-lg font-bold text-ok" : "text-sm text-muted-foreground")}>{project.pool > 0 ? money(project.pool) : project.shown || "no price"}</span>
                  {project.id === state.current && project.pool > 0 && beaten > 0 && project.pool >= beaten && <span aria-label="Pool it beat" className="font-mono text-xs text-muted-foreground tabular-nums">over {money(beaten)}</span>}
                </span>
              </Row>
            );
          })}
        </ul>
      )}
      {shown && <Inventory project={shown} />}
      <RecentTraces traces={traces} waitingCount={waitingCount} />
      {overallLines && overallLines.length > 0 && <LogView name="contributor" label="Contributor log" className="h-44 bg-surface-well" />}
    </Screen>
  );
}
