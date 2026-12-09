import { Alert, Button, cn } from "@repo/ui";
import { Effect, Exit, Stream } from "effect";
import { ChevronDown, ChevronUp, GitPullRequest, KeyRound, ShieldCheck, Terminal, type LucideIcon } from "lucide-react";
import { useCallback, useState, useSyncExternalStore } from "react";
import { useMachine as useQueue } from "../../gen/app__contributor.react.ts";
import { Machine as ProjectMachine } from "../../gen/app__maintainer.effect.vibe";
import type { Phase as ProjectPhase } from "../../gen/app__maintainer.ts";
import { AccountsScreen } from "./AccountsScreen.tsx";
import { Boundary, Dot, Out } from "./bits.tsx";
import { ContributorScreen } from "./ContributorScreen.tsx";
import { createIncrementalStore, dmgDownload, releases, useDirectory, useSloperator } from "./here.ts";
import { LogView } from "./LogView.tsx";
import { MaintainerScreen } from "./MaintainerScreen.tsx";
import { SlopMark, SlopWordmark } from "./SlopMark.tsx";

const views = ["Accounts", "Maintainer", "Contributor"] as const;
export type View = (typeof views)[number];

const viewIcon: Record<View, LucideIcon> = {
  Accounts: KeyRound,
  Maintainer: ShieldCheck,
  Contributor: GitPullRequest,
};

function useProjectPhases(ids: readonly string[]): ReadonlyMap<string, ProjectPhase> {
  const { world } = useSloperator();
  const [store] = useState(() => createIncrementalStore<string, ProjectPhase>());
  useSyncExternalStore(store.subscribeLifecycle, store.lifecycleSnapshot, store.lifecycleSnapshot);
  const idsKey = ids.join("\0");
  const subscribe = useCallback((notify: () => void) => store.subscribe(notify, () => {
    const list = idsKey === "" ? [] : idsKey.split("\0");
    store.sync(
      "projects",
      list.map((id) => ({ id, key: id })),
      (id) => {
        const runtime = world.project(id);
        if (runtime.cachedContext === undefined) return undefined;
        const now = runtime.runSyncExit(Effect.flatMap(ProjectMachine, (machine) => machine.get()));
        return Exit.isSuccess(now) ? now.value.phase : undefined;
      },
      (id, onValue) => world.project(id).runFork(
        Effect.gen(function* () {
          const machine = yield* ProjectMachine;
          yield* Stream.runForEach(machine.changes, (state) => Effect.sync(() => { onValue(state.phase); }));
        }),
      ),
    );
  }), [store, world, idsKey]);
  const getSnapshot = useCallback(() => store.snapshot("projects"), [store]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function MaintainerNavDot() {
  const projectIds = useDirectory((directory) => directory.projects.map((entry) => entry.id));
  const phases = useProjectPhases(projectIds);
  let working = 0;
  let held = 0;
  for (const phase of phases.values()) {
    if (phase === "Working") working += 1;
    else if (phase === "Held") held += 1;
  }
  if (working > 0) return <Dot tone="Live" label={working === 1 ? "1 project working" : `${working} projects working`} />;
  if (held > 0) return <Dot tone="Warn" label={held === 1 ? "1 project held" : `${held} projects held`} />;
  return null;
}

function ContributorNavDot() {
  const { world } = useSloperator();
  const { state } = useQueue(world.queue);
  const held = useDirectory((directory) => directory.contributor.held);
  if (!state || !state.on) return null;
  if (held !== "" || state.hold !== "NotHeld") return <Dot tone="Warn" label="Contributor held" />;
  if (state.current !== "") return <Dot tone="Live" label={`Working on ${state.current}`} />;
  return null;
}

function Shown({ view, project, onPickProject }: { view: View; project: string; onPickProject: (id: string) => void }) {
  switch (view) {
    case "Accounts": return <AccountsScreen />;
    case "Maintainer": return <MaintainerScreen picked={project} onPick={onPickProject} />;
    case "Contributor": return <ContributorScreen />;
    default: {
      const _exhaustive: never = view;
      return _exhaustive;
    }
  }
}

export interface AppProps {
  onExitDemo?: () => void;
}

export function App({ onExitDemo }: AppProps = {}) {
  const [view, setView] = useState<View>("Accounts");
  const [project, setProject] = useState("");
  const [dismissedUnreadable, setDismissedUnreadable] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [dismissedAppLogCount, setDismissedAppLogCount] = useState(0);
  const { simulated, world } = useSloperator();
  const needs = useDirectory((directory) => directory.needs);
  const appLogs = useDirectory((directory) => directory.logs.app);
  const appLogCount = appLogs?.length ?? 0;
  const latestBadLog = appLogs ? [...appLogs].reverse().find((line) => line.tone === "Bad") : undefined;
  const showBadBanner = latestBadLog !== undefined && appLogCount > dismissedAppLogCount && !diagnosticsOpen;

  const go = (next: View, target?: string) => {
    setView(next);
    setProject(next === "Maintainer" ? (target ?? "") : "");
  };

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      {simulated && (
        <p role="status" className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-border bg-muted px-4 py-2 text-center text-xs font-medium text-muted-foreground">
          <span>A demonstration: it signs in to nothing, runs nothing and stores nothing.</span>
          <Out href={dmgDownload} className="font-bold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary">
            Download for macOS
          </Out>
          {onExitDemo && (
            <button
              type="button"
              onClick={onExitDemo}
              className="rounded-sm font-medium text-muted-foreground underline decoration-border-strong underline-offset-4 transition-colors duration-fast ease-standard outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              Back to overview
            </button>
          )}
        </p>
      )}
      {world.directory.unreadable && !dismissedUnreadable && (
        <Alert variant="destructive" className="flex shrink-0 items-center justify-between gap-4 rounded-none">
          <span>What Sloperator had stored could not be read, so it started empty. The old copy is kept under “directory.unreadable”.</span>
          <Button variant="ghost" size="sm" onClick={() => setDismissedUnreadable(true)}>Dismiss</Button>
        </Alert>
      )}
      {showBadBanner && (
        <Alert variant="destructive" className="flex shrink-0 items-center justify-between gap-4 rounded-none py-2">
          <span className="min-w-0 flex-1 truncate font-mono text-xs">{latestBadLog.text}</span>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button variant="outline" size="sm" onClick={() => setDiagnosticsOpen(true)}>Diagnostics</Button>
            <Button variant="ghost" size="sm" onClick={() => setDismissedAppLogCount(appLogCount)}>Dismiss</Button>
          </div>
        </Alert>
      )}
      <div className="flex min-h-0 flex-1">
        <aside className="flex w-56 shrink-0 flex-col border-r border-border bg-card">
          <div className="flex items-center gap-2.5 border-b border-border px-4 py-4">
            <SlopMark size={28} />
            <SlopWordmark />
          </div>
          <nav aria-label="Areas" className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
            {views.map((name) => {
              const Icon = viewIcon[name];
              const active = name === view;
              const waiting = needs.filter((need) => need.area === name).length;
              return (
                <button
                  key={name}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => go(name)}
                  className={cn(
                    "group flex items-center justify-between gap-2 rounded-sm border px-3 py-2 text-left text-sm transition-colors duration-fast ease-standard outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-primary/40 bg-primary/12 font-bold text-foreground"
                      : "border-transparent font-medium text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon size={16} aria-hidden="true" className={cn("shrink-0 transition-colors duration-fast ease-standard", active ? "text-primary" : "text-faint group-hover:text-muted-foreground")} />
                    <span className="truncate">{name}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {name === "Maintainer" && <MaintainerNavDot />}
                    {name === "Contributor" && <ContributorNavDot />}
                    {waiting > 0 && (
                      <span className="flex items-center gap-1.5 font-mono text-xs font-bold text-warn tabular-nums">
                        <Dot tone="Warn" label={`${waiting} waiting in ${name}`} />
                        {waiting}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </nav>
          <footer className="flex flex-col gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground">
            {appLogCount > 0 && (
              <button
                type="button"
                aria-expanded={diagnosticsOpen}
                onClick={() => setDiagnosticsOpen((open) => !open)}
                className="flex items-center justify-between gap-2 rounded-sm border border-border bg-surface-well px-2.5 py-1.5 text-left font-mono text-xs text-muted-foreground transition-colors duration-fast ease-standard outline-none hover:border-border-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex items-center gap-1.5">
                  <Dot tone={latestBadLog ? "Bad" : "Info"} label={latestBadLog ? "App diagnostics errors" : "App diagnostics"} />
                  <Terminal size={12} aria-hidden="true" />
                  <span>Diagnostics</span>
                </span>
                <span className="flex items-center gap-1 tabular-nums">
                  <span>{appLogCount}</span>
                  {diagnosticsOpen ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronUp size={12} aria-hidden="true" />}
                </span>
              </button>
            )}
            <Out href={releases} className="text-xs font-normal text-muted-foreground no-underline hover:text-foreground">
              Latest version
            </Out>
          </footer>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background text-foreground">
          <main className="min-h-0 flex-1 overflow-y-auto">
            <Boundary key={view}>
              <Shown view={view} project={project} onPickProject={setProject} />
            </Boundary>
          </main>
          {diagnosticsOpen && appLogCount > 0 && (
            <section aria-label="App diagnostics" className="flex shrink-0 flex-col gap-2 border-t border-border bg-card px-6 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 font-mono text-xs font-semibold tracking-widest text-muted-foreground uppercase">
                  <Terminal size={13} aria-hidden="true" />
                  <span>App diagnostics ({appLogCount})</span>
                </span>
                <Button variant="ghost" size="sm" onClick={() => setDiagnosticsOpen(false)}>Close</Button>
              </div>
              <LogView name="app" label="App diagnostics log" className="h-44" />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
