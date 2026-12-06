// spec/app/maintainer/index.md, "Story: See that it is running"
import { Button, EmptyState } from "@repo/ui";
import type { ReactNode } from "react";
import { useMachine as useAccount } from "../../gen/app__accounts.react.ts";
import { useMachine as useRoster } from "../../gen/app__accounts__roster.react.ts";
import { useMachine as useBox } from "../../gen/app__boat__box.react.ts";
import { useMachine as useQueue } from "../../gen/app__contributor.react.ts";
import { useMachine as useGitHub } from "../../gen/app__github.react.ts";
import { shown } from "../../gen/app__maintainer.ts";
import { useMachine as useProject } from "../../gen/app__maintainer.react.ts";
import { useMachine as useSlop } from "../../gen/app__slop.react.ts";
import type { Provider } from "../world.ts";
import { Dot, Meter, Row, Screen, type Tone } from "./bits.tsx";
import { useDirectory, useSloperator } from "./here.ts";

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

function ActiveAccount({ provider }: { provider: Provider }) {
  const { world } = useSloperator();
  const roster = useRoster(world.roster(provider)).state;
  const label = useDirectory((directory) => directory.accounts.find((entry) => entry.id === roster?.active)?.label);
  const account = useAccount(world.account(roster?.active || `none-${provider}`)).state;
  if (!roster || roster.held === 0 || !account) return null;
  const tone: Tone = roster.asking ? "Warn" : roster.activeSpent ? "Bad" : "Ok";
  const said = roster.asking ? "Waiting for you to choose an account" : roster.activeSpent ? "Out of usage" : "Ready";
  return (
    <div className="flex items-center gap-3">
      <Dot tone={tone} label={said} />
      <span className="w-40 shrink-0 truncate text-sm">{label ?? provider}</span>
      <div className="min-w-0 flex-1"><Meter label={provider} used={Math.max(account.session, account.long)} /></div>
    </div>
  );
}

const projectTone: Record<ReturnType<typeof shown>, Tone> = { ShownStopped: "Idle", ShownWatching: "Ok", ShownWorking: "Live", ShownHeld: "Warn", ShownStalled: "Bad" };
const projectSaid: Record<ReturnType<typeof shown>, string> = { ShownStopped: "Stopped", ShownWatching: "Watching", ShownWorking: "Working", ShownHeld: "Held", ShownStalled: "Stalled" };

function ProjectLine({ id, doing }: { id: string; doing: string }) {
  const { world } = useSloperator();
  const project = useProject(world.project(id)).state;
  const at = useDirectory((directory) => directory.at);
  if (!project) return null;
  const seen = shown(project, at);
  return (
    <div className="flex items-center gap-3 text-sm">
      <Dot tone={projectTone[seen]} label={projectSaid[seen]} />
      <span className="shrink-0">{id}</span>
      <span className="truncate text-xs text-muted-foreground">{doing}</span>
    </div>
  );
}

function BoxLine({ id, name }: { id: string; name: string }) {
  const { world } = useSloperator();
  const box = useBox(world.box(id)).state;
  if (!box || box.phase === "NoBox") return null;
  return (
    <div className="flex items-center gap-3 text-sm">
      <Dot tone={box.phase === "Busy" ? "Live" : box.phase === "Idle" ? "Ok" : "Warn"} label={box.phase} />
      <span className="truncate">{name}</span>
    </div>
  );
}

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function OverviewScreen({ go }: { go: (area: Area) => void }) {
  const { world } = useSloperator();
  const accounts = useDirectory((directory) => directory.accounts);
  const projects = useDirectory((directory) => directory.projects);
  const boxes = useDirectory((directory) => directory.boxes);
  const traces = useDirectory((directory) => directory.traces);
  const held = useDirectory((directory) => directory.contributor.held);
  const github = useGitHub(world.github).state;
  const queue = useQueue(world.queue).state;
  const slop = useSlop(world.slop).state;
  if (!github || !queue || !slop) return null;
  if (accounts.length === 0 && github.held === 0) {
    return (
      <Screen title="Overview">
        <EmptyState title="Add a subscription account and a GitHub account to begin">
          <div className="flex gap-2">
            <Button onClick={() => go("Accounts")}>Add subscription</Button>
            <Button variant="outline" onClick={() => go("GitHub")}>Add GitHub</Button>
          </div>
        </EmptyState>
      </Screen>
    );
  }
  return (
    <Screen title="Overview">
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
            <Dot tone={!queue.on ? "Idle" : held ? "Warn" : queue.current ? "Live" : "Ok"} label={!queue.on ? "Off" : held ? `Held: ${held}` : queue.current ? "Working" : "Looking for work"} />
            <span className="truncate">{queue.current || (queue.on ? "Looking for work" : "Off")}</span>
            {queue.current ? <span className="text-xs text-muted-foreground tabular-nums">{money.format(queue.pool / 100)}</span> : null}
          </div>
        </Line>
        <Line area="Containers" go={go}>
          {boxes.length === 0 ? <span className="text-sm text-muted-foreground">None running</span> : boxes.map((entry) => <BoxLine key={entry.id} id={entry.id} name={entry.name} />)}
        </Line>
        <Line area="Traces" go={go}>
          <div className="flex items-center gap-3 text-sm">
            <Dot tone={slop.link === "Granted" ? "Ok" : "Idle"} label={slop.link === "Granted" ? "slop.cash approved" : "slop.cash not approved"} />
            <span className="tabular-nums">{traces.length}</span>
          </div>
        </Line>
      </ul>
    </Screen>
  );
}
