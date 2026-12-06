// spec/app/maintainer/index.md, "Story: Follow a repository I maintain"; spec/app/maintainer/index.md, "Story: See that it is running"; spec/app/maintainer/pr.md, "Story: Review, fix, finish and merge"; spec/app/maintainer/ci.md, "Story: Keep CI green on the branches I chose"
import { Button, Checkbox, Dialog, DialogContent, DialogTitle, EmptyState, Input, Label, Spinner, Textarea, cn } from "@repo/ui";
import { useId, useState } from "react";
import { useMachine as useLink } from "../../gen/app__boat.react.ts";
import { placeFor } from "../../gen/app__boat.ts";
import { useMachine as useProject } from "../../gen/app__maintainer.react.ts";
import { type Hold, type Project, type Shown, shown } from "../../gen/app__maintainer.ts";
import { useMachine as useWatch } from "../../gen/app__maintainer__ci.react.ts";
import type { Health } from "../../gen/app__maintainer__ci.ts";
import { useMachine as usePull } from "../../gen/app__maintainer__pr.react.ts";
import { type Ci, type Pr, type Stage, type Why, maxAttempts } from "../../gen/app__maintainer__pr.ts";
import * as Accounts from "../accounts.vibe";
import { confines } from "../agent.vibe";
import * as Maintainer from "../maintainer.vibe";
import type { Repository } from "../repo.vibe";
import type { ProjectEntry, Provider, PullEntry } from "../world.ts";
import { Dot, Failed, Out, Row, Screen, type Tone } from "./bits.tsx";
import { type Acting, ago, useAct, useDirectory, useSloperator } from "./here.ts";
import { LogView } from "./LogView.tsx";

type Standing = { tone: Tone; label: string };

const shownAs: Record<Shown, Standing> = {
  ShownStopped: { tone: "Idle", label: "Stopped" },
  ShownWatching: { tone: "Ok", label: "Watching" },
  ShownWorking: { tone: "Live", label: "Working" },
  ShownHeld: { tone: "Warn", label: "Held" },
  ShownStalled: { tone: "Bad", label: "Stalled" },
};
const holds: Record<Hold, string> = { NotHeld: "", NoAccount: "no account is signed in", OutOfUsage: "every account is out of usage", NoGitHub: "no GitHub account", Offline: "no network" };
const stages: Record<Stage, Standing> = {
  Unseen: { tone: "Idle", label: "Not seen" },
  Found: { tone: "Idle", label: "Found" },
  Reviewing: { tone: "Live", label: "Reviewing" },
  Fixing: { tone: "Live", label: "Fixing" },
  Approved: { tone: "Ok", label: "Approved" },
  Merging: { tone: "Live", label: "Merging" },
  Merged: { tone: "Ok", label: "Merged" },
  NeedsPerson: { tone: "Warn", label: "Needs you" },
  Closed: { tone: "Idle", label: "Closed" },
};
const checks: Record<Ci, Standing> = {
  NoChecks: { tone: "Idle", label: "No checks" },
  Pending: { tone: "Live", label: "CI running" },
  Passing: { tone: "Ok", label: "CI passing" },
  Failing: { tone: "Bad", label: "CI failing" },
};
const whys: Record<Why, string> = { NoReason: "", OutOfAttempts: "Out of tries", Refused: "Refused", Guarded: "Changes guarded files", NeedsABox: "Outside code needs a box", MergeRefused: "GitHub refused the merge", NoVerdict: "No verdict", CannotPush: "Fix not pushed" };
const healths: Record<Health, Standing> = {
  Green: { tone: "Ok", label: "green" },
  Red: { tone: "Bad", label: "red" },
  Fixing: { tone: "Live", label: "fixing" },
  Proposed: { tone: "Warn", label: "fix proposed" },
  GaveUp: { tone: "Bad", label: "gave up" },
};
const models: Record<Provider, readonly string[]> = { Claude: ["opus", "sonnet", "haiku"], ChatGPT: ["gpt-5.5", "gpt-5.4", "gpt-5.3-codex"], Grok: ["grok-code"], Gemini: ["pro", "flash"] };
const field = "h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

function told(project: Project, at: number, doing: string): string {
  const seen = shown(project, at);
  if (seen === "ShownHeld") return `Held: ${holds[project.hold]}`;
  if (seen === "ShownStalled") return `Stalled. Last pass ${ago(at - project.beat)}`;
  if (seen === "ShownStopped") return project.model === "" ? "Stopped. Choose a model to start" : "Stopped";
  return doing !== "" ? doing : `Watching. Nothing to do. Last pass ${ago(at - project.beat)}`;
}

function handedWhy(state: Pr, project: Project, boxed: boolean): string {
  if (state.why !== "NeedsABox") return whys[state.why];
  if (state.guarded) return "";
  return boxed && !confines[project.provider] ? `${project.provider} cannot be held to a box` : whys.NeedsABox;
}

function PullDot({ id, number }: { id: string; number: number }) {
  const { world } = useSloperator();
  const { state } = usePull(world.pull(id, number));
  if (!state || state.stage === "Merged" || state.stage === "Closed" || state.stage === "Unseen") return null;
  return <Dot tone={stages[state.stage].tone} label={`#${number} ${stages[state.stage].label}`} />;
}

function ProjectRow({ entry, at, open }: { entry: ProjectEntry; at: number; open: (id: string) => void }) {
  const { world } = useSloperator();
  const { state } = useProject(world.project(entry.id));
  if (!state) return null;
  const { tone, label } = shownAs[shown(state, at)];
  return (
    <Row>
      <Dot tone={tone} label={label} />
      <button type="button" onClick={() => open(entry.id)} className="flex min-w-0 flex-1 flex-col rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="truncate text-sm font-medium">{entry.id}</span>
        <span className="truncate text-xs text-muted-foreground">{told(state, at, entry.doing)}</span>
      </button>
      <span aria-label="Open pull requests" className="flex max-w-40 shrink-0 flex-wrap justify-end gap-1">{entry.pulls.map((pull) => <PullDot key={pull.number} id={entry.id} number={pull.number} />)}</span>
    </Row>
  );
}

function PullRow({ id, pull, project, boxed, acting }: { id: string; pull: PullEntry; project: Project; boxed: boolean; acting: Acting }) {
  const { world } = useSloperator();
  const { state, can } = usePull(world.pull(id, pull.number));
  if (!state || state.stage === "Unseen") return null;
  const done = state.stage === "Merged" || state.stage === "Closed";
  const { tone, label } = stages[state.stage];
  return (
    <Row className={cn(state.stage === "NeedsPerson" && "order-first", done && "order-last opacity-60")}>
      <Dot tone={done ? "Idle" : tone} label={label} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Out href={pull.url} className="truncate text-sm font-medium no-underline hover:underline">#{pull.number} {pull.title}</Out>
        <span className="truncate text-xs text-muted-foreground">{[label, pull.author, state.outside ? "outside" : "", state.guarded ? "guarded" : "", handedWhy(state, project, boxed), state.stage === "NeedsPerson" ? pull.said : ""].filter((part) => part !== "").join(" · ")}</span>
      </div>
      {can({ type: "retry" }) && <Button variant="outline" size="sm" disabled={acting.busy} onClick={() => void acting.act(Maintainer.retry(id, pull.number))}>Send back</Button>}
      <span role="meter" aria-label="Tries" aria-valuemin={0} aria-valuemax={maxAttempts} aria-valuenow={state.attempts} title={`${state.attempts} of ${maxAttempts} tries used`} className="flex shrink-0 gap-0.5">
        {Array.from({ length: maxAttempts }, (_, index) => <span key={index} className={cn("h-3 w-1 rounded-full", index < state.attempts ? "bg-foreground" : "bg-muted")} />)}
      </span>
      {!done && state.stage !== "NeedsPerson" && <Dot tone={checks[state.ci].tone} label={checks[state.ci].label} />}
    </Row>
  );
}

function Branch({ id, branch, acting }: { id: string; branch: string; acting: Acting }) {
  const { world } = useSloperator();
  const { state } = useWatch(world.ci(id, branch));
  const { tone, label } = healths[state?.health ?? "Green"];
  return (
    <li className="flex items-center gap-2 rounded-md border border-border py-1 pr-1 pl-2 text-xs">
      <Dot tone={state?.watching ? tone : "Idle"} label={`${branch} is ${state?.watching ? label : "not watched"}`} />
      <span className="font-mono">{branch}</span>
      {state?.watching && state.health !== "Green" && <span className="text-muted-foreground">{label}</span>}
      <Button variant="ghost" size="sm" disabled={acting.busy} aria-label={`Stop watching ${branch}`} onClick={() => void acting.act(Maintainer.unwatchBranch(id, branch))}>×</Button>
    </li>
  );
}

function Toggle({ label, on, offered, busy, set }: { label: string; on: boolean; offered: boolean; busy: boolean; set: (on: boolean) => void }) {
  const fieldId = useId();
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={fieldId} checked={on} disabled={busy || !offered} onCheckedChange={(next) => set(next === true)} />
      <Label htmlFor={fieldId} className="text-sm">{label}</Label>
    </div>
  );
}

function Agent({ id, project, acting }: { id: string; project: Project; acting: Acting }) {
  const accounts = useDirectory((directory) => directory.accounts);
  const [provider, setProvider] = useState(project.provider);
  const [account, setAccount] = useState(project.account);
  const [model, setModel] = useState(project.model);
  const changed = provider !== project.provider || account !== project.account || model !== project.model;
  const fieldId = useId();
  const listed = `${fieldId}-models`;
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${fieldId}-provider`} className="text-xs text-muted-foreground">Subscription</Label>
        <select id={`${fieldId}-provider`} className={field} value={provider} onChange={(event) => { setProvider(Accounts.providers.find((each) => each === event.target.value) ?? provider); setAccount(""); setModel(""); }}>
          {Accounts.providers.map((each) => <option key={each} value={each}>{each}</option>)}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${fieldId}-account`} className="text-xs text-muted-foreground">Account</Label>
        <select id={`${fieldId}-account`} className={field} value={account} onChange={(event) => setAccount(event.target.value)}>
          <option value="">Whichever is active</option>
          {accounts.filter((entry) => entry.provider === provider).map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${fieldId}-model`} className="text-xs text-muted-foreground">Model</Label>
        <Input id={`${fieldId}-model`} list={listed} value={model} className="w-40" onChange={(event) => setModel(event.target.value.trim())} />
        <datalist id={listed}>{models[provider].map((each) => <option key={each} value={each} />)}</datalist>
      </div>
      {changed && <Button size="sm" disabled={acting.busy || model === ""} onClick={() => void acting.act(Maintainer.setAgent(id, provider, account, model))}>Save</Button>}
    </div>
  );
}

function Instructions({ id, project, acting }: { id: string; project: Project; acting: Acting }) {
  const [prompt, setPrompt] = useState(project.prompt);
  const fieldId = useId();
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={fieldId} className="text-xs text-muted-foreground">My instructions</Label>
      <Textarea id={fieldId} value={prompt} rows={3} onChange={(event) => setPrompt(event.target.value)} />
      {prompt !== project.prompt && <Button size="sm" className="self-start" disabled={acting.busy} onClick={() => void acting.act(Maintainer.setPrompt(id, prompt))}>Save</Button>}
    </div>
  );
}

function Detail({ entry, at, close }: { entry: ProjectEntry; at: number; close: () => void }) {
  const { world } = useSloperator();
  const { state, can } = useProject(world.project(entry.id));
  const boat = useLink(world.boat);
  const acting = useAct();
  const [branch, setBranch] = useState("");
  if (!state || !boat.state) return null;
  const { id } = entry;
  const { tone, label } = shownAs[shown(state, at)];
  const boxed = placeFor(boat.state, state.inBox) === "InABox";
  const watch = async (name: string) => {
    await acting.act(Maintainer.watchBranch(id, name));
    setBranch("");
  };
  const unfollow = async () => {
    await acting.act(Maintainer.unfollow(id));
    close();
  };

  return (
    <Screen
      title={id}
      actions={
        <>
          {acting.busy && <Spinner size="sm" label="Working" />}
          {state.phase === "Stopped" && <Button disabled={acting.busy || !can({ type: "start" })} title={can({ type: "start" }) ? undefined : "Choose a model first"} onClick={() => void acting.act(Maintainer.start(id))}>Start</Button>}
          {can({ type: "stop" }) && <Button variant="outline" disabled={acting.busy} onClick={() => void acting.act(Maintainer.stop(id))}>Stop</Button>}
          {can({ type: "unfollow" }) && <Button variant="ghost" disabled={acting.busy} onClick={() => void unfollow()}>Unfollow</Button>}
        </>
      }
    >
      <div className="flex items-center gap-3 text-sm">
        <Button variant="ghost" size="sm" onClick={close}>← All</Button>
        <Dot tone={tone} label={label} />
        <span className="min-w-0 flex-1 truncate">{told(state, at, entry.doing)}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{[`as ${entry.handle}`, boxed ? "in a boat.dev box" : state.inBox ? "on this Mac: boat.dev is signed out" : "on this Mac"].join(" · ")}</span>
      </div>
      <Failed tag={acting.failed} why={acting.why} />
      <section aria-label="Settings" className="flex flex-col gap-4 rounded-md border border-border p-4">
        <Agent key={`${state.provider}/${state.account}/${state.model}`} id={id} project={state} acting={acting} />
        <Instructions key={state.prompt} id={id} project={state} acting={acting} />
        <div className="grid grid-cols-2 gap-x-6 gap-y-2">
          <Toggle label="Wait for CI before merging" on={state.waitForCi} offered={can({ type: "setWaitForCi", on: !state.waitForCi })} busy={acting.busy} set={(on) => void acting.act(Maintainer.setWaitForCi(id, on))} />
          <Toggle label="Run in a container" on={state.inBox} offered={can({ type: "setInBox", on: !state.inBox }) && (boat.state.offered || state.inBox)} busy={acting.busy} set={(on) => void acting.act(Maintainer.setInBox(id, on))} />
          <Toggle label="Watch CI and fix" on={state.fixCi} offered={can({ type: "setFixCi", on: !state.fixCi })} busy={acting.busy} set={(on) => void acting.act(Maintainer.setFixCi(id, on))} />
          <Toggle label="Allow outside code on this Mac" on={state.runsOutsideCode} offered={can({ type: "setRunsOutsideCode", on: !state.runsOutsideCode })} busy={acting.busy} set={(on) => void acting.act(Maintainer.setRunsOutsideCode(id, on))} />
          <Toggle label="Offer traces to slop.cash (this project's runs stay on this Mac, cleaned)" on={state.traces} offered={can({ type: "setTraces", on: !state.traces })} busy={acting.busy} set={(on) => void acting.act(Maintainer.setTraces(id, on))} />
        </div>
        {state.fixCi && (
          <ul aria-label="Watched branches" className="flex flex-wrap items-center gap-2">
            {state.branches.map((name) => <Branch key={name} id={id} branch={name} acting={acting} />)}
            <li className="flex items-center gap-2">
              <Input aria-label="Branch to watch" placeholder={entry.base} value={branch} className="h-8 w-36" onChange={(event) => setBranch(event.target.value.trim())} />
              <Button variant="outline" size="sm" disabled={acting.busy || !can({ type: "watchBranch", branch: branch || entry.base })} onClick={() => void watch(branch || entry.base)}>Watch</Button>
            </li>
          </ul>
        )}
      </section>
      {entry.pulls.length === 0 ? <EmptyState title="No pull requests yet" /> : <ul aria-label="Pull requests" className="flex flex-col">{entry.pulls.map((pull) => <PullRow key={pull.number} id={id} pull={pull} project={state} boxed={boxed} acting={acting} />)}</ul>}
      <LogView name={id} />
    </Screen>
  );
}

export function MaintainerScreen() {
  const projects = useDirectory((directory) => directory.projects);
  const at = useDirectory((directory) => directory.at);
  const { act, busy, failed, why } = useAct();
  const [picked, setPicked] = useState("");
  const [offered, setOffered] = useState<readonly Repository[] | undefined>(undefined);
  const entry = projects.find((each) => each.id === picked);
  if (entry) return <Detail key={entry.id} entry={entry} at={at} close={() => setPicked("")} />;

  const open = async (next: boolean) => {
    setOffered(next ? [] : undefined);
    if (next) setOffered((await act(Maintainer.candidates())) ?? []);
  };
  const follow = async (repo: Repository) => {
    const followed = await act(Maintainer.follow(repo));
    if (followed === undefined) return;
    setOffered(undefined);
    setPicked(followed);
  };

  return (
    <Screen title="Maintainer" actions={<Button onClick={() => void open(true)}>Follow a repository</Button>}>
      {projects.length === 0 ? <EmptyState title="Follow a repository you maintain" /> : <ul>{projects.map((each) => <ProjectRow key={each.id} entry={each} at={at} open={setPicked} />)}</ul>}
      <Dialog open={offered !== undefined} onOpenChange={(next) => void open(next)}>
        <DialogContent>
          <DialogTitle>Follow a repository</DialogTitle>
          <Failed tag={failed} why={why} />
          {busy ? <Spinner size="sm" label="Reading your repositories" /> : offered?.length === 0 ? (failed === "" && <EmptyState title="Sign in to a GitHub account that maintains a repository" />) : (
            <div className="flex max-h-80 flex-col gap-2 overflow-y-auto py-2">
              {offered?.map((repo) => <Button key={repo.id} variant="outline" className="justify-start" onClick={() => void follow(repo)}>{repo.id}</Button>)}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Screen>
  );
}
