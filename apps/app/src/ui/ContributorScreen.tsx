// spec/app/contributor/index.md, "Story: Contribute where it pays most"; spec/app/contributor/item.md, "Story: Do everything there is to do"
import { Alert, Button, Checkbox, EmptyState, Input, Label, Textarea, cn } from "@repo/ui";
import { useState } from "react";
import { useMachine as useBoat } from "../../gen/app__boat.react.ts";
import { useMachine as useQueue } from "../../gen/app__contributor.react.ts";
import { useMachine as useItem } from "../../gen/app__contributor__item.react.ts";
import { type Item, type Stage, droppedAsRefused, maxAttempts } from "../../gen/app__contributor__item.ts";
import * as Contributor from "../contributor.vibe";
import type { FundedEntry, ItemEntry, LogLine } from "../world.ts";
import { Dot, Failed, Out, Row, Screen, type Tone } from "./bits.tsx";
import { SlopSignIn } from "./SlopSignIn.tsx";
import { type Acting, clock, contributorShown, useAct, useDirectory, useSloperator } from "./here.ts";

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

const shownOf = (item: Item): { tone: Tone; label: string } => (droppedAsRefused(item) ? { tone: "Bad", label: "Dropped: GitHub refused it" } : item.stage === "Working" && item.refusals > 0 ? { tone: "Warn", label: "Submission refused: trying again" } : staged[item.stage]);
const money = (cents: number): string => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const pullOf = (entry: ItemEntry): number => (entry.kind === "Proof" ? entry.number : Number(/\/pull\/(\d+)$/.exec(entry.result)?.[1] ?? 0));
const field = "h-9 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

function keyed(lines: readonly LogLine[]): { key: string; line: LogLine }[] {
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const stem = `${line.at} ${line.text}`;
    const nth = (seen.get(stem) ?? 0) + 1;
    seen.set(stem, nth);
    return { key: `${stem} ${nth}`, line };
  });
}

function ItemRow({ entry, fees }: { entry: ItemEntry; fees: readonly string[] }) {
  const { world } = useSloperator();
  const { state } = useItem(world.item(entry.id));
  if (!state) return null;
  const { tone, label } = shownOf(state);
  const out = state.stage === "Skipped" || state.stage === "Dropped";
  const fee = pullOf(entry) > 0 && fees.includes(String(pullOf(entry)));
  return (
    <li className="flex items-center gap-3 py-1.5 text-sm">
      <Dot tone={tone} label={label} />
      <Out className={cn("min-w-0 flex-1 truncate no-underline hover:underline", out && "text-muted-foreground line-through")} href={entry.result || entry.url}>
        {entry.number > 0 ? `#${entry.number} ` : ""}{entry.title}
      </Out>
      {state.attempts > 0 && state.stage !== "Done" && <span aria-label="Attempts used" className="text-xs text-muted-foreground tabular-nums">{state.attempts}/{maxAttempts}</span>}
      {fee && <span title="Pay it on slop.cash yourself if you want this pull request counted. Sloperator never pays." className="text-xs text-warn">fee asked</span>}
      {entry.result !== "" && <Out className="text-xs text-primary" href={entry.result}>{entry.kind === "Review" ? "review" : "pull request"}</Out>}
    </li>
  );
}

function Inventory({ project }: { project: FundedEntry }) {
  const log = useDirectory((directory) => directory.logs[`contributor/${project.id}`]);
  const fees = useDirectory((directory) => directory.kept[`contributor/${project.id}/fees`] ?? "").split(",");
  return (
    <section aria-label={`Work in ${project.repo}`} className="flex flex-col gap-4">
      {project.items.length === 0 ? <EmptyState title={project.inventoried ? "Nothing to do here" : "No inventory yet"} /> : kinds.map(({ kind, label }) => {
        const items = project.items.filter((entry) => entry.kind === kind);
        return items.length === 0 ? null : (
          <div key={kind}>
            <h2 className="text-xs font-medium text-muted-foreground">{label}</h2>
            <ul>{items.map((entry) => <ItemRow key={entry.id} entry={entry} fees={fees} />)}</ul>
          </div>
        );
      })}
      {log && log.length > 0 && (
        <ol aria-label={`Log of ${project.repo}`} className="max-h-64 overflow-y-auto rounded-md bg-muted p-3 font-mono text-xs">
          {keyed(log).map(({ key, line }) => (
            <li key={key} className={cn("flex gap-3", line.tone === "Bad" && "text-destructive", line.tone === "Good" && "text-ok")}>
              <time className="shrink-0 text-muted-foreground tabular-nums">{clock(line.at)}</time>
              <span className="min-w-0 whitespace-pre-wrap">{line.text}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Settings({ acting }: { acting: Acting }) {
  const { world } = useSloperator();
  const settings = useDirectory((directory) => directory.contributor);
  const accounts = useDirectory((directory) => directory.accounts);
  const boat = useBoat(world.boat).state;
  const [model, setModel] = useState(settings.model);
  const [prompt, setPrompt] = useState(settings.prompt);
  const { act, busy } = acting;
  const removed = settings.account !== "" && !accounts.some((account) => account.id === settings.account);
  const changed = model.trim() !== settings.model || prompt !== settings.prompt;
  return (
    <form aria-label="Contributor settings" className="grid max-w-2xl grid-cols-2 gap-x-4 gap-y-3" onSubmit={(event) => { event.preventDefault(); void act(Contributor.configure({ model: model.trim(), prompt })); }}>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="contributor-account">Account</Label>
        <select id="contributor-account" className={field} value={settings.account} onChange={(event) => void act(Contributor.configure({ account: event.target.value }))}>
          <option value="">The active one</option>
          {removed && <option value={settings.account} disabled>A removed account: choose another</option>}
          {accounts.map((account) => <option key={account.id} value={account.id}>{account.provider} · {account.label}</option>)}
        </select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="contributor-model">Model</Label>
        <Input id="contributor-model" value={model} placeholder="The CLI's default" onChange={(event) => setModel(event.target.value)} />
      </div>
      <div className="col-span-2 flex flex-col gap-1.5">
        <Label htmlFor="contributor-prompt">Your instructions</Label>
        <Textarea id="contributor-prompt" rows={3} value={prompt} onChange={(event) => setPrompt(event.target.value)} />
      </div>
      {boat?.link === "SignedIn" && (
        <div className="col-span-2 flex items-center gap-2">
          <Checkbox id="contributor-boxed" checked={settings.boxed} onCheckedChange={(checked) => void act(Contributor.configure({ boxed: checked === true }))} />
          <Label htmlFor="contributor-boxed">Run in a container</Label>
        </div>
      )}
      <div className="col-span-2 flex items-center gap-2">
        <Checkbox id="contributor-traces" checked={settings.traces} onCheckedChange={(checked) => void act(Contributor.configure({ traces: checked === true }))} />
        <Label htmlFor="contributor-traces">Store traces in slop.cash, private and for good</Label>
        <span className="text-xs text-muted-foreground">A qualifying trace doubles the Points of its pull request. Nothing is sold.</span>
      </div>
      <div className="col-span-2 flex items-center justify-between gap-4">
        <SlopSignIn />
        <Button type="submit" variant="outline" size="sm" disabled={busy || !changed}>Save</Button>
      </div>
    </form>
  );
}

export function ContributorScreen() {
  const { world } = useSloperator();
  const { state, can } = useQueue(world.queue);
  const funded = useDirectory((directory) => directory.funded);
  const { held, at, next } = useDirectory((directory) => directory.contributor);
  const now = useDirectory((directory) => directory.at);
  const acting = useAct();
  const [picked, setPicked] = useState("");
  if (!state) return null;
  const { act, busy, failed, why } = acting;
  const running = contributorShown({ on: state.on, held, at, now, current: state.current });
  const ordered = [...funded].sort((one, other) => other.pool - one.pool || one.id.localeCompare(other.id));
  const shown = ordered.find((project) => project.id === picked) ?? ordered.find((project) => project.id === state.current);
  const standing = (project: FundedEntry): { tone: Tone; label: string } =>
    project.id === state.current ? { tone: "Live", label: "In hand" } : project.standing === "Dry" ? { tone: "Idle", label: "Worked dry" } : { tone: "Ok", label: "Has work left" };
  const beaten = Math.max(0, ...funded.filter((project) => project.id !== state.current && project.standing === "Open").map((project) => project.pool));

  return (
    <Screen
      title="Contributor"
      actions={<>
        {at > 0 && <span className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums"><Dot tone={running.tone} label={running.said} /><time aria-label="Last step">{clock(at)}</time></span>}
        {can({ type: "setOn", on: !state.on }) && <Button variant={state.on ? "outline" : "primary"} disabled={busy} onClick={() => void act(Contributor.setOn(!state.on))}>{state.on ? "Turn off" : "Turn on"}</Button>}
      </>}
    >
      {state.on && held !== "" && <Alert variant="destructive">Held: {held}</Alert>}
      {state.on && held === "" && running.tone === "Bad" && <Alert variant="destructive">{running.said}</Alert>}
      {state.on && held === "" && state.current === "" && state.open === 0 && funded.length > 0 && (
        <p role="status" className="text-sm text-muted-foreground">Nothing left to do in any funded project{next > 0 ? <> · next look <time>{clock(next)}</time></> : null}</p>
      )}
      {ordered.length === 0 ? <EmptyState title="No funded project listed yet" /> : (
        <ul aria-label="Funded projects">
          {ordered.map((project) => {
            const { tone, label } = standing(project);
            return (
              <Row key={project.id} className={cn(project.id === shown?.id && "bg-accent/40")}>
                <Dot tone={tone} label={label} />
                <button type="button" aria-pressed={project.id === shown?.id} onClick={() => setPicked(project.id)} className="flex min-w-0 flex-1 flex-col rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className={cn("truncate text-sm font-medium", project.standing === "Dry" && "text-muted-foreground")}>{project.repo}</span>
                  <span className="truncate text-xs text-muted-foreground">{project.doing}</span>
                </button>
                <span className="flex shrink-0 flex-col items-end">
                  <span aria-label="Monthly pool" className={cn("text-right tabular-nums", project.pool > 0 ? "text-lg font-semibold" : "text-sm text-muted-foreground")}>{project.pool > 0 ? money(project.pool) : project.shown || "no price"}</span>
                  {project.id === state.current && beaten > 0 && <span aria-label="Pool it beat" className="text-xs text-muted-foreground tabular-nums">over {money(beaten)}</span>}
                </span>
              </Row>
            );
          })}
        </ul>
      )}
      {shown && <Inventory project={shown} />}
      <Settings acting={acting} />
      <Failed tag={failed} why={why} />
    </Screen>
  );
}
