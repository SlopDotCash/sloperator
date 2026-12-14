// spec/app/contributor/index.md, "Story: Contribute where it pays most"; spec/app/contributor/item.md, "Story: Do everything there is to do"; spec/app/traces/index.md, "Story: Store my traces in slop.cash"
import { Alert, Button, Checkbox, Dialog, DialogContent, DialogTitle, EmptyState, Input, Label, Select, Textarea, cn } from "@repo/ui";
import { ChevronDown, ChevronRight, CircleDollarSign, X } from "lucide-react";
import { useState } from "react";
import { useMachine as useBoat } from "../../gen/app__boat.react.ts";
import { useMachine as useQueue } from "../../gen/app__contributor.react.ts";
import type { Queue } from "../../gen/app__contributor.ts";
import { useMachine as useItem } from "../../gen/app__contributor__item.react.ts";
import { maxAttempts } from "../../gen/app__contributor__item.ts";
import { defaultModel } from "../../gen/app__maintainer.ts";
import { useMachine as useTrace } from "../../gen/app__traces.react.ts";
import * as Accounts from "../accounts.vibe";
import * as Contributor from "../contributor.vibe";
import * as Traces from "../traces.vibe";
import type { FundedEntry, ItemEntry, TraceEntry } from "../world.ts";
import { Dot, Failed, Out, Row, Screen, Tip, type Tone } from "./bits.tsx";
import { type Acting, clock, contributorShown, money, providerNames, useAct, useDirectory, useSloperator } from "./here.ts";
import { LogView } from "./LogView.tsx";
import { SlopSignIn } from "./SlopSignIn.tsx";
import { cycleOptions, kinds, pullOf, shownOf, traceAge, traceRef, traceShown, traceSize, traceStorageTip, useTraceConsent, useWaitingTraces, poolShown, feeAsked, traceChoices } from "./words.ts";

function ItemRow({ entry, fees }: { entry: ItemEntry; fees: readonly string[] }) {
  const { world } = useSloperator();
  const { state } = useItem(world.item(entry.id));
  if (!state) return null;
  const { tone, label } = shownOf(state);
  const out = state.stage === "Skipped" || state.stage === "Dropped";
  const fee = pullOf(entry) > 0 && fees.includes(String(pullOf(entry)));
  const href = entry.result || entry.url;
  const itemContent = (
    <>
      {entry.number > 0 ? <span className="mr-1.5 font-mono text-xs text-muted-foreground tabular-nums">#{entry.number}</span> : null}
      {entry.title}
    </>
  );
  return (
    <li className="flex items-center gap-3 px-4 py-2.5 text-sm transition-colors duration-fast ease-standard first:rounded-t-lg last:rounded-b-lg hover:bg-surface-raised/40">
      <Dot tone={tone} label={label} />
      {href !== "" ? (
        <Out className={cn("min-w-0 flex-1 truncate no-underline hover:underline", out && "text-muted-foreground line-through")} href={href}>
          {itemContent}
        </Out>
      ) : (
        <span className={cn("min-w-0 flex-1 truncate font-medium", out ? "text-muted-foreground line-through" : "text-foreground")}>
          {itemContent}
        </span>
      )}
      {state.attempts > 0 && state.stage !== "Done" && <span aria-label="Attempts used" className="font-mono text-xs text-muted-foreground tabular-nums">{state.attempts}/{maxAttempts}</span>}
      {fee && (
        <Tip text={feeAsked} align="end">
          <span role="img" aria-label="Fee asked" className="inline-flex shrink-0 items-center text-warn">
            <CircleDollarSign size={14} aria-hidden="true" />
          </span>
        </Tip>
      )}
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
            <ul className="divide-y divide-border rounded-lg border border-border bg-card">{items.map((entry) => <ItemRow key={entry.id} entry={entry} fees={fees} />)}</ul>
          </div>
        );
      })}
      <LogView name={`contributor/${project.id}`} label={`Log of ${project.repo}`} className="h-56" />
    </section>
  );
}

function TraceAge({ recordedAt }: { recordedAt: number }) {
  const at = useDirectory((directory) => directory.at);
  return (
    <time className="w-14 shrink-0 text-right font-mono text-xs text-muted-foreground tabular-nums" dateTime={new Date(recordedAt * 1000).toISOString()}>
      {traceAge(at - recordedAt)}
    </time>
  );
}

interface TraceRowProps {
  consent: ReturnType<typeof useTraceConsent>;
  entry: TraceEntry;
  opening: boolean;
  onOpen: (entry: TraceEntry) => void;
  onAskRemove: (entry: TraceEntry, stored: boolean) => void;
}

function TraceRow({ entry, consent, opening, onOpen, onAskRemove }: TraceRowProps) {
  const { world } = useSloperator();
  const { state } = useTrace(world.trace(entry.id));
  const { act, busy, failed, why } = useAct();
  const [expanded, setExpanded] = useState(false);
  if (!state) return null;
  const choices = traceChoices(state, entry, consent);
  const now = choices.standing;
  const ref = traceRef(entry);
  const disabled = busy || opening;
  const hasReason = choices.why !== "";
  const subtitle = choices.subtitle;
  return (
    <li className="flex flex-col gap-2 px-4 py-3 transition-colors duration-fast ease-standard first:rounded-t-lg last:rounded-b-lg hover:bg-surface-raised/40">
      <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-44 basis-44 flex-1 items-center gap-3">
          {hasReason ? (
            <button
              type="button"
              aria-expanded={expanded}
              aria-label={expanded ? `Collapse reason for ${ref}` : `Expand reason for ${ref}`}
              onClick={() => setExpanded((openNow) => !openNow)}
              className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors duration-fast ease-standard outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {expanded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
            </button>
          ) : null}
          <Dot tone={traceShown[now].tone} label={traceShown[now].label} />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate font-mono text-sm font-semibold text-foreground">
              {entry.project}{" "}
              {entry.url !== "" ? <Out className="font-mono text-primary tabular-nums" href={entry.url}>#{entry.pull}</Out> : entry.pull > 0 ? <span className="font-mono text-muted-foreground tabular-nums">#{entry.pull}</span> : null}
            </span>
            <span title={subtitle} className={now === "Refused" ? "truncate text-xs font-medium text-destructive" : "truncate text-xs text-muted-foreground"}>{subtitle}</span>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span className="w-16 shrink-0 text-right font-mono text-xs text-muted-foreground tabular-nums">{now === "StoredOnly" ? "–" : traceSize(entry.bytes)}</span>
          <TraceAge recordedAt={entry.at} />
          <div className="flex shrink-0 items-center gap-1.5">
            {choices.open && <Button variant="ghost" size="sm" disabled={disabled} aria-label={`Open the trace of ${ref}`} onClick={() => onOpen(entry)}>Open</Button>}
            {choices.withhold && <Button variant="outline" size="sm" disabled={disabled} aria-label={`Withhold the trace of ${ref}`} onClick={() => void act(Traces.withhold(entry.id))}>Withhold</Button>}
            {choices.share && <Button variant="outline" size="sm" disabled={disabled} aria-label={`Share the trace of ${ref} with slop.cash`} onClick={() => void act(Traces.share(entry.id))}>Share</Button>}
            {choices.remove && (
              <Tip text="Remove cleaned trace from this computer" align="end">
                <Button variant="ghost" size="sm" className="w-8 px-0" disabled={disabled} aria-label={`Remove the trace of ${ref} from this computer`} onClick={() => onAskRemove(entry, state.stage === "Stored")}><X size={16} aria-hidden="true" /></Button>
              </Tip>
            )}
          </div>
        </div>
      </div>
      {expanded && hasReason && (
        <p className={cn("ml-8 rounded-md border border-border bg-surface-well px-3 py-2 font-mono text-xs wrap-break-word whitespace-pre-wrap", now === "Refused" ? "text-destructive" : "text-muted-foreground")}>
          {entry.why}
        </p>
      )}
      <Failed tag={failed} why={why} />
    </li>
  );
}

const traceBatch = 25;

function RecentTraces({ traces, waitingCount }: { traces: readonly TraceEntry[]; waitingCount: number }) {
  const { act, busy, failed, why } = useAct();
  const consent = useTraceConsent();
  const [toggled, setToggled] = useState<boolean>();
  const [opened, setOpened] = useState<{ title: string; about: string; text: string }>();
  const [removing, setRemoving] = useState<{ entry: TraceEntry; stored: boolean }>();
  const [visible, setVisible] = useState(traceBatch);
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
          {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
          <span>Recent traces</span>
          <span className="font-mono tabular-nums">{traces.length}</span>
          {waitingCount > 0 && (
            <Tip text={`${waitingCount} ${waitingCount === 1 ? "trace waits" : "traces wait"} for your approval on slop.cash`} align="start">
              <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold tracking-normal text-warn normal-case tabular-nums">
                <span aria-hidden="true" className="inline-block size-2 rounded-full bg-warn" />
                <span>{waitingCount}</span>
              </span>
            </Tip>
          )}
        </button>
      </div>
      {open && (
        traces.length === 0 ? <EmptyState title="No runs yet" /> : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {traces.slice(0, visible).map((entry) => (
              <TraceRow
                key={entry.id}
                entry={entry}
                consent={consent}
                opening={busy}
                onOpen={(found) => void inspect(found)}
                onAskRemove={(target, stored) => setRemoving({ entry: target, stored })}
              />
            ))}
            {traces.length > visible && (
              <li className="flex justify-center p-2">
                <Button size="sm" variant="ghost" onClick={() => setVisible((count) => count + traceBatch)}>Show older traces ({traces.length - visible} more)</Button>
              </li>
            )}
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
          <DialogTitle>Remove {removing ? traceRef(removing.entry) : ""} from this computer?</DialogTitle>
          <p className="text-sm text-muted-foreground">
            {removing?.stored
              ? "Deletes the cleaned trace copy on this computer. What slop.cash already holds is permanent and stays there."
              : "Deletes the cleaned trace file from this computer."}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRemoving(undefined)}>Cancel</Button>
            <Button variant="destructive" onClick={() => void confirmRemove()}>Confirm</Button>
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
  const starter = Accounts.contributorProvider(accounts, settings.account) ?? "Claude";
  const sharing = settings.traces && queueTraces;
  return (
    <form aria-label="Contributor settings" className="grid grid-cols-1 gap-x-4 gap-y-4 rounded-lg border border-border bg-card p-5 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); void act(Contributor.configure({ model: model.trim(), prompt })); }}>
      <div className="flex flex-wrap items-end gap-3 sm:col-span-2">
        <div className="flex min-w-48 flex-1 flex-col gap-1.5">
          <Label htmlFor="contributor-account" className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">Start</Label>
          <Select id="contributor-account" value={settings.account} onChange={(event) => void act(Contributor.configure({ account: event.target.value }))}>
            <option value="">Active account</option>
            {removed && <option value={settings.account} disabled>A removed account: choose another</option>}
            {accounts.map((account) => <option key={account.id} value={account.id}>{providerNames[account.provider]} · {account.label}</option>)}
          </Select>
        </div>
        <div className="flex shrink-0 flex-col gap-1.5">
          <span className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">Cycle</span>
          <div role="radiogroup" aria-label="Cycle on limit" className="inline-flex h-9 items-center rounded-md border border-border bg-surface-well p-0.5">
            {cycleOptions.map((option) => {
              const selected = settings.cycleScope === option.value;
              return (
                <Tip key={option.value} text={option.tip}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={busy}
                    onClick={() => { if (!selected) void act(Contributor.configure({ cycleScope: option.value })); }}
                    className={cn(
                      "rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors duration-fast ease-standard outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                      selected ? "border-border-strong bg-surface-raised text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {option.label}
                  </button>
                </Tip>
              );
            })}
          </div>
        </div>
        <div className="flex min-w-40 flex-1 flex-col gap-1.5">
          <Label htmlFor="contributor-model" className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">Model</Label>
          <Input id="contributor-model" className="font-mono" value={model} placeholder={`${defaultModel(starter)} (default)`} onChange={(event) => setModel(event.target.value)} />
        </div>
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
          aria-describedby="contributor-traces-help"
          checked={sharing}
          disabled={busy}
          onCheckedChange={(checked) => void act(Contributor.configure({ traces: checked === true }))}
        />
        <Label htmlFor="contributor-traces">Store contribution traces</Label>
        <p id="contributor-traces-help" className="w-full text-xs text-muted-foreground">{traceStorageTip}</p>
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

function ContributorHeaderBeat({ state, held, fallbackAt }: { state: Queue; held: string; fallbackAt: number }) {
  const now = useDirectory((directory) => directory.at);
  const lastStep = state.beat > 0 ? state.beat : fallbackAt;
  if (lastStep <= 0) return null;
  const running = contributorShown(state, held, now, fallbackAt);
  return <Dot tone={running.tone} label={running.said} align="end" />;
}

function ContributorStatusBanner({ state, held, fallbackAt, next, hasFunded }: { state: Queue; held: string; fallbackAt: number; next: number; hasFunded: boolean }) {
  const now = useDirectory((directory) => directory.at);
  if (!state.on) return null;
  const running = contributorShown(state, held, now, fallbackAt);
  if (running.tone === "Warn") return <Alert variant="warn">{running.said}</Alert>;
  if (running.tone === "Bad") return <Alert variant="destructive">{running.said}</Alert>;
  if (state.current === "" && state.open === 0 && hasFunded) {
    return (
      <p role="status" className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
        Nothing left to do in any funded project{next > 0 ? <> · next look <time className="font-mono text-foreground tabular-nums">{clock(next)}</time></> : null}
      </p>
    );
  }
  return null;
}

export function ContributorScreen() {
  const { world } = useSloperator();
  const { state, can } = useQueue(world.queue);
  const funded = useDirectory((directory) => directory.funded);
  const traces = useDirectory((directory) => directory.traces);
  const { held, at, next, model, prompt } = useDirectory((directory) => directory.contributor);
  const provider = useDirectory((directory) => Accounts.contributorProvider(directory.accounts, directory.contributor.account));
  const overallLines = useDirectory((directory) => directory.logs.contributor);
  const waitingCount = useWaitingTraces(traces);
  const acting = useAct();
  const [picked, setPicked] = useState("");
  if (!state) return null;
  const { act, busy, failed, why } = acting;
  const ordered = [...funded].sort((one, other) => other.pool - one.pool || one.id.localeCompare(other.id));
  const shown = ordered.find((project) => project.id === picked) ?? ordered.find((project) => project.id === state.current);
  const standing = (project: FundedEntry): { tone: Tone; label: string } =>
    project.id === state.current ? { tone: "Live", label: "In hand" } : project.standing === "Dry" ? { tone: "Idle", label: "Worked dry" } : { tone: "Ok", label: "Has work left" };
  const beaten = Math.max(0, ...funded.filter((project) => project.id !== state.current && project.standing === "Open").map((project) => project.pool));

  return (
    <Screen
      title="Contributor"
      data-story='spec/app/contributor/index.md, "Story: Contribute where it pays most"'
      actions={<>
        <ContributorHeaderBeat state={state} held={held} fallbackAt={at} />
        {can({ type: "setOn", on: !state.on }) && <Button variant={state.on ? "outline" : "primary"} disabled={busy} onClick={() => void act(Contributor.setOn(!state.on))}>{state.on ? "Turn off" : "Turn on"}</Button>}
      </>}
    >
      <ContributorStatusBanner state={state} held={held} fallbackAt={at} next={next} hasFunded={funded.length > 0} />
      <SettingsForm key={`${provider ?? ""}\0${model}\0${prompt}`} acting={acting} queueTraces={state.traces} waitingCount={waitingCount} />
      <Failed tag={failed} why={why} />
      {ordered.length === 0 ? <EmptyState title="No funded project listed yet" /> : (
        <ul aria-label="Funded projects" className="divide-y divide-border rounded-lg border border-border bg-card">
          {ordered.map((project) => {
            const { tone, label } = standing(project);
            const selected = project.id === shown?.id;
            return (
              <Row key={project.id} className={cn("px-4 py-3.5 transition-colors duration-fast ease-standard first:rounded-t-lg last:rounded-b-lg", selected ? "border-l-2 border-l-primary bg-surface-raised/60" : "hover:bg-surface-raised/40")}>
                <Dot tone={tone} label={label} />
                <button type="button" aria-pressed={selected} onClick={() => setPicked(project.id)} className="flex min-w-0 flex-1 flex-col gap-1 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className={cn("truncate font-mono text-sm font-semibold", project.standing === "Dry" ? "text-muted-foreground" : "text-foreground")}>{project.repo}</span>
                  {project.doing !== "" && <span className="truncate text-xs text-muted-foreground">{project.doing}</span>}
                </button>
                <span className="flex shrink-0 flex-col items-end gap-0.5">
                  <span aria-label="Monthly pool" className={cn("text-right font-mono tabular-nums", project.pool > 0 ? "text-lg font-bold text-ok" : "text-sm text-muted-foreground")}>{poolShown(project)}</span>
                  {project.id === state.current && project.pool > 0 && beaten > 0 && project.pool >= beaten && <span aria-label="Pool it beat" className="font-mono text-xs text-muted-foreground tabular-nums">over {money(beaten)}</span>}
                </span>
              </Row>
            );
          })}
        </ul>
      )}
      {shown && <Inventory project={shown} />}
      <RecentTraces traces={traces} waitingCount={waitingCount} />
      {overallLines && overallLines.length > 0 && <LogView name="contributor" label="Contributor log" className="h-44" />}
    </Screen>
  );
}
