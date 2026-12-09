// spec/app/maintainer/index.md, "Story: Follow a repository I maintain"; spec/app/maintainer/index.md, "Story: See that it is running"; spec/app/maintainer/pr.md, "Story: Review, fix, finish and merge"; spec/app/maintainer/ci.md, "Story: Keep CI green on the branches I chose"; spec/app/maintainer/issue.md, "Story: Watch issues and fix real bugs automatically"
import { Button, Checkbox, Dialog, DialogContent, DialogTitle, EmptyState, Input, Label, Select, Spinner, Textarea, cn } from "@repo/ui";
import { Effect, Exit, Stream } from "effect";
import { Bug, ChevronDown, ChevronRight, GitMerge, GitPullRequest, GitPullRequestClosed, MessageSquareWarning, RotateCw, SlidersHorizontal, Terminal, X } from "lucide-react";
import { type KeyboardEvent, useCallback, useId, useRef, useState, useSyncExternalStore } from "react";
import { useMachine as useRoster } from "../../gen/app__accounts__roster.react.ts";
import { useMachine as useLink } from "../../gen/app__boat.react.ts";
import { memoryOf, placeFor } from "../../gen/app__boat.ts";
import { costCents } from "../../gen/app__boat__box.ts";
import { useMachine as useBox } from "../../gen/app__boat__box.react.ts";
import { useMachine as useGitHub } from "../../gen/app__github.react.ts";
import { useMachine as useProject } from "../../gen/app__maintainer.react.ts";
import { type CycleScope, type GuardedPolicy, type HandlingMode, type Project, type Shown, maxParallel, minParallel, shown } from "../../gen/app__maintainer.ts";
import { useMachine as useWatch } from "../../gen/app__maintainer__ci.react.ts";
import { type Health, maxAttempts as maxCiAttempts } from "../../gen/app__maintainer__ci.ts";
import { Machine as IssueMachine } from "../../gen/app__maintainer__issue.effect.vibe";
import { useMachine as useIssue } from "../../gen/app__maintainer__issue.react.ts";
import { type Stage as IssueStage, maxAttempts as maxIssueAttempts } from "../../gen/app__maintainer__issue.ts";
import { Machine as PrMachine } from "../../gen/app__maintainer__pr.effect.vibe";
import { useMachine as usePull } from "../../gen/app__maintainer__pr.react.ts";
import { type Ci, type Pr, type Stage, type Why, maxAttempts, mayTouchGuarded } from "../../gen/app__maintainer__pr.ts";
import * as Accounts from "../accounts.vibe";
import { confines } from "../agent.vibe";
import * as Boat from "../boat.vibe";
import * as GitHub from "../github.vibe";
import * as Maintainer from "../maintainer.vibe";
import type { Repository } from "../repo.vibe";
import type { BranchCi, BranchStatus, IssueEntry, ProjectEntry, ProposedPull, Provider, PullEntry } from "../world.ts";
import { Dot, Failed, Out, Row, Screen, Tip, type TipSide, type Tone } from "./bits.tsx";
import { type Acting, createIncrementalStore, dollars, issueShown, lasting, projectTold, providerNames, pullCloseReasons, pullStageMeta, useAct, useDirectory, useLocalGitHub, useSloperator } from "./here.ts";
import { LogView } from "./LogView.tsx";

type Standing = { tone: Tone; label: string };

const shownAs: Record<Shown, Standing> = {
  ShownStopped: { tone: "Idle", label: "Stopped" },
  ShownWatching: { tone: "Ok", label: "Watching" },
  ShownWorking: { tone: "Live", label: "Working" },
  ShownHeld: { tone: "Warn", label: "Held" },
  ShownStalled: { tone: "Bad", label: "Stalled" },
};
const checks: Record<Ci, Standing> = {
  NoChecks: { tone: "Idle", label: "No checks" },
  Pending: { tone: "Live", label: "CI running" },
  Passing: { tone: "Ok", label: "CI passing" },
  Failing: { tone: "Bad", label: "CI failing" },
};
const whys: Record<Why, string> = {
  NoReason: "",
  OutOfAttempts: "Out of tries",
  Refused: "Refused",
  Guarded: "Changes guarded files",
  NeedsABox: "Outside code needs a box",
  MergeRefused: "GitHub refused the merge",
  NoVerdict: "No verdict",
  CannotPush: "Fix not pushed",
};
const healths: Record<Health, Standing> = {
  Green: { tone: "Ok", label: "green" },
  Red: { tone: "Bad", label: "red" },
  Fixing: { tone: "Live", label: "fixing" },
  Proposed: { tone: "Warn", label: "fix proposed" },
  GaveUp: { tone: "Bad", label: "gave up" },
};
const branchStatuses: Record<BranchCi, Standing> = {
  Checking: { tone: "Idle", label: "checking…" },
  NotFound: { tone: "Warn", label: "not found" },
  Pending: { tone: "Live", label: "running" },
  NoChecks: { tone: "Idle", label: "no checks" },
  Passing: { tone: "Ok", label: "green" },
  Failing: { tone: "Bad", label: "failing" },
};
const models: Record<Provider, readonly string[]> = {
  Claude: ["opus", "sonnet", "haiku", "fable", "opus[1m]", "sonnet[1m]"],
  ChatGPT: ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-5.4", "gpt-5.3-codex"],
  Grok: ["grok-4.7", "grok-code"],
  Antigravity: ["gemini-4-neon-high", "gemini-4-carbon-high", "gemini-4-hydrogen-high", "gemini-4-neon-medium"],
};
const customModelValue = "__custom__";
const guardedPolicies: readonly GuardedPolicy[] = ["GuardedNone", "GuardedInsiders", "GuardedAll"];
const guardedPolicyLabels: Record<GuardedPolicy, string> = {
  GuardedNone: "Ask me (none)",
  GuardedInsiders: "Auto-fix & merge insiders",
  GuardedAll: "Auto-fix & merge all",
};
const handlingModes: readonly HandlingMode[] = ["FixAndMerge", "LeaveReview"];
const handlingModeLabels: Record<HandlingMode, string> = {
  FixAndMerge: "Fix & merge automatically",
  LeaveReview: "Leave review for author, then merge",
};
const handlingModeShort: Record<HandlingMode, string> = {
  FixAndMerge: "fix & merge",
  LeaveReview: "leave review",
};
const cycleOptions: readonly { readonly value: CycleScope; readonly label: string; readonly tip: string }[] = [
  { value: "CycleAccount", label: "Account", tip: "Stay on the selected account only" },
  { value: "CycleProvider", label: "Provider", tip: "Cycle active accounts from this provider" },
  { value: "CycleAll", label: "All", tip: "Cycle active accounts across Claude, ChatGPT, and Antigravity" },
];
const cycleShort: Record<CycleScope, string> = {
  CycleAccount: "account",
  CycleProvider: "provider",
  CycleAll: "all",
};

function isWorkingStage(stage: Stage | undefined): boolean {
  return stage === "Reviewing" || stage === "Fixing" || stage === "Merging";
}

function isMergedStage(stage: Stage | undefined): boolean {
  return stage === "Merged" || stage === "MergedExternally";
}

function isOpenPullStage(stage: Stage | undefined): boolean {
  return stage !== undefined && stage !== "Unseen" && !isMergedStage(stage) && stage !== "Closed";
}

function handedWhy(state: Pr, project: Project, boxed: boolean): string {
  if (state.why !== "NeedsABox") return whys[state.why];
  if (!mayTouchGuarded(state.guarded, state.outside, project.guardedPolicy)) return whys.Guarded;
  return boxed && !confines[project.provider] ? `${providerNames[project.provider]} cannot be held to a box` : whys.NeedsABox;
}

function inProgressRank(stage: Stage | undefined): number {
  if (stage === "NeedsPerson") return 0;
  if (isWorkingStage(stage)) return 1;
  if (stage === "Approved") return 2;
  if (stage === "WaitingForAuthor") return 3;
  return 4;
}

function issueRank(stage: IssueStage | undefined): number {
  if (stage === "NeedsPerson") return 0;
  if (stage === "Fixing" || stage === "Triaging") return 1;
  if (stage === "Found") return 2;
  if (stage === "Proposed") return 3;
  if (stage === "Skipped") return 4;
  return 5;
}

function usePullStages(id: string, pulls: readonly PullEntry[]): ReadonlyMap<number, Stage> {
  const { world } = useSloperator();
  const [store] = useState(() => createIncrementalStore<number, Stage>());
  useSyncExternalStore(store.subscribeLifecycle, store.lifecycleSnapshot, store.lifecycleSnapshot);
  const numbersKey = pulls.map((pull) => pull.number).join(",");
  const subscribe = useCallback((notify: () => void) => store.subscribe(notify, () => {
    const numbers = numbersKey === "" ? [] : numbersKey.split(",").map(Number);
    store.sync(
      id,
      numbers.map((number) => ({ id: String(number), key: number })),
      (number) => {
        const runtime = world.pull(id, number);
        if (runtime.cachedContext === undefined) return undefined;
        const now = runtime.runSyncExit(Effect.flatMap(PrMachine, (machine) => machine.get()));
        return Exit.isSuccess(now) ? now.value.stage : undefined;
      },
      (number, onValue) => world.pull(id, number).runFork(
        Effect.gen(function* () {
          const machine = yield* PrMachine;
          yield* Stream.runForEach(machine.changes, (state) => Effect.sync(() => { onValue(state.stage); }));
        }),
      ),
    );
  }), [store, world, id, numbersKey]);
  const getSnapshot = useCallback(() => store.snapshot(id), [store, id]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function useIssueStages(id: string, issues: readonly IssueEntry[]): ReadonlyMap<number, IssueStage> {
  const { world } = useSloperator();
  const [store] = useState(() => createIncrementalStore<number, IssueStage>());
  useSyncExternalStore(store.subscribeLifecycle, store.lifecycleSnapshot, store.lifecycleSnapshot);
  const numbersKey = issues.map((issue) => issue.number).join(",");
  const subscribe = useCallback((notify: () => void) => store.subscribe(notify, () => {
    const numbers = numbersKey === "" ? [] : numbersKey.split(",").map(Number);
    store.sync(
      id,
      numbers.map((number) => ({ id: String(number), key: number })),
      (number) => {
        const runtime = world.issue(id, number);
        if (runtime.cachedContext === undefined) return undefined;
        const now = runtime.runSyncExit(Effect.flatMap(IssueMachine, (machine) => machine.get()));
        return Exit.isSuccess(now) ? now.value.stage : undefined;
      },
      (number, onValue) => world.issue(id, number).runFork(
        Effect.gen(function* () {
          const machine = yield* IssueMachine;
          yield* Stream.runForEach(machine.changes, (state) => Effect.sync(() => { onValue(state.stage); }));
        }),
      ),
    );
  }), [store, world, id, numbersKey]);
  const getSnapshot = useCallback(() => store.snapshot(id), [store, id]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function ProjectRowStatus({ entry, state, open }: { entry: ProjectEntry; state: Project; open: (id: string) => void }) {
  const at = useDirectory((directory) => directory.at);
  const { tone, label } = shownAs[shown(state, at)];
  const told = projectTold(state, at, entry.doing);
  return (
    <>
      <Dot tone={tone} label={label} tip={`${label} · ${told}`} />
      <button type="button" onClick={() => open(entry.id)} className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="truncate font-mono text-sm font-semibold text-foreground">{entry.id}</span>
        <span title={told} className="truncate text-xs text-muted-foreground">{told}</span>
      </button>
    </>
  );
}

function ProjectRow({ entry, open }: { entry: ProjectEntry; open: (id: string) => void }) {
  const { world } = useSloperator();
  const { state } = useProject(world.project(entry.id));
  const pullStages = usePullStages(entry.id, entry.pulls);
  if (!state) return null;
  let openCount = 0;
  let workingCount = 0;
  let approvedCount = 0;
  let waitingCount = 0;
  for (const pull of entry.pulls) {
    const stage = pullStages.get(pull.number);
    if (!isOpenPullStage(stage)) continue;
    openCount += 1;
    if (isWorkingStage(stage)) workingCount += 1;
    if (stage === "Approved" || stage === "Merging") approvedCount += 1;
    if (stage === "NeedsPerson") waitingCount += 1;
  }
  const countsSummary = [
    openCount > 0 ? `${openCount} open` : "",
    workingCount > 0 ? `${workingCount} working` : "",
    approvedCount > 0 ? `${approvedCount} approved` : "",
    waitingCount > 0 ? `${waitingCount} needs you` : "",
  ].filter((part) => part !== "").join(" · ");
  return (
    <Row className="px-4 py-3.5 transition-colors duration-fast ease-standard first:rounded-t-lg last:rounded-b-lg hover:bg-surface-raised/40">
      <ProjectRowStatus entry={entry} state={state} open={open} />
      {openCount > 0 && (
        <Tip text={countsSummary} align="end" className="shrink-0">
          <span aria-label={countsSummary} className="flex items-center gap-2.5 font-mono text-xs text-muted-foreground tabular-nums">
            {waitingCount > 0 && (
              <span className="inline-flex items-center gap-1 font-semibold text-warn">
                <span className="inline-block size-2 rounded-full bg-warn" aria-hidden="true" />
                {waitingCount}
              </span>
            )}
            {workingCount > 0 && (
              <span className="inline-flex items-center gap-1 text-foreground">
                <span className="inline-block size-2 animate-pulse rounded-full bg-primary motion-reduce:animate-none" aria-hidden="true" />
                {workingCount}
              </span>
            )}
            {approvedCount > 0 && (
              <span className="inline-flex items-center gap-1 text-ok">
                <span className="inline-block size-2 rounded-full bg-ok" aria-hidden="true" />
                {approvedCount}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <span className="inline-block size-2 rounded-full bg-faint" aria-hidden="true" />
              {openCount}
            </span>
          </span>
        </Tip>
      )}
    </Row>
  );
}

const orgPolicyUrl = /https:\/\/github\.com\/organizations\/[A-Za-z0-9-]+\/settings\/oauth_application_policy/;

function RefusalText({ text }: { text: string }) {
  const match = orgPolicyUrl.exec(text);
  if (!match) return <>{text}</>;
  const url = match[0];
  return (
    <>
      {text.slice(0, match.index)}
      <Out href={url} className="font-mono text-xs text-destructive decoration-destructive/60 hover:text-primary">{url}</Out>
      {text.slice(match.index + url.length)}
    </>
  );
}

function PullStageIndicator({ state, handedReason, closedNote, tipSide }: { state: Pr; handedReason: string; closedNote: string; tipSide: TipSide }) {
  const { tone, label } = pullStageMeta[state.stage];
  if (isMergedStage(state.stage)) {
    return (
      <Tip text={label} side={tipSide} align="start" className="shrink-0">
        <GitMerge size={14} aria-label={label} className="shrink-0 text-ok" />
      </Tip>
    );
  }
  if (state.stage === "Closed") {
    const tip = closedNote !== "" ? closedNote : label;
    return (
      <Tip text={tip} side={tipSide} align="start" className="shrink-0">
        <GitPullRequestClosed size={14} aria-label={tip} className="shrink-0 text-muted-foreground" />
      </Tip>
    );
  }
  const tip = state.stage === "NeedsPerson" && handedReason !== "" ? `${label} · ${handedReason}` : label;
  return <Dot tone={tone} label={label} tip={tip} side={tipSide} />;
}

function PullRow({
  id,
  pull,
  project,
  boxed,
  acting,
  canUseGh,
  onUseGh,
  tipSide = "top",
}: {
  id: string;
  pull: PullEntry;
  project: Project;
  boxed: boolean;
  acting: Acting;
  canUseGh: boolean;
  onUseGh: () => void;
  tipSide?: TipSide;
}) {
  const { world } = useSloperator();
  const { state, can } = usePull(world.pull(id, pull.number));
  const [expanded, setExpanded] = useState(false);
  if (!state || state.stage === "Unseen") return null;
  const done = isMergedStage(state.stage) || state.stage === "Closed";
  const guardedTag = state.guarded
    ? pull.guardedFiles.length > 0
      ? `guarded (${pull.guardedFiles.slice(0, 2).join(", ")}${pull.guardedFiles.length > 2 ? ` +${pull.guardedFiles.length - 2}` : ""})`
      : "guarded"
    : "";
  const refusalWhy = state.stage === "NeedsPerson" && (state.why === "CannotPush" || state.why === "MergeRefused")
    ? (pull.refusal || (state.why === "MergeRefused" ? pull.said : ""))
    : "";
  const oauthRefusal = /OAuth|oauth_application_policy/i.test(refusalWhy);
  const closedNote = state.stage === "Closed" ? pullCloseReasons[state.closedBy] : "";
  const handedReason = handedWhy(state, project, boxed);
  const showReviewNote = state.stage === "NeedsPerson" || state.stage === "WaitingForAuthor" || state.stage === "Fixing" || state.stage === "Closed";
  const reviewNote = showReviewNote && refusalWhy === "" ? pull.said : "";
  const guardedBlocked = state.stage === "NeedsPerson" && state.why === "Guarded" && !mayTouchGuarded(state.guarded, state.outside, project.guardedPolicy);
  const autoRetryScheduled = state.stage === "NeedsPerson" && state.why === "OutOfAttempts" && state.attempts < maxAttempts;
  const hasDetails = pull.said !== "" || pull.refusal !== "" || pull.guardedFiles.length > 0 || state.changesRequested || closedNote !== "" || state.why !== "NoReason";
  const meta = [pull.author, state.outside ? "outside" : "", guardedTag, closedNote, handedReason, reviewNote].filter((part) => part !== "").join(" · ");
  const attemptsText = `${state.attempts} of ${maxAttempts} fix attempts used`;
  return (
    <li className={cn("flex shrink-0 flex-col border-b border-border px-4 py-3.5 transition-colors duration-fast ease-standard first:rounded-t-lg last:rounded-b-lg last:border-b-0 hover:bg-surface-raised/40", done && "opacity-75")}>
      <div className="flex items-center gap-3">
        {hasDetails ? (
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={expanded ? `Collapse details for #${pull.number}` : `Expand details for #${pull.number}`}
            onClick={() => setExpanded((open) => !open)}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors duration-fast ease-standard outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {expanded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
          </button>
        ) : (
          <span className="size-5 shrink-0" aria-hidden="true" />
        )}
        <PullStageIndicator state={state} handedReason={handedReason} closedNote={closedNote} tipSide={tipSide} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <Out href={pull.url} className="min-w-0 truncate text-sm font-medium text-foreground no-underline hover:text-primary hover:underline">
              <span className="mr-1.5 font-mono text-xs text-muted-foreground tabular-nums">#{pull.number}</span>
              {pull.title}
            </Out>
            {state.stage === "Approved" && state.changesRequested && (
              <Tip text="Human reviewer requested changes" side={tipSide} className="shrink-0">
                <MessageSquareWarning size={14} aria-label="Changes requested" className="shrink-0 text-warn" />
              </Tip>
            )}
            {autoRetryScheduled && (
              <Tip text="Auto-retry queued" side={tipSide} className="shrink-0">
                <RotateCw size={13} aria-label="Auto-retry queued" className="shrink-0 text-info" />
              </Tip>
            )}
          </div>
          {meta !== "" && <span title={meta} className="truncate text-xs text-muted-foreground">{meta}</span>}
          {guardedBlocked && (
            <span className="text-xs text-warn">Blocked by Guarded files policy — review on GitHub or update Guarded files in Settings.</span>
          )}
          {refusalWhy !== "" && (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-sm border border-destructive/30 bg-destructive/5 px-2 py-1">
              <p title={refusalWhy} className="min-w-52 basis-52 flex-1 font-mono text-xs wrap-break-word text-destructive">
                <RefusalText text={refusalWhy} />
              </p>
              {oauthRefusal && canUseGh && (
                <Button variant="outline" size="sm" className="shrink-0" disabled={acting.busy} onClick={onUseGh}>Use gh CLI</Button>
              )}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {state.stage === "NeedsPerson" && can({ type: "close" }) && (
            <Button
              variant="ghost"
              size="sm"
              disabled={acting.busy}
              onClick={() => void acting.act(Maintainer.closePr(id, pull.number))}
            >
              Close PR
            </Button>
          )}
          {can({ type: "retry" }) && !guardedBlocked && (
            <Button
              variant={state.stage === "WaitingForAuthor" ? "ghost" : "outline"}
              size="sm"
              disabled={acting.busy}
              onClick={() => void acting.act(Maintainer.retry(id, pull.number))}
            >
              {state.stage === "WaitingForAuthor" ? "Re-review" : "Retry"}
            </Button>
          )}
          {state.attempts > 0 && (
            <Tip text={attemptsText} side={tipSide} align="end" className="shrink-0">
              <span
                role="meter"
                aria-label="Fix attempts"
                aria-valuemin={0}
                aria-valuemax={maxAttempts}
                aria-valuenow={state.attempts}
                aria-valuetext={attemptsText}
                className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground tabular-nums"
              >
                <span>{state.attempts}/{maxAttempts}</span>
                <span className="h-1 w-7 overflow-hidden rounded-full bg-surface-raised">
                  <span
                    className={cn("block h-full rounded-full", state.attempts >= maxAttempts ? "bg-destructive" : "bg-primary")}
                    style={{ width: `${Math.min(100, Math.round((state.attempts / maxAttempts) * 100))}%` }}
                  />
                </span>
              </span>
            </Tip>
          )}
          {!done && <Dot tone={checks[state.ci].tone} label={checks[state.ci].label} side={tipSide} align="end" />}
        </div>
      </div>
      {expanded && hasDetails && (
        <div className="mt-2.5 ml-8 flex flex-col gap-2 rounded-md border border-border bg-surface-well p-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-muted-foreground">
            <span>Stage: <strong className="font-semibold text-foreground">{pullStageMeta[state.stage].label}</strong></span>
            <span>CI: <strong className="font-semibold text-foreground">{checks[state.ci].label}</strong></span>
            {pull.branch !== "" && <span>Branch: <strong className="font-semibold text-foreground">{pull.branch}</strong></span>}
            {state.changesRequested && <span className="font-semibold text-warn">Human changes requested</span>}
            {closedNote !== "" && <span className="font-semibold text-foreground">{closedNote}</span>}
            {state.why !== "NoReason" && <span>Reason: <strong className="font-semibold text-foreground">{handedReason}</strong></span>}
          </div>
          {pull.guardedFiles.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="font-semibold tracking-wider text-muted-foreground uppercase">Guarded files ({pull.guardedFiles.length})</span>
              <p className="font-mono wrap-break-word text-foreground">{pull.guardedFiles.join(", ")}</p>
            </div>
          )}
          {pull.said !== "" && (
            <div className="flex flex-col gap-1">
              <span className="font-semibold tracking-wider text-muted-foreground uppercase">Latest note</span>
              <p className="font-mono wrap-break-word whitespace-pre-wrap text-foreground">{pull.said}</p>
            </div>
          )}
          {pull.refusal !== "" && (
            <div className="flex flex-col gap-1">
              <span className="font-semibold tracking-wider text-destructive uppercase">Refusal</span>
              <p className="font-mono wrap-break-word whitespace-pre-wrap text-destructive"><RefusalText text={pull.refusal} /></p>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function IssueRow({ id, issue, acting, tipSide = "top" }: { id: string; issue: IssueEntry; acting: Acting; tipSide?: TipSide }) {
  const { world } = useSloperator();
  const { state, can } = useIssue(world.issue(id, issue.number));
  const [expanded, setExpanded] = useState(false);
  if (!state || state.stage === "Unseen") return null;
  const shownInfo = issueShown(state);
  const done = state.stage === "Closed" || state.stage === "Skipped";
  const hasDetails = issue.said !== "";
  const meta = [issue.author, issue.said].filter((part) => part !== "").join(" · ");
  const attemptsText = `${state.attempts} of ${maxIssueAttempts} fix attempts used`;
  return (
    <li className={cn("flex shrink-0 flex-col border-b border-border px-4 py-3.5 transition-colors duration-fast ease-standard first:rounded-t-lg last:rounded-b-lg last:border-b-0 hover:bg-surface-raised/40", done && "opacity-75")}>
      <div className="flex items-center gap-3">
        {hasDetails ? (
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={expanded ? `Collapse details for issue #${issue.number}` : `Expand details for issue #${issue.number}`}
            onClick={() => setExpanded((open) => !open)}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors duration-fast ease-standard outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {expanded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
          </button>
        ) : (
          <span className="size-5 shrink-0" aria-hidden="true" />
        )}
        <Dot tone={shownInfo.tone} label={shownInfo.label} tip={shownInfo.tip} side={tipSide} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <Out href={issue.url} className="min-w-0 truncate text-sm font-medium text-foreground no-underline hover:text-primary hover:underline">
              <span className="mr-1.5 font-mono text-xs text-muted-foreground tabular-nums">#{issue.number}</span>
              {issue.title}
            </Out>
            {state.stage === "Proposed" && state.pullNumber > 0 && (
              <Out href={`https://github.com/${id}/pull/${state.pullNumber}`} className="shrink-0 font-mono text-xs text-primary no-underline hover:underline">
                PR #{state.pullNumber}
              </Out>
            )}
          </div>
          {meta !== "" && <span title={meta} className="truncate text-xs text-muted-foreground">{meta}</span>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {can({ type: "retry" }) && (
            <Button
              variant="outline"
              size="sm"
              disabled={acting.busy}
              onClick={() => void acting.act(Maintainer.retryIssue(id, issue.number))}
            >
              Retry
            </Button>
          )}
          {state.attempts > 0 && (
            <Tip text={attemptsText} align="end" className="shrink-0">
              <span className="font-mono text-xs text-muted-foreground tabular-nums">{state.attempts}/{maxIssueAttempts}</span>
            </Tip>
          )}
        </div>
      </div>
      {expanded && hasDetails && (
        <div className="mt-2.5 ml-8 flex flex-col gap-1.5 rounded-md border border-border bg-surface-well p-3 text-xs">
          <span className="font-mono text-muted-foreground">Status: <strong className="font-semibold text-foreground">{shownInfo.tip}</strong></span>
          <p className="font-mono wrap-break-word whitespace-pre-wrap text-foreground">{issue.said}</p>
        </div>
      )}
    </li>
  );
}

function branchStanding(health: Health | undefined, watching: boolean, ci: BranchCi): { readonly tone: Tone; readonly label: string; readonly tip: string } {
  if (ci === "NotFound") return { tone: "Warn", label: "not found", tip: "Branch not found on GitHub — check spelling/case" };
  if (watching && health === "Fixing") return { ...healths.Fixing, tip: "Fixing failing CI" };
  if (ci === "Pending") {
    const suffix = watching && health === "Proposed" ? " · fix proposed" : "";
    return { tone: "Live", label: "running", tip: `CI running${suffix}` };
  }
  if (watching && health === "GaveUp") return { ...healths.GaveUp, tip: "CI fix gave up after max attempts" };
  if (watching && health === "Proposed" && ci !== "Passing") return { ...healths.Proposed, tip: "CI fix PR proposed" };
  const polled = branchStatuses[ci];
  return { ...polled, tip: polled.label };
}

function Branch({
  id,
  branch,
  sha,
  status,
  proposedPull,
  proposedStage,
  branchRefusal,
  watchingActive,
  canUseGh,
  onUseGh,
  acting,
}: {
  id: string;
  branch: string;
  sha: string;
  status?: BranchStatus;
  proposedPull?: ProposedPull;
  proposedStage?: Stage;
  branchRefusal?: string;
  watchingActive: boolean;
  canUseGh: boolean;
  onUseGh: () => void;
  acting: Acting;
}) {
  const { world } = useSloperator();
  const { state, can } = useWatch(world.ci(id, branch));
  const standing = branchStanding(state?.health, state?.watching ?? false, status?.ci ?? "Checking");
  const shortSha = (status?.sha || sha).slice(0, 7);
  const runUrl = status?.url ?? "";
  const hasRefusal = branchRefusal !== undefined && branchRefusal !== "";
  const oauthRefusal = hasRefusal && /OAuth|oauth_application_policy/i.test(branchRefusal);
  const canRetryProposed = state?.health === "Proposed" && proposedPull !== undefined && (proposedStage === "NeedsPerson" || proposedStage === "Closed");
  const showRetry = watchingActive && (state?.health === "GaveUp" || canRetryProposed) && can({ type: "retry" });
  const proposedStageMeta = proposedStage !== undefined && proposedStage !== "Unseen" ? pullStageMeta[proposedStage] : undefined;
  return (
    <li className="flex flex-col gap-1.5 border-b border-border py-1.5 text-xs last:border-b-0">
      <div className="flex flex-wrap items-center gap-2.5">
        <Dot tone={hasRefusal ? "Bad" : standing.tone} label={`${branch} is ${hasRefusal ? "blocked by refusal" : standing.label}`} tip={hasRefusal ? `${branch} · blocked by refusal` : `${branch} · ${standing.tip}`} />
        <span className="font-mono font-medium text-foreground">{branch}</span>
        {state?.health === "Proposed" && proposedPull && (
          <span className="inline-flex items-center gap-1.5">
            <Out href={proposedPull.url} className="font-mono text-xs text-primary no-underline hover:underline">#{proposedPull.number}</Out>
            {proposedStageMeta && <Dot tone={proposedStageMeta.tone} label={proposedStageMeta.label} />}
          </span>
        )}
        {shortSha !== "" && (
          runUrl !== ""
            ? <Out href={runUrl} className="font-mono text-muted-foreground no-underline tabular-nums hover:text-primary hover:underline">{shortSha}</Out>
            : <span className="font-mono text-muted-foreground tabular-nums">{shortSha}</span>
        )}
        {state && state.attempts > 0 && (
          <Tip text={`${state.attempts} of ${maxCiAttempts} CI fix attempts used`}>
            <span className="font-mono text-muted-foreground tabular-nums">{state.attempts}/{maxCiAttempts}</span>
          </Tip>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {showRetry && <Button variant="outline" size="sm" disabled={acting.busy} onClick={() => void acting.act(Maintainer.retryCi(id, branch))}>Retry</Button>}
          <Button variant="ghost" size="sm" disabled={acting.busy} aria-label={`Stop watching ${branch}`} onClick={() => void acting.act(Maintainer.unwatchBranch(id, branch))}>
            <X size={14} aria-hidden="true" />
          </Button>
        </div>
      </div>
      {hasRefusal && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-destructive/30 bg-destructive/5 px-2 py-1">
          <p title={branchRefusal} className="min-w-52 basis-52 flex-1 font-mono text-xs wrap-break-word text-destructive">
            <RefusalText text={branchRefusal} />
          </p>
          {oauthRefusal && canUseGh && (
            <Button variant="outline" size="sm" className="shrink-0" disabled={acting.busy} onClick={onUseGh}>Use gh CLI</Button>
          )}
        </div>
      )}
    </li>
  );
}

function Toggle({ label, tip, on, offered, busy, set }: { label: string; tip?: string; on: boolean; offered: boolean; busy: boolean; set: (on: boolean) => void }) {
  const fieldId = useId();
  const content = (
    <div className="flex items-center gap-2">
      <Checkbox id={fieldId} checked={on} disabled={busy || !offered} onCheckedChange={(next) => set(next === true)} />
      <Label htmlFor={fieldId} className="text-sm">{label}</Label>
    </div>
  );
  return tip ? <Tip text={tip} align="start">{content}</Tip> : content;
}

function Agent({ id, project, acting }: { id: string; project: Project; acting: Acting }) {
  const accounts = useDirectory((directory) => directory.accounts);
  const [provider, setProvider] = useState(project.provider);
  const [account, setAccount] = useState(project.account);
  const [model, setModel] = useState(project.model);
  const presets = models[provider];
  const [custom, setCustom] = useState(() => project.model !== "" && !models[project.provider].includes(project.model));
  const offeredProviders = Accounts.cycleProviders.filter((each) => each === project.provider || each === provider || accounts.some((entry) => entry.provider === each));
  const providersToList = offeredProviders.length > 0 ? offeredProviders : Accounts.cycleProviders;
  const providerAccounts = accounts.filter((entry) => entry.provider === provider);
  const removedAccount = account !== "" && !providerAccounts.some((entry) => entry.id === account);
  const changed = provider !== project.provider || account !== project.account || model.trim() !== project.model;
  const fieldId = useId();
  const startValue = `${provider}:${account}`;
  const selectValue = custom ? customModelValue : (presets.includes(model) ? model : "");
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex min-w-48 flex-1 flex-col gap-1.5">
        <Label htmlFor={`${fieldId}-start`} className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">Start</Label>
        <Select
          id={`${fieldId}-start`}
          value={startValue}
          onChange={(event) => {
            const sep = event.target.value.indexOf(":");
            const rawProvider = sep >= 0 ? event.target.value.slice(0, sep) : event.target.value;
            const nextAccount = sep >= 0 ? event.target.value.slice(sep + 1) : "";
            const nextProvider = Accounts.cycleProviders.find((each) => each === rawProvider) ?? provider;
            const providerChanged = nextProvider !== provider;
            setProvider(nextProvider);
            setAccount(nextAccount);
            if (providerChanged) {
              setModel(models[nextProvider][0] ?? "");
              setCustom(false);
            }
          }}
        >
          {removedAccount && <option value={startValue} disabled>{providerNames[provider]} · Removed account</option>}
          {providersToList.map((each) => {
            const items = accounts.filter((entry) => entry.provider === each);
            return (
              <optgroup key={each} label={providerNames[each]}>
                <option value={`${each}:`}>Active {providerNames[each]}</option>
                {items.map((entry) => <option key={entry.id} value={`${each}:${entry.id}`}>{entry.label}</option>)}
              </optgroup>
            );
          })}
        </Select>
      </div>
      <div className="flex shrink-0 flex-col gap-1.5">
        <span className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">Cycle</span>
        <div role="radiogroup" aria-label="Cycle on limit" className="inline-flex h-9 items-center rounded-md border border-border bg-surface-well p-0.5">
          {cycleOptions.map((option) => {
            const selected = project.cycleScope === option.value;
            return (
              <Tip key={option.value} text={option.tip}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={acting.busy}
                  onClick={() => { if (!selected) void acting.act(Maintainer.setCycleScope(id, option.value)); }}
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
        <Label htmlFor={`${fieldId}-model`} className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">Model</Label>
        <Select
          id={`${fieldId}-model`}
          className="font-mono"
          value={selectValue}
          onChange={(event) => {
            if (event.target.value === customModelValue) {
              setCustom(true);
              if (presets.includes(model)) setModel("");
              return;
            }
            setCustom(false);
            setModel(event.target.value);
          }}
        >
          <option value="">Choose a model</option>
          {presets.map((each) => <option key={each} value={each}>{each}</option>)}
          <option value={customModelValue}>Custom…</option>
        </Select>
      </div>
      {custom && (
        <div className="flex min-w-36 flex-1 flex-col gap-1.5">
          <Label htmlFor={`${fieldId}-custom`} className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">Custom model</Label>
          <Input id={`${fieldId}-custom`} value={model} placeholder="Model name" className="font-mono" onChange={(event) => setModel(event.target.value)} />
        </div>
      )}
      {changed && <Button size="sm" className="shrink-0" disabled={acting.busy || model.trim() === ""} onClick={() => void acting.act(Maintainer.setAgent(id, provider, account, model.trim()))}>Save</Button>}
    </div>
  );
}

function PromptField({
  label,
  value,
  placeholder,
  busy,
  onSave,
}: {
  label: string;
  value: string;
  placeholder: string;
  busy: boolean;
  onSave: (next: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const fieldId = useId();
  return (
    <div className="flex h-full flex-col gap-1.5">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <Label htmlFor={fieldId} className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">{label}</Label>
        {draft !== value && <Button size="sm" disabled={busy} onClick={() => onSave(draft)}>Save</Button>}
      </div>
      <Textarea id={fieldId} value={draft} rows={2} placeholder={placeholder} className="min-h-16 flex-1 text-xs" onChange={(event) => setDraft(event.target.value)} />
    </div>
  );
}

function usePlacementSummary(id: string, boxed: boolean, inBox: boolean): string {
  const { world } = useSloperator();
  const matching = useDirectory((directory) => directory.boxes.filter((entry) => Boat.belongsToProject(entry.id, id)));
  const boxEntry = matching.find((entry) => entry.id === id) ?? matching[0];
  const box = useBox(world.box(boxEntry?.id ?? id)).state;
  if (!boxed) return inBox ? "on this Mac (boat.dev signed out)" : "on this Mac";
  if (matching.length > 1) return `${matching.length} boat.dev boxes`;
  if (!box || box.phase === "NoBox") return "in a boat.dev box";
  return [boxEntry?.name || "boat.dev box", `${box.size} ${memoryOf(box.size)} GB`, box.phase.toLowerCase(), lasting(box.upFor), dollars(costCents(box))].join(" · ");
}

function useAccountSummary(provider: Provider, accountId: string): string {
  const { world } = useSloperator();
  const roster = useRoster(world.roster(provider)).state;
  const activeId = accountId || roster?.active || "";
  const label = useDirectory((directory) => directory.accounts.find((entry) => entry.id === activeId)?.label);
  return label ? `${providerNames[provider]} · ${label}` : `${providerNames[provider]} · no account`;
}

function DetailHeaderStatus({ state, entry, boxed }: { state: Project; entry: ProjectEntry; boxed: boolean }) {
  const at = useDirectory((directory) => directory.at);
  const shownState = shown(state, at);
  const { tone, label } = shownAs[shownState];
  const told = projectTold(state, at, entry.doing);
  const activeCount = entry.activeCount ?? 0;
  const accountSummary = useAccountSummary(state.provider, state.account);
  const placementSummary = usePlacementSummary(entry.id, boxed, state.inBox);
  const statusTip = [
    label,
    activeCount > 0 ? `${activeCount}/${state.parallel} active` : "",
    `as ${entry.handle}`,
    accountSummary,
    placementSummary,
  ].filter((part) => part !== "").join(" · ");
  return (
    <>
      <Dot tone={tone} label={label} tip={statusTip} />
      <Tip text={told} align="start" className="min-w-0 flex-1">
        <span className="block w-full truncate text-foreground">{told}</span>
      </Tip>
    </>
  );
}

function LogsTabLiveDot({ state }: { state: Project }) {
  const at = useDirectory((directory) => directory.at);
  return shown(state, at) === "ShownWorking" ? <Dot tone="Live" label="Working" /> : null;
}

type DetailTab = "inProgress" | "merged" | "closed" | "issues" | "logs";
const tabOrder: readonly DetailTab[] = ["inProgress", "merged", "closed", "issues", "logs"];

function ProjectSettings({
  entry,
  state,
  can,
  boatOffered,
  pullStages,
  canUseGh,
  onUseGh,
  acting,
}: {
  entry: ProjectEntry;
  state: Project;
  can: ReturnType<typeof useProject>["can"];
  boatOffered: boolean;
  pullStages: ReadonlyMap<number, Stage>;
  canUseGh: boolean;
  onUseGh: () => void;
  acting: Acting;
}) {
  const [branch, setBranch] = useState("");
  const [settingsToggled, setSettingsToggled] = useState<boolean>();
  const parallelId = useId();
  const guardedPolicyId = useId();
  const handlingModeId = useId();
  const { id } = entry;
  const settingsOpen = settingsToggled ?? (state.phase === "Stopped" || state.model === "");
  const watchingActive = state.phase !== "Stopped" && state.fixCi;
  const settingsSummary = [
    providerNames[state.provider],
    state.model || "no model",
    cycleShort[state.cycleScope],
    handlingModeShort[state.handlingMode],
    state.watchIssues ? "issues" : "",
    `${state.parallel} ${state.parallel === 1 ? "job" : "jobs"}`,
  ].filter((part) => part !== "").join(" · ");
  const watchInput = branch.trim();
  const defaultSuggested = !state.branches.includes(entry.base);
  const candidateBranches = (watchInput !== "" ? watchInput.split(",") : defaultSuggested ? [entry.base] : [])
    .map((part) => part.trim())
    .filter((part, index, list) => part !== "" && !state.branches.includes(part) && list.indexOf(part) === index);
  const watch = async () => {
    if (candidateBranches.length === 0) return;
    await acting.act(Maintainer.watchBranches(id, candidateBranches));
    setBranch("");
  };

  return (
    <section aria-label="Settings" className="flex shrink-0 flex-col rounded-lg border border-border bg-card">
      <button
        type="button"
        aria-expanded={settingsOpen}
        onClick={() => setSettingsToggled(!settingsOpen)}
        className="flex items-center justify-between gap-3 rounded-lg px-4 py-2.5 text-left transition-colors duration-fast ease-standard outline-none hover:bg-surface-raised/40 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="inline-flex shrink-0 items-center gap-2 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
          {settingsOpen ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
          <SlidersHorizontal size={14} aria-hidden="true" />
          <span>Settings</span>
        </span>
        {!settingsOpen && <span className="min-w-0 truncate font-mono text-xs text-muted-foreground tabular-nums">{settingsSummary}</span>}
      </button>
      {settingsOpen && (
        <div className="flex max-h-[50vh] flex-col gap-4 overflow-y-auto border-t border-border p-5">
          <Agent key={`${state.provider}/${state.account}/${state.model}`} id={id} project={state} acting={acting} />
          <div className={cn("grid grid-cols-1 gap-3", state.watchIssues || state.issuePrompt !== "" ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
            <PromptField
              key={`prompt:${state.prompt}`}
              label="My instructions"
              value={state.prompt}
              placeholder="Extra PR review & fix rules (AGENTS.md & CONTRIBUTING.md included)"
              busy={acting.busy}
              onSave={(next) => void acting.act(Maintainer.setPrompt(id, next))}
            />
            <PromptField
              key={`close:${state.closePrompt}`}
              label="Close PR criteria"
              value={state.closePrompt}
              placeholder="Optional rules for closing PRs (AGENTS.md & CONTRIBUTING.md apply)"
              busy={acting.busy}
              onSave={(next) => void acting.act(Maintainer.setClosePrompt(id, next))}
            />
            {(state.watchIssues || state.issuePrompt !== "") && (
              <PromptField
                key={`issue:${state.issuePrompt}`}
                label="Issue criteria"
                value={state.issuePrompt}
                placeholder="Optional rules for which bug issues to implement"
                busy={acting.busy}
                onSave={(next) => void acting.act(Maintainer.setIssuePrompt(id, next))}
              />
            )}
          </div>
          <div className="grid grid-cols-1 gap-x-6 gap-y-2.5 border-t border-border pt-4 sm:grid-cols-2">
            <Toggle label="Wait for CI before merging" on={state.waitForCi} offered={can({ type: "setWaitForCi", on: !state.waitForCi })} busy={acting.busy} set={(on) => void acting.act(Maintainer.setWaitForCi(id, on))} />
            <Toggle label="Run in a container" on={state.inBox} offered={can({ type: "setInBox", on: !state.inBox }) && (boatOffered || state.inBox)} busy={acting.busy} set={(on) => void acting.act(Maintainer.setInBox(id, on))} />
            <Toggle label="Watch CI and fix" on={state.fixCi} offered={can({ type: "setFixCi", on: !state.fixCi })} busy={acting.busy} set={(on) => void acting.act(Maintainer.setFixCi(id, on))} />
            <Toggle label="Allow outside code on this Mac" on={state.runsOutsideCode} offered={can({ type: "setRunsOutsideCode", on: !state.runsOutsideCode })} busy={acting.busy} set={(on) => void acting.act(Maintainer.setRunsOutsideCode(id, on))} />
            <Toggle
              label="Watch issues (bugs only)"
              tip="Watches open issues, triages for real AI-resolvable bugs, skips already-handled issues, and opens fix PRs"
              on={state.watchIssues}
              offered={can({ type: "setWatchIssues", on: !state.watchIssues })}
              busy={acting.busy}
              set={(on) => void acting.act(Maintainer.setWatchIssues(id, on))}
            />
            <div className="flex flex-wrap items-center gap-2.5 sm:col-span-2">
              <Label htmlFor={handlingModeId} className="text-sm">When a PR needs fixes</Label>
              <Select
                id={handlingModeId}
                className="h-8 w-64 text-xs"
                value={state.handlingMode}
                disabled={acting.busy}
                onChange={(event) => {
                  const next = handlingModes.find((mode) => mode === event.target.value);
                  if (next) void acting.act(Maintainer.setHandlingMode(id, next));
                }}
              >
                {handlingModes.map((mode) => (
                  <option key={mode} value={mode}>{handlingModeLabels[mode]}</option>
                ))}
              </Select>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 sm:col-span-2">
              <Label htmlFor={guardedPolicyId} className="text-sm">Guarded files</Label>
              <Select
                id={guardedPolicyId}
                className="h-8 w-56 text-xs"
                value={state.guardedPolicy}
                disabled={acting.busy}
                onChange={(event) => {
                  const next = guardedPolicies.find((policy) => policy === event.target.value);
                  if (next) void acting.act(Maintainer.setGuardedPolicy(id, next));
                }}
              >
                {guardedPolicies.map((policy) => (
                  <option key={policy} value={policy}>{guardedPolicyLabels[policy]}</option>
                ))}
              </Select>
              <span className="text-xs text-muted-foreground">AGENTS.md, CONTRIBUTING.md, workflows, and agent settings</span>
            </div>
            <div className="flex items-center gap-2.5 sm:col-span-2">
              <Label htmlFor={parallelId} className="text-sm">Parallel jobs</Label>
              <Select
                id={parallelId}
                className="h-8 w-24 font-mono text-xs"
                value={String(state.parallel)}
                disabled={acting.busy}
                onChange={(event) => void acting.act(Maintainer.setParallel(id, Number(event.target.value)))}
              >
                {Array.from({ length: maxParallel - minParallel + 1 }, (_, index) => minParallel + index).map((count) => (
                  <option key={count} value={String(count)}>{count}</option>
                ))}
              </Select>
              <span className="text-xs text-muted-foreground">Concurrent PR reviews, fixes, merges, issues, and CI branch fixes</span>
            </div>
          </div>
        </div>
      )}
      {(state.fixCi || state.branches.length > 0) && (
        <div className="flex flex-col gap-2 border-t border-border px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">Watched branches ({state.branches.length})</span>
            <form className="flex items-center gap-2" onSubmit={(event) => { event.preventDefault(); void watch(); }}>
              <Input
                aria-label="Branch to watch"
                placeholder={defaultSuggested ? entry.base : "develop, release…"}
                value={branch}
                className="h-8 w-44 font-mono text-xs"
                onChange={(event) => setBranch(event.target.value)}
              />
              <Button type="submit" variant="outline" size="sm" disabled={acting.busy || candidateBranches.length === 0}>Add branch</Button>
            </form>
          </div>
          {state.branches.length > 0 && (
            <ul aria-label="Watched branches" className="flex flex-col">
              {state.branches.map((name) => {
                const proposedPull = entry.proposedPulls?.[name];
                const proposedStage = proposedPull ? pullStages.get(proposedPull.number) : undefined;
                return (
                  <Branch
                    key={name}
                    id={id}
                    branch={name}
                    sha={entry.branchShas[name] ?? ""}
                    status={entry.branchStatus[name]}
                    proposedPull={proposedPull}
                    proposedStage={proposedStage}
                    branchRefusal={entry.branchRefusals?.[name]}
                    watchingActive={watchingActive}
                    canUseGh={canUseGh}
                    onUseGh={onUseGh}
                    acting={acting}
                  />
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function ProjectActivity({
  entry,
  state,
  boxed,
  pullStages,
  acting,
  canUseGh,
  onUseGh,
}: {
  entry: ProjectEntry;
  state: Project;
  boxed: boolean;
  pullStages: ReadonlyMap<number, Stage>;
  acting: Acting;
  canUseGh: boolean;
  onUseGh: () => void;
}) {
  const { id } = entry;
  const issues = entry.issues ?? [];
  const issueStages = useIssueStages(id, issues);
  const logCount = useDirectory((directory) => directory.logs[id]?.length ?? 0);
  const [tab, setTab] = useState<DetailTab>("inProgress");
  const tabsId = useId();
  const tabButtonsRef = useRef<Partial<Record<DetailTab, HTMLButtonElement | null>>>({});

  const visiblePulls = entry.pulls.filter((pull) => {
    const stage = pullStages.get(pull.number);
    return stage !== undefined && stage !== "Unseen";
  });
  const inProgressPulls = visiblePulls
    .filter((pull) => isOpenPullStage(pullStages.get(pull.number)))
    .toSorted((one, other) => inProgressRank(pullStages.get(one.number)) - inProgressRank(pullStages.get(other.number)) || one.number - other.number);
  const mergedPulls = visiblePulls
    .filter((pull) => isMergedStage(pullStages.get(pull.number)))
    .toSorted((one, other) => other.number - one.number);
  const closedPulls = visiblePulls
    .filter((pull) => pullStages.get(pull.number) === "Closed")
    .toSorted((one, other) => other.number - one.number);
  const visibleIssues = issues
    .filter((issue) => {
      const stage = issueStages.get(issue.number);
      return stage !== undefined && stage !== "Unseen";
    })
    .toSorted((one, other) => issueRank(issueStages.get(one.number)) - issueRank(issueStages.get(other.number)) || one.number - other.number);

  const needsYouCount = inProgressPulls.filter((pull) => pullStages.get(pull.number) === "NeedsPerson").length;
  const issuesNeedYou = visibleIssues.filter((issue) => issueStages.get(issue.number) === "NeedsPerson").length;

  const selectTab = (next: DetailTab, moveFocus: boolean) => {
    setTab(next);
    if (moveFocus) tabButtonsRef.current[next]?.focus();
  };
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = tabOrder.indexOf(tab);
    if (event.key === "ArrowRight") {
      event.preventDefault();
      selectTab(tabOrder[(index + 1) % tabOrder.length] ?? "inProgress", true);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      selectTab(tabOrder[(index - 1 + tabOrder.length) % tabOrder.length] ?? "inProgress", true);
    } else if (event.key === "Home") {
      event.preventDefault();
      selectTab("inProgress", true);
    } else if (event.key === "End") {
      event.preventDefault();
      selectTab("logs", true);
    }
  };

  const tabClass = (active: boolean) => cn(
    "-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-sm transition-colors duration-fast ease-standard outline-none focus-visible:ring-2 focus-visible:ring-ring",
    active
      ? "border-primary font-semibold text-foreground"
      : "border-transparent font-medium text-muted-foreground hover:text-foreground",
  );

  const renderPullList = (list: readonly PullEntry[], label: string, emptyTitle: string) => (
    list.length === 0 ? (
      <EmptyState title={emptyTitle} className="my-auto" />
    ) : (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ul aria-label={label} className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
          {list.map((pull, index) => (
            <PullRow key={pull.number} id={id} pull={pull} project={state} boxed={boxed} acting={acting} canUseGh={canUseGh} onUseGh={onUseGh} tipSide={index === 0 ? "bottom" : "top"} />
          ))}
        </ul>
      </div>
    )
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex shrink-0 flex-wrap items-center border-b border-border">
        <div role="tablist" aria-label="Project activity" className="flex items-center gap-1">
          <button
            ref={(el) => { tabButtonsRef.current.inProgress = el; }}
            id={`${tabsId}-tab-inProgress`}
            type="button"
            role="tab"
            aria-selected={tab === "inProgress"}
            aria-controls={`${tabsId}-panel-inProgress`}
            tabIndex={tab === "inProgress" ? 0 : -1}
            onClick={() => selectTab("inProgress", false)}
            onKeyDown={onTabKeyDown}
            className={tabClass(tab === "inProgress")}
          >
            <GitPullRequest size={15} aria-hidden="true" />
            <span>In Progress</span>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">{inProgressPulls.length}</span>
            {needsYouCount > 0 && <Dot tone="Warn" label={`${needsYouCount} needs you`} />}
          </button>
          <button
            ref={(el) => { tabButtonsRef.current.merged = el; }}
            id={`${tabsId}-tab-merged`}
            type="button"
            role="tab"
            aria-selected={tab === "merged"}
            aria-controls={`${tabsId}-panel-merged`}
            tabIndex={tab === "merged" ? 0 : -1}
            onClick={() => selectTab("merged", false)}
            onKeyDown={onTabKeyDown}
            className={tabClass(tab === "merged")}
          >
            <GitMerge size={15} aria-hidden="true" />
            <span>Merged</span>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">{mergedPulls.length}</span>
          </button>
          <button
            ref={(el) => { tabButtonsRef.current.closed = el; }}
            id={`${tabsId}-tab-closed`}
            type="button"
            role="tab"
            aria-selected={tab === "closed"}
            aria-controls={`${tabsId}-panel-closed`}
            tabIndex={tab === "closed" ? 0 : -1}
            onClick={() => selectTab("closed", false)}
            onKeyDown={onTabKeyDown}
            className={tabClass(tab === "closed")}
          >
            <GitPullRequestClosed size={15} aria-hidden="true" />
            <span>Closed</span>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">{closedPulls.length}</span>
          </button>
          <button
            ref={(el) => { tabButtonsRef.current.issues = el; }}
            id={`${tabsId}-tab-issues`}
            type="button"
            role="tab"
            aria-selected={tab === "issues"}
            aria-controls={`${tabsId}-panel-issues`}
            tabIndex={tab === "issues" ? 0 : -1}
            onClick={() => selectTab("issues", false)}
            onKeyDown={onTabKeyDown}
            className={tabClass(tab === "issues")}
          >
            <Bug size={15} aria-hidden="true" />
            <span>Issues</span>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">{visibleIssues.length}</span>
            {issuesNeedYou > 0 && <Dot tone="Warn" label={`${issuesNeedYou} issues need you`} />}
          </button>
          <button
            ref={(el) => { tabButtonsRef.current.logs = el; }}
            id={`${tabsId}-tab-logs`}
            type="button"
            role="tab"
            aria-selected={tab === "logs"}
            aria-controls={`${tabsId}-panel-logs`}
            tabIndex={tab === "logs" ? 0 : -1}
            onClick={() => selectTab("logs", false)}
            onKeyDown={onTabKeyDown}
            className={tabClass(tab === "logs")}
          >
            <Terminal size={15} aria-hidden="true" />
            <span>Logs</span>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">{logCount}</span>
            <LogsTabLiveDot state={state} />
          </button>
        </div>
      </div>
      {tab === "inProgress" && (
        <div id={`${tabsId}-panel-inProgress`} role="tabpanel" aria-labelledby={`${tabsId}-tab-inProgress`} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {renderPullList(inProgressPulls, "In progress pull requests", "No pull requests in progress")}
        </div>
      )}
      {tab === "merged" && (
        <div id={`${tabsId}-panel-merged`} role="tabpanel" aria-labelledby={`${tabsId}-tab-merged`} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {renderPullList(mergedPulls, "Merged pull requests", "No merged pull requests yet")}
        </div>
      )}
      {tab === "closed" && (
        <div id={`${tabsId}-panel-closed`} role="tabpanel" aria-labelledby={`${tabsId}-tab-closed`} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {renderPullList(closedPulls, "Closed pull requests", "No closed pull requests yet")}
        </div>
      )}
      {tab === "issues" && (
        <div id={`${tabsId}-panel-issues`} role="tabpanel" aria-labelledby={`${tabsId}-tab-issues`} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {visibleIssues.length === 0 ? (
            <EmptyState title={state.watchIssues ? "No open issues tracked yet" : "Enable Watch issues in Settings to triage and fix bugs automatically"} className="my-auto" />
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <ul aria-label="Watched issues" className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
                {visibleIssues.map((issue, index) => (
                  <IssueRow key={issue.number} id={id} issue={issue} acting={acting} tipSide={index === 0 ? "bottom" : "top"} />
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {tab === "logs" && (
        <div id={`${tabsId}-panel-logs`} role="tabpanel" aria-labelledby={`${tabsId}-tab-logs`} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <LogView name={id} label={`Log of ${id}`} fill />
        </div>
      )}
    </div>
  );
}

function Detail({ entry, close }: { entry: ProjectEntry; close: () => void }) {
  const { world } = useSloperator();
  const { state, can } = useProject(world.project(entry.id));
  const boat = useLink(world.boat);
  const github = useGitHub(world.github);
  const githubEntry = useDirectory((directory) => directory.github.find((held) => held.handle === entry.handle));
  const localGh = useLocalGitHub();
  const pullStages = usePullStages(entry.id, entry.pulls);
  const acting = useAct();
  const [confirmUnfollow, setConfirmUnfollow] = useState(false);
  if (!state || !boat.state) return null;
  const { id } = entry;
  const boxed = placeFor(boat.state, state.inBox) === "InABox";
  const canUseGh = githubEntry?.via === "OAuth" && localGh.handles.includes(entry.handle) && github.can({ type: "startSignIn" });
  const switchToGh = () => {
    void acting.act(GitHub.takeFromThisMac(entry.handle)).then((done) => {
      if (done !== undefined) {
        void acting.act(Maintainer.wakeHandle(entry.handle));
        void localGh.refresh();
      }
    });
  };
  const unfollow = async () => {
    setConfirmUnfollow(false);
    const done = await acting.act(Maintainer.unfollow(id));
    if (done !== undefined) close();
  };

  return (
    <Screen
      title={id}
      className="h-full min-h-0 gap-4 overflow-hidden px-8 py-6"
      actions={
        <>
          {acting.busy && <Spinner size="sm" label="Working" />}
          {state.phase === "Stopped" && <Button disabled={acting.busy || !can({ type: "start" })} title={can({ type: "start" }) ? undefined : "Choose a model first"} onClick={() => void acting.act(Maintainer.start(id))}>Start</Button>}
          {can({ type: "stop" }) && <Button variant="outline" disabled={acting.busy} onClick={() => void acting.act(Maintainer.stop(id))}>Stop</Button>}
          {can({ type: "unfollow" }) && <Button variant="ghost" disabled={acting.busy} onClick={() => setConfirmUnfollow(true)}>Unfollow</Button>}
        </>
      }
    >
      <div className="flex shrink-0 items-center gap-3 rounded-lg border border-border bg-card px-4 py-2.5 text-sm">
        <Button variant="ghost" size="sm" className="shrink-0" onClick={close}>← All</Button>
        <DetailHeaderStatus state={state} entry={entry} boxed={boxed} />
      </div>
      <Failed tag={acting.failed} why={acting.why} />
      <ProjectSettings entry={entry} state={state} can={can} boatOffered={boat.state.offered} pullStages={pullStages} canUseGh={canUseGh} onUseGh={switchToGh} acting={acting} />
      <ProjectActivity entry={entry} state={state} boxed={boxed} pullStages={pullStages} acting={acting} canUseGh={canUseGh} onUseGh={switchToGh} />
      <Dialog open={confirmUnfollow} onOpenChange={setConfirmUnfollow}>
        <DialogContent>
          <DialogTitle>Unfollow {id}?</DialogTitle>
          <p className="text-sm text-muted-foreground">Stops watching and clears local settings and logs. Nothing on GitHub is changed.</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmUnfollow(false)}>Keep</Button>
            <Button variant="destructive" onClick={() => void unfollow()}>Unfollow</Button>
          </div>
        </DialogContent>
      </Dialog>
    </Screen>
  );
}

export function MaintainerScreen({ picked: controlledPicked, onPick }: { picked?: string; onPick?: (id: string) => void }) {
  const { world } = useSloperator();
  const projects = useDirectory((directory) => directory.projects);
  const github = useGitHub(world.github).state;
  const { act, busy, failed, why, cancel, clear } = useAct();
  const [localPicked, setLocalPicked] = useState("");
  const [offered, setOffered] = useState<readonly Repository[] | undefined>(undefined);
  const [filter, setFilter] = useState("");
  const followGenRef = useRef(0);
  const picked = controlledPicked ?? localPicked;
  const setPicked = onPick ?? setLocalPicked;
  const entry = projects.find((each) => each.id === picked);
  if (entry) return <Detail key={entry.id} entry={entry} close={() => setPicked("")} />;

  const open = async (next: boolean) => {
    const turn = ++followGenRef.current;
    clear();
    setFilter("");
    if (!next) {
      cancel();
      setOffered(undefined);
      return;
    }
    setOffered([]);
    const found = await act(Maintainer.candidates());
    if (turn !== followGenRef.current) return;
    setOffered(found ?? []);
  };
  const follow = async (repo: Repository) => {
    const followed = await act(Maintainer.follow(repo));
    if (followed === undefined) return;
    followGenRef.current += 1;
    setOffered(undefined);
    setPicked(followed);
  };
  const query = filter.trim().toLowerCase();
  const shownRepos = (offered ?? []).filter((repo) => query === "" || repo.id.toLowerCase().includes(query));
  const emptyTitle = !github?.active
    ? "Sign in to a GitHub account that maintains a repository"
    : projects.length > 0
      ? "All maintainable repositories are already followed"
      : "No repositories this GitHub account may merge";

  return (
    <Screen title="Maintainer" actions={<Button onClick={() => void open(true)}>Follow a repository</Button>}>
      {projects.length === 0 ? (
        <EmptyState title="Follow a repository you maintain">
          <Button onClick={() => void open(true)}>Follow a repository</Button>
        </EmptyState>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">{projects.map((each) => <ProjectRow key={each.id} entry={each} open={setPicked} />)}</ul>
      )}
      <Dialog open={offered !== undefined} onOpenChange={(next) => void open(next)}>
        <DialogContent>
          <DialogTitle>Follow a repository</DialogTitle>
          <Failed tag={failed} why={why} />
          {busy ? <Spinner size="sm" label="Reading your repositories" /> : offered?.length === 0 ? (failed === "" && <EmptyState title={emptyTitle} />) : (
            <div className="flex flex-col gap-2.5 py-2">
              <Input aria-label="Filter repositories" placeholder="Filter repositories…" value={filter} onChange={(event) => setFilter(event.target.value)} />
              <div className="flex max-h-80 flex-col gap-2 overflow-y-auto">
                {shownRepos.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">No matching repositories</p> : shownRepos.map((repo) => (
                  <Button key={repo.id} variant="outline" className="justify-start font-mono text-xs" onClick={() => void follow(repo)}>{repo.id}</Button>
                ))}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Screen>
  );
}
