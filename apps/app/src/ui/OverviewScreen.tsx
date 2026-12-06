// spec/app/maintainer/index.md, "Story: See that it is running"
import { Button } from "@repo/ui";
import type { ReactNode } from "react";
import { useMachine as useAccount } from "../../gen/app__accounts.react.ts";
import { useMachine as useRoster } from "../../gen/app__accounts__roster.react.ts";
import { useMachine as useBoat } from "../../gen/app__boat.react.ts";
import { costCents } from "../../gen/app__boat__box.ts";
import { useMachine as useBox } from "../../gen/app__boat__box.react.ts";
import { useMachine as useQueue } from "../../gen/app__contributor.react.ts";
import { useMachine as useGitHub } from "../../gen/app__github.react.ts";
import { type Hold, type Project, shown } from "../../gen/app__maintainer.ts";
import { useMachine as useProject } from "../../gen/app__maintainer.react.ts";
import { useMachine as useSlop } from "../../gen/app__slop.react.ts";
import type { BoxEntry, Provider } from "../world.ts";
import { Dot, Meter, Row, Screen, type Tone } from "./bits.tsx";
import { ago, clock, contributorShown, useDirectory, useSloperator } from "./here.ts";

export type Area = "Accounts" | "GitHub" | "Containers" | "Maintainer" | "Contributor" | "Traces";

const providers: readonly Provider[] = ["Claude", "ChatGPT", "Grok", "Gemini"];

function Line({ area, go, children }: { area: Area; go: (area: Area) => void; children: ReactNode }) {
  return (
    <Row>
      <Button variant="ghost" size="sm" className="w-28 shrink-0 justify-start" onClick={() => go(area)}>{area}</Button>
      <div className="flex min-w-0 flex-1 flex-col gap-2">{children}</div>
    </Row>
  );
}

function Said({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={tone === "Bad" ? "truncate text-xs text-destructive" : "truncate text-xs text-muted-foreground"}>{children}</span>;
}

function ActiveAccount({ provider }: { provider: Provider }) {
  const { world } = useSloperator();
  const roster = useRoster(world.roster(provider)).state;
  const label = useDirectory((directory) => directory.accounts.find((entry) => entry.id === roster?.active)?.label);
  const account = useAccount(world.account(roster?.active || `none-${provider}`)).state;
  if (!roster || roster.held === 0 || !account) return null;
  const lapsed = account.login === "Lapsed";
  const tone: Tone = lapsed ? "Bad" : roster.asking ? "Warn" : roster.activeSpent ? "Bad" : "Ok";
  const said = lapsed ? "Sign-in lapsed" : roster.asking ? "Waiting for you to choose an account" : roster.activeSpent ? "Out of usage" : "";
  return (
    <div className="flex items-center gap-3">
      <Dot tone={tone} label={said === "" ? "Ready" : said} />
      <span className="w-40 shrink-0 truncate text-sm">{label ?? provider}</span>
      {said === "" ? <div className="min-w-0 flex-1"><Meter label={provider} used={Math.max(account.session, account.long)} /></div> : <Said tone={tone}>{said}</Said>}
    </div>
  );
}

const projectTone: Record<ReturnType<typeof shown>, Tone> = { ShownStopped: "Idle", ShownWatching: "Ok", ShownWorking: "Live", ShownHeld: "Warn", ShownStalled: "Bad" };
const holds: Record<Hold, string> = { NotHeld: "", NoAccount: "no account is signed in", OutOfUsage: "every account is out of usage", NoGitHub: "no GitHub account", Offline: "no network" };

function told(project: Project, at: number, doing: string): string {
  const seen = shown(project, at);
  const last = project.beat > 0 ? `Last pass ${ago(at - project.beat)}` : "No pass yet";
  switch (seen) {
    case "ShownStopped": return "Stopped";
    case "ShownStalled": return `Stalled since ${clock(project.beat)}`;
    case "ShownHeld": return `Held: ${holds[project.hold]}`;
    case "ShownWorking": return `${doing === "" ? "Working" : doing}. ${last}`;
    case "ShownWatching": return `Watching. ${last}`;
    default: {
      const _exhaustive: never = seen;
      return _exhaustive;
    }
  }
}

function ProjectLine({ id, doing }: { id: string; doing: string }) {
  const { world } = useSloperator();
  const project = useProject(world.project(id)).state;
  const at = useDirectory((directory) => directory.at);
  if (!project) return null;
  const seen = shown(project, at);
  const said = told(project, at, doing);
  return (
    <div className="flex items-center gap-3 text-sm">
      <Dot tone={projectTone[seen]} label={said} />
      <span className="shrink-0">{id}</span>
      <Said tone={projectTone[seen]}>{said}</Said>
    </div>
  );
}

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

function BoxLine({ id, name }: { id: string; name: string }) {
  const { world } = useSloperator();
  const box = useBox(world.box(id)).state;
  if (!box || box.phase === "NoBox") return null;
  return (
    <div className="flex items-center gap-3 text-sm">
      <Dot tone={box.phase === "Busy" ? "Live" : box.phase === "Idle" ? "Ok" : "Warn"} label={box.phase} />
      <span className="truncate">{name}</span>
      <Said tone="Idle">{box.phase}</Said>
    </div>
  );
}

function Cost({ boxes, sum = 0 }: { boxes: readonly BoxEntry[]; sum?: number }) {
  const { world } = useSloperator();
  const [first, ...rest] = boxes;
  const box = useBox(world.box(first?.id ?? "none")).state;
  const total = sum + (first && box ? costCents(box) : 0);
  return rest.length > 0 ? <Cost boxes={rest} sum={total} /> : <span aria-label="Cost so far" className="text-sm font-medium tabular-nums">{dollars(total)}</span>;
}

function Step({ done, optional = false, children, onGo }: { done: boolean; optional?: boolean; children: ReactNode; onGo: () => void }) {
  return (
    <Row>
      <Dot tone={done ? "Ok" : "Idle"} label={done ? "Done" : "To do"} />
      <span className={done ? "flex-1 text-sm text-muted-foreground line-through" : "flex-1 text-sm"}>{children}{optional ? <span className="text-muted-foreground"> (optional)</span> : null}</span>
      {done ? null : <Button variant="outline" size="sm" onClick={onGo}>Open</Button>}
    </Row>
  );
}

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function OverviewScreen({ go }: { go: (area: Area) => void }) {
  const { world } = useSloperator();
  const accounts = useDirectory((directory) => directory.accounts);
  const projects = useDirectory((directory) => directory.projects);
  const boxes = useDirectory((directory) => directory.boxes);
  const traces = useDirectory((directory) => directory.traces);
  const needs = useDirectory((directory) => directory.needs);
  const contributor = useDirectory((directory) => directory.contributor);
  const at = useDirectory((directory) => directory.at);
  const github = useGitHub(world.github).state;
  const queue = useQueue(world.queue).state;
  const slop = useSlop(world.slop).state;
  const boat = useBoat(world.boat).state;
  if (!github || !queue || !slop || !boat) return null;
  const started = accounts.length > 0 && github.held > 0 && (projects.length > 0 || queue.on);
  const working = contributorShown({ on: queue.on, held: contributor.held, at: contributor.at, now: at, current: queue.current });
  return (
    <Screen title="Overview">
      {!started && (
        <ol aria-label="First steps">
          <Step done={accounts.length > 0} onGo={() => go("Accounts")}>Add a subscription account</Step>
          <Step done={github.held > 0} onGo={() => go("GitHub")}>Add a GitHub account</Step>
          <Step done={boat.link === "SignedIn"} optional onGo={() => go("Containers")}>Connect boat.dev</Step>
          <Step done={projects.length > 0 || queue.on} onGo={() => go("Maintainer")}>Follow a repository, or turn the contributor on</Step>
        </ol>
      )}
      {needs.length > 0 && (
        <ul aria-label="Waiting for you" className="rounded-md border border-border px-3">
          {needs.map((need) => (
            <Row key={need.key} className="min-h-11 py-2">
              <Dot tone="Warn" label="Waiting for you" />
              <span className="min-w-0 flex-1 text-sm">{need.text}</span>
              <Button variant="outline" size="sm" onClick={() => go(need.area)}>Open</Button>
            </Row>
          ))}
        </ul>
      )}
      {(accounts.length > 0 || github.held > 0) && (
        <ul>
          <Line area="Accounts" go={go}>
            {accounts.length === 0 ? <span className="text-sm text-muted-foreground">None</span> : providers.map((provider) => <ActiveAccount key={provider} provider={provider} />)}
          </Line>
          <Line area="GitHub" go={go}>
            <div className="flex items-center gap-3 text-sm">
              <Dot tone={github.active ? "Ok" : "Idle"} label={github.active ? "Active" : "No account"} />
              <span>{github.active || "None"}</span>
            </div>
          </Line>
          <Line area="Maintainer" go={go}>
            {projects.length === 0 ? <span className="text-sm text-muted-foreground">Nothing followed</span> : projects.map((entry) => <ProjectLine key={entry.id} id={entry.id} doing={entry.doing} />)}
          </Line>
          <Line area="Contributor" go={go}>
            <div className="flex items-center gap-3 text-sm">
              <Dot tone={working.tone} label={working.said} />
              <span className="truncate">{working.said}</span>
              {queue.current ? <span className="text-xs text-muted-foreground tabular-nums">{money.format(queue.pool / 100)}</span> : null}
            </div>
          </Line>
          <Line area="Containers" go={go}>
            {boxes.length === 0 ? <span className="text-sm text-muted-foreground">None running</span> : (
              <>
                {boxes.map((entry) => <BoxLine key={entry.id} id={entry.id} name={entry.name} />)}
                <Cost boxes={boxes} />
              </>
            )}
          </Line>
          <Line area="Traces" go={go}>
            <div className="flex items-center gap-3 text-sm">
              <Dot tone={slop.link === "Granted" ? "Ok" : "Idle"} label={slop.link === "Granted" ? "slop.cash approved" : "slop.cash not approved"} />
              <span className="tabular-nums">{traces.length}</span>
              <Said tone="Idle">{slop.link === "Granted" ? "slop.cash approved" : "slop.cash not approved"}</Said>
            </div>
          </Line>
        </ul>
      )}
    </Screen>
  );
}
