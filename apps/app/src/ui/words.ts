import { Effect, Exit, Stream } from "effect";
import { useCallback, useState, useSyncExternalStore } from "react";
import { type Account, full, hasSession, room } from "../../gen/app__accounts.ts";
import { type Size, milliDollarsPerHourOf } from "../../gen/app__boat.ts";
import type { Phase } from "../../gen/app__boat__box.ts";
import { useMachine as useQueue } from "../../gen/app__contributor.react.ts";
import { type Item, type Stage as ItemStage, droppedAsRefused } from "../../gen/app__contributor__item.ts";
import { Machine as ProjectMachine } from "../../gen/app__maintainer.effect.vibe";
import type { CycleScope, GuardedPolicy, HandlingMode, Phase as ProjectPhase, Project, Shown } from "../../gen/app__maintainer.ts";
import { type Health, type Watch, enabled as enabledCi } from "../../gen/app__maintainer__ci.ts";
import { Machine as IssueMachine } from "../../gen/app__maintainer__issue.effect.vibe";
import { type Issue, type Stage as IssueStage, enabled as enabledIssue } from "../../gen/app__maintainer__issue.ts";
import { Machine as PrMachine } from "../../gen/app__maintainer__pr.effect.vibe";
import { type Ci, type Pr, type Stage, type Why, enabled as enabledPr, maxAttempts, mayTouchGuarded } from "../../gen/app__maintainer__pr.ts";
import { Machine as TraceMachine } from "../../gen/app__traces.effect.vibe";
import { useMachine as useSlop } from "../../gen/app__slop.react.ts";
import { type Slop, enabled as enabledSlop, mayWrite } from "../../gen/app__slop.ts";
import { type Trace, enabled as enabledTrace, onThisMac, waitsForSignIn } from "../../gen/app__traces.ts";
import { cycleProviders, providers } from "../accounts.vibe";
import { confines } from "../agent.vibe";
import type { AccountEntry, BranchCi, BranchStatus, FundedEntry, IssueEntry, ItemEntry, Pairing, ProjectEntry, ProposedPull, Provider, PullEntry, TraceEntry } from "../world.ts";
import type { Tone } from "./bits.tsx";
import { type VendorSignInSnapshot, createIncrementalStore, issueShown, money, providerNames, pullCloseReasons, pullStageMeta, resetting, useDirectory, useSloperator } from "./here.ts";

export type Standing = { tone: Tone; label: string };

export const shownAs: Record<Shown, Standing> = {
  ShownStopped: { tone: "Idle", label: "Stopped" },
  ShownWatching: { tone: "Ok", label: "Watching" },
  ShownWorking: { tone: "Live", label: "Working" },
  ShownHeld: { tone: "Warn", label: "Held" },
  ShownStalled: { tone: "Bad", label: "Stalled" },
};

export const checks: Record<Ci, Standing> = {
  NoChecks: { tone: "Idle", label: "No checks" },
  Pending: { tone: "Live", label: "CI running" },
  Passing: { tone: "Ok", label: "CI passing" },
  Failing: { tone: "Bad", label: "CI failing" },
};

export const whys: Record<Why, string> = {
  NoReason: "",
  OutOfAttempts: "Out of tries",
  Refused: "Refused",
  Guarded: "Changes guarded files",
  NeedsABox: "Outside code needs a box",
  MergeRefused: "GitHub refused the merge",
  NoVerdict: "No verdict",
  CannotPush: "Fix not pushed",
  AuthorOnly: "Needs an author-only change",
};

export const healths: Record<Health, Standing> = {
  Green: { tone: "Ok", label: "green" },
  Red: { tone: "Bad", label: "red" },
  Fixing: { tone: "Live", label: "fixing" },
  Proposed: { tone: "Warn", label: "fix proposed" },
  GaveUp: { tone: "Bad", label: "gave up" },
};

export const branchStatuses: Record<BranchCi, Standing> = {
  Checking: { tone: "Idle", label: "checking…" },
  NotFound: { tone: "Warn", label: "not found" },
  Pending: { tone: "Live", label: "running" },
  NoChecks: { tone: "Idle", label: "no checks" },
  Passing: { tone: "Ok", label: "green" },
  Failing: { tone: "Bad", label: "failing" },
};

export const models: Record<Provider, readonly string[]> = {
  Claude: ["opus", "sonnet", "haiku", "fable", "opus[1m]", "sonnet[1m]"],
  ChatGPT: ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-5.4", "gpt-5.3-codex"],
  Grok: ["grok-4.7", "grok-code"],
  Antigravity: ["gemini-4-neon-high", "gemini-4-carbon-high", "gemini-4-hydrogen-high", "gemini-4-neon-medium"],
};

export const guardedPolicies: readonly GuardedPolicy[] = ["GuardedNone", "GuardedInsiders", "GuardedAll"];

export const guardedPolicyLabels: Record<GuardedPolicy, string> = {
  GuardedNone: "Ask me (none)",
  GuardedInsiders: "Auto-fix & merge insiders",
  GuardedAll: "Auto-fix & merge all",
};

export const handlingModes: readonly HandlingMode[] = ["FixAndMerge", "LeaveReview"];

export const handlingModeLabels: Record<HandlingMode, string> = {
  FixAndMerge: "Fix & merge automatically",
  LeaveReview: "Leave review for author, then merge",
};

export const handlingModeShort: Record<HandlingMode, string> = {
  FixAndMerge: "fix & merge",
  LeaveReview: "leave review",
};

export const cycleOptions: readonly { readonly value: CycleScope; readonly label: string; readonly tip: string }[] = [
  { value: "CycleAccount", label: "Account", tip: "Stay on the selected account only" },
  { value: "CycleProvider", label: "Provider", tip: "Cycle active accounts from this provider" },
  { value: "CycleAll", label: "All", tip: "Cycle active accounts across Claude, ChatGPT, Antigravity and Grok" },
];

export const cycleShort: Record<CycleScope, string> = {
  CycleAccount: "account",
  CycleProvider: "provider",
  CycleAll: "all",
};

export function isWorkingStage(stage: Stage | undefined): boolean {
  return stage === "Reviewing" || stage === "Fixing" || stage === "Merging";
}

export function isMergedStage(stage: Stage | undefined): boolean {
  return stage === "Merged" || stage === "MergedExternally";
}

export function isOpenPullStage(stage: Stage | undefined): boolean {
  return stage !== undefined && stage !== "Unseen" && !isMergedStage(stage) && stage !== "Closed";
}

export function handedWhy(state: Pr, project: Project, boxed: boolean): string {
  if (state.why !== "NeedsABox") return whys[state.why];
  if (!mayTouchGuarded(state.guarded, state.outside, project.guardedPolicy)) return whys.Guarded;
  return boxed && !confines[project.provider] ? `${providerNames[project.provider]} cannot be held to a box` : whys.NeedsABox;
}

export function inProgressRank(stage: Stage | undefined): number {
  if (stage === "NeedsPerson") return 0;
  if (isWorkingStage(stage)) return 1;
  if (stage === "Approved") return 2;
  if (stage === "WaitingForAuthor") return 3;
  return 4;
}

export function issueRank(stage: IssueStage | undefined): number {
  if (stage === "NeedsPerson") return 0;
  if (stage === "Fixing" || stage === "Triaging") return 1;
  if (stage === "Found") return 2;
  if (stage === "Proposed") return 3;
  if (stage === "Skipped") return 4;
  return 5;
}

export function usePullStages(id: string, pulls: readonly PullEntry[]): ReadonlyMap<number, Stage> {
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

export function useIssueStages(id: string, issues: readonly IssueEntry[]): ReadonlyMap<number, IssueStage> {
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

export const orgPolicyUrl = /https:\/\/github\.com\/organizations\/[A-Za-z0-9-]+\/settings\/oauth_application_policy/;

export function branchStanding(health: Health | undefined, watching: boolean, ci: BranchCi): { readonly tone: Tone; readonly label: string; readonly tip: string } {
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

export const kinds: readonly { kind: ItemEntry["kind"]; label: string }[] = [
  { kind: "Gap", label: "Gaps" },
  { kind: "Issue", label: "Issues" },
  { kind: "Review", label: "Reviews" },
  { kind: "Proof", label: "Proof" },
];

export const staged: Record<ItemStage, { tone: Tone; label: string }> = {
  Unseen: { tone: "Idle", label: "Not looked at" },
  Found: { tone: "Idle", label: "To do" },
  Skipped: { tone: "Idle", label: "Skipped: someone has it" },
  Working: { tone: "Live", label: "Working" },
  Submitted: { tone: "Warn", label: "Submitted" },
  Done: { tone: "Ok", label: "Done" },
  Dropped: { tone: "Bad", label: "Dropped: no proof" },
};

export type TraceStanding = "Recording" | "Sending" | "Stored" | "StoredOnly" | "Refused" | "Withheld" | "Waiting" | "Queued" | "Here";

export const traceStorageTip = "Automatically upload cleaned traces for new PRs to slop.cash. Storage is private and permanent. Sign-in may open in your browser.";

export const traceShown: Record<TraceStanding, { tone: Tone; label: string }> = {
  Recording: { tone: "Live", label: "Recording" },
  Sending: { tone: "Live", label: "Storing in slop.cash" },
  Stored: { tone: "Ok", label: "Stored in slop.cash · permanent" },
  StoredOnly: { tone: "Ok", label: "Stored in slop.cash · permanent · removed from this computer" },
  Refused: { tone: "Bad", label: "Refused by slop.cash" },
  Withheld: { tone: "Idle", label: "Withheld" },
  Waiting: { tone: "Warn", label: "Waiting for your approval on slop.cash" },
  Queued: { tone: "Live", label: "Queued for upload to slop.cash" },
  Here: { tone: "Idle", label: "Stays on this computer" },
};

export function useTraceConsent() {
  const { world } = useSloperator();
  const queue = useQueue(world.queue).state;
  const slop = useSlop(world.slop).state;
  const enabled = useDirectory((directory) => directory.contributor.traces);
  const granted = useDirectory((directory) => slop !== undefined && mayWrite(slop, directory.at));
  return { sharing: enabled && queue?.traces === true, granted };
}

export function traceStanding(state: Trace, entry: TraceEntry, granted = false): TraceStanding {
  if (state.sending) return "Sending";
  if (state.stage === "Stored") return state.discarded ? "StoredOnly" : "Stored";
  if (state.stage === "Refused" || state.stage === "Recording") return state.stage;
  if (!state.share) return "Withheld";
  if (entry.kind !== "Contributor" || !waitsForSignIn(state)) return "Here";
  return granted ? "Queued" : "Waiting";
}

export function traceSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kilobytes = (bytes / 1024).toFixed(1);
  return Number(kilobytes) < 1024 ? `${kilobytes} kB` : `${(bytes / 1_048_576).toFixed(1)} MB`;
}

export function traceAge(seconds: number): string {
  const past = Math.max(0, seconds);
  return past < 60 ? "now" : past < 3600 ? `${Math.floor(past / 60)} min` : past < 86_400 ? `${Math.floor(past / 3600)} h` : `${Math.floor(past / 86_400)} d`;
}

export const traceRef = (entry: TraceEntry): string => (entry.pull > 0 ? `${entry.project} #${entry.pull}` : entry.project);

export function useWaitingTraces(traces: readonly TraceEntry[]): number {
  const { world } = useSloperator();
  const [store] = useState(() => createIncrementalStore<string, boolean>());
  useSyncExternalStore(store.subscribeLifecycle, store.lifecycleSnapshot, store.lifecycleSnapshot);
  const { sharing, granted } = useTraceConsent();
  const idsKey = sharing && !granted ? traces.filter((entry) => entry.kind === "Contributor").map((entry) => entry.id).join("\0") : "";
  const subscribe = useCallback((notify: () => void) => store.subscribe(notify, () => {
    const ids = idsKey === "" ? [] : idsKey.split("\0");
    store.sync(
      "traces",
      ids.map((id) => ({ id, key: id })),
      (id) => {
        const runtime = world.trace(id);
        if (runtime.cachedContext === undefined) return undefined;
        const now = runtime.runSyncExit(Effect.flatMap(TraceMachine, (machine) => machine.get()));
        return Exit.isSuccess(now) ? !now.value.sending && waitsForSignIn(now.value) : undefined;
      },
      (id, onValue) => world.trace(id).runFork(
        Effect.gen(function* () {
          const machine = yield* TraceMachine;
          yield* Stream.runForEach(machine.changes, (state) => Effect.sync(() => { onValue(!state.sending && waitsForSignIn(state)); }));
        }),
      ),
    );
  }), [store, world, idsKey]);
  const getSnapshot = useCallback(() => store.snapshot("traces"), [store]);
  const waiting = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  let total = 0;
  for (const isWaiting of waiting.values()) if (isWaiting) total += 1;
  return total;
}

export const shownOf = (item: Item): { tone: Tone; label: string } => (droppedAsRefused(item) ? { tone: "Bad", label: "Dropped: GitHub refused it" } : item.stage === "Working" && item.refusals > 0 ? { tone: "Warn", label: "Submission refused: trying again" } : staged[item.stage]);

export const pullOf = (entry: ItemEntry): number => (entry.kind === "Proof" ? entry.number : Number(/\/pull\/(\d+)$/.exec(entry.result)?.[1] ?? 0));

export const sizes: readonly Size[] = ["Small", "Standard", "Large", "XLarge"];

export const hourly = (size: Size) => `$${(milliDollarsPerHourOf(size) / 1000).toFixed(3)}/h`;

export const boxPhases: Record<Phase, { tone: Tone; label: string }> = {
  NoBox: { tone: "Idle", label: "Stopped" },
  Starting: { tone: "Live", label: "Starting" },
  Idle: { tone: "Ok", label: "Idle" },
  Busy: { tone: "Live", label: "Busy" },
  Stopping: { tone: "Warn", label: "Stopping" },
};

export function nextReset(state: Account, at: number): string {
  const resets: number[] = [];
  if (state.session >= full && state.sessionReset > at) resets.push(state.sessionReset);
  if (state.long >= full && state.longReset > at) resets.push(state.longReset);
  if (resets.length === 0) return "";
  return resetting(full, Math.max(...resets), at);
}

export function providerFromSigningId(signingId: string, accounts: readonly AccountEntry[]): Provider | undefined {
  if (signingId === "") return undefined;
  const known = accounts.find((entry) => entry.id === signingId);
  if (known) return known.provider;
  const lower = signingId.toLowerCase();
  return providers.find((provider) => lower.startsWith(`${provider.toLowerCase()}-`));
}

export function useProjectPhases(ids: readonly string[]): ReadonlyMap<string, ProjectPhase> {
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

export const failures: Record<string, string> = {
  NoGitHub: "No GitHub account is signed in",
  CannotConfine: "This subscription cannot be kept inside a container, so outside code was not run",
  Missing: "A command-line tool this needs is not installed",
  TimedOut: "It took too long and was stopped",
  Offline: "The network is unreachable",
  Unexpected: "Something went wrong inside Sloperator",
  Rejected: "Not possible right now",
  HostFailed: "This computer could not do that",
  SignInFailed: "Sign-in did not finish",
  GitHubRefused: "GitHub refused",
  NoSuchAccount: "That account is gone",
  AccountBusy: "That account is currently running a job",
  NoBox: "No box could be started",
  BoatRefused: "boat.dev refused",
  GitFailed: "git refused",
  Unreadable: "GitHub answered something unreadable",
  NoSuchProject: "That project is gone",
  NotInstalled: "That CLI is not installed",
  NoAccount: "No account signed in",
  OutOfUsage: "Every account is out of usage",
  AgentFailed: "The agent stopped",
  SlopSignInFailed: "slop.cash approval did not finish",
  SlopRefused: "slop.cash refused",
  NotSignedIn: "Approve on slop.cash first",
  NoSuchTrace: "That trace is gone",
  StaysOnThisMac: "That trace stays on this computer",
  NotWaiting: "That trace is not waiting",
  Held: "Held right now",
  NotAnEvent: "That action could not be read",
  NotAState: "Stored state could not be read",
  Slow: "That step took too long and was stopped",
  ModelUnavailable: "That model is not offered by this plan",
};

export const isOAuthRefusal = (text: string): boolean => /OAuth|oauth_application_policy/i.test(text);
export const orgPolicyLink = (text: string): string => orgPolicyUrl.exec(text)?.[0] ?? "";

export interface PullView {
  readonly done: boolean;
  readonly refusalWhy: string;
  readonly oauthRefusal: boolean;
  readonly closedNote: string;
  readonly handedReason: string;
  readonly reviewNote: string;
  readonly guardedBlocked: boolean;
  readonly autoRetryScheduled: boolean;
  readonly hasDetails: boolean;
  readonly meta: string;
  readonly canRetry: boolean;
  readonly retryLabel: string;
  readonly canClose: boolean;
}

export function pullView(pull: PullEntry, state: Pr, project: Project, boxed: boolean): PullView {
  const done = isMergedStage(state.stage) || state.stage === "Closed";
  const guardedTag = state.guarded
    ? pull.guardedFiles.length > 0
      ? `guarded (${pull.guardedFiles.slice(0, 2).join(", ")}${pull.guardedFiles.length > 2 ? ` +${pull.guardedFiles.length - 2}` : ""})`
      : "guarded"
    : "";
  const refusalWhy = state.stage === "NeedsPerson" && (state.why === "CannotPush" || state.why === "MergeRefused")
    ? (pull.refusal || (state.why === "MergeRefused" ? pull.said : ""))
    : "";
  const closedNote = state.stage === "Closed" ? pullCloseReasons[state.closedBy] : "";
  const handedReason = handedWhy(state, project, boxed);
  const showReviewNote = state.stage === "NeedsPerson" || state.stage === "WaitingForAuthor" || state.stage === "Fixing" || state.stage === "Closed";
  const reviewNote = showReviewNote && refusalWhy === "" ? pull.said : "";
  const guardedBlocked = state.stage === "NeedsPerson" && state.why === "Guarded" && !mayTouchGuarded(state.guarded, state.outside, project.guardedPolicy);
  return {
    done,
    refusalWhy,
    oauthRefusal: isOAuthRefusal(refusalWhy),
    closedNote,
    handedReason,
    reviewNote,
    guardedBlocked,
    autoRetryScheduled: state.stage === "NeedsPerson" && state.why === "OutOfAttempts" && state.attempts < maxAttempts,
    hasDetails: pull.said !== "" || pull.refusal !== "" || pull.guardedFiles.length > 0 || state.changesRequested || closedNote !== "" || state.why !== "NoReason",
    meta: [pull.author, state.outside ? "outside" : "", guardedTag, closedNote, handedReason, reviewNote].filter((part) => part !== "").join(" · "),
    canRetry: enabledPr(state, { type: "retry" }) && !guardedBlocked,
    retryLabel: state.stage === "WaitingForAuthor" ? "Re-review" : "Retry",
    canClose: state.stage === "NeedsPerson" && enabledPr(state, { type: "close" }),
  };
}

export interface IssueView {
  readonly tone: Tone;
  readonly label: string;
  readonly tip: string;
  readonly done: boolean;
  readonly meta: string;
  readonly canRetry: boolean;
  readonly pullNumber: number;
}

export function issueView(issue: IssueEntry, state: Issue): IssueView {
  const shownInfo = issueShown(state);
  return {
    ...shownInfo,
    done: state.stage === "Closed" || state.stage === "Skipped",
    meta: [issue.author, issue.said].filter((part) => part !== "").join(" · "),
    canRetry: enabledIssue(state, { type: "retry" }),
    pullNumber: state.stage === "Proposed" ? state.pullNumber : 0,
  };
}

export interface BranchFacts {
  readonly watch: Watch | undefined;
  readonly status: BranchStatus | undefined;
  readonly sha: string;
  readonly refusal: string | undefined;
  readonly proposedPull: ProposedPull | undefined;
  readonly proposedStage: Stage | undefined;
  readonly watchingActive: boolean;
}

export interface BranchView {
  readonly tone: Tone;
  readonly label: string;
  readonly tip: string;
  readonly shortSha: string;
  readonly runUrl: string;
  readonly hasRefusal: boolean;
  readonly oauthRefusal: boolean;
  readonly showRetry: boolean;
  readonly proposedStageMeta: { readonly tone: Tone; readonly label: string } | undefined;
}

export function branchView({ watch, status, sha, refusal, proposedPull, proposedStage, watchingActive }: BranchFacts): BranchView {
  const standing = branchStanding(watch?.health, watch?.watching ?? false, status?.ci ?? "Checking");
  const hasRefusal = refusal !== undefined && refusal !== "";
  const canRetryProposed = watch?.health === "Proposed" && proposedPull !== undefined && (proposedStage === "NeedsPerson" || proposedStage === "Closed");
  return {
    ...standing,
    shortSha: (status?.sha || sha).slice(0, 7),
    runUrl: status?.url ?? "",
    hasRefusal,
    oauthRefusal: hasRefusal && isOAuthRefusal(refusal),
    showRetry: watchingActive && watch !== undefined && (watch.health === "GaveUp" || canRetryProposed) && enabledCi(watch, { type: "retry" }),
    proposedStageMeta: proposedStage !== undefined && proposedStage !== "Unseen" ? pullStageMeta[proposedStage] : undefined,
  };
}

export const suggestsBase = (branches: readonly string[], base: string): boolean => !branches.includes(base);

export function branchesToWatch(typed: string, branches: readonly string[], base: string): string[] {
  const input = typed.trim();
  return (input !== "" ? input.split(",") : suggestsBase(branches, base) ? [base] : [])
    .map((part) => part.trim())
    .filter((part, index, list) => part !== "" && !branches.includes(part) && list.indexOf(part) === index);
}

export interface ProjectTabs {
  readonly inProgress: readonly PullEntry[];
  readonly merged: readonly PullEntry[];
  readonly closed: readonly PullEntry[];
  readonly issues: readonly IssueEntry[];
  readonly needsYou: number;
  readonly issuesNeedYou: number;
}

export function projectTabs(entry: ProjectEntry, pullStages: ReadonlyMap<number, Stage>, issueStages: ReadonlyMap<number, IssueStage>): ProjectTabs {
  const visiblePulls = entry.pulls.filter((pull) => {
    const stage = pullStages.get(pull.number);
    return stage !== undefined && stage !== "Unseen";
  });
  const inProgress = visiblePulls
    .filter((pull) => isOpenPullStage(pullStages.get(pull.number)))
    .toSorted((one, other) => inProgressRank(pullStages.get(one.number)) - inProgressRank(pullStages.get(other.number)) || one.number - other.number);
  const issues = (entry.issues ?? [])
    .filter((issue) => {
      const stage = issueStages.get(issue.number);
      return stage !== undefined && stage !== "Unseen";
    })
    .toSorted((one, other) => issueRank(issueStages.get(one.number)) - issueRank(issueStages.get(other.number)) || one.number - other.number);
  return {
    inProgress,
    merged: visiblePulls.filter((pull) => isMergedStage(pullStages.get(pull.number))).toSorted((one, other) => other.number - one.number),
    closed: visiblePulls.filter((pull) => pullStages.get(pull.number) === "Closed").toSorted((one, other) => other.number - one.number),
    issues,
    needsYou: inProgress.filter((pull) => pullStages.get(pull.number) === "NeedsPerson").length,
    issuesNeedYou: issues.filter((issue) => issueStages.get(issue.number) === "NeedsPerson").length,
  };
}

export interface VendorSigning {
  readonly hasPairing: boolean;
  readonly busy: boolean;
  readonly provider: Provider | undefined;
  readonly againLabel: string | undefined;
  readonly browserHere: (provider: Provider) => boolean;
}

export function vendorSigning(accounts: readonly AccountEntry[], signingId: string, pairing: Pairing, signIn: VendorSignInSnapshot): VendorSigning {
  const hasPairing = signingId !== "" || pairing.url !== "" || pairing.code !== "";
  const provider = signIn.busy ? signIn.provider : providerFromSigningId(signingId, accounts) ?? signIn.provider;
  return {
    hasPairing,
    busy: signIn.busy || hasPairing,
    provider,
    againLabel: signIn.againLabel ?? (signingId !== "" ? accounts.find((entry) => entry.id === signingId)?.label : undefined),
    browserHere: (each) => provider === each && ((signIn.busy && signIn.mode === "browser") || hasPairing),
  };
}

export const poolShown = (project: FundedEntry): string => (project.pool > 0 ? money(project.pool) : project.shown || "no price");
export const feeAsked = "Submission fee asked — pay it on slop.cash yourself if you want this pull request counted. Sloperator never pays.";

export function accountStanding(state: Account, active: boolean): { readonly tone: Tone; readonly label: string } {
  if (state.login === "Lapsed") return { tone: "Bad", label: "Sign-in lapsed" };
  if (!room(state)) return { tone: "Warn", label: "Ran out" };
  return active ? { tone: "Ok", label: "Active" } : { tone: "Idle", label: "Ready" };
}

export const traceChips: Record<TraceStanding, string> = {
  Recording: "Recording",
  Sending: "Storing",
  Stored: "Stored",
  StoredOnly: "Stored",
  Refused: "Refused",
  Withheld: "Withheld",
  Waiting: "Waiting",
  Queued: "Queued",
  Here: "Local",
};

export interface ProjectCounts {
  readonly openCount: number;
  readonly workingCount: number;
  readonly approvedCount: number;
  readonly waitingCount: number;
  readonly countsSummary: string;
}

export function projectCounts(pulls: readonly PullEntry[], pullStages: ReadonlyMap<number, Stage>): ProjectCounts {
  let openCount = 0;
  let workingCount = 0;
  let approvedCount = 0;
  let waitingCount = 0;
  for (const pull of pulls) {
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
  return { openCount, workingCount, approvedCount, waitingCount, countsSummary };
}

export const counted = (count: number, one: string, many: string = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

export const settingsOpenAtFirst = (project: Project): boolean => project.phase === "Stopped" || project.model === "";

export const watchingCi = (project: Project): boolean => project.phase !== "Stopped" && project.fixCi;

export const showsBranches = (project: Project): boolean => project.fixCi || project.branches.length > 0;

export const containerOffered = (project: Project, allowed: boolean, boatOffered: boolean): boolean => allowed && (boatOffered || project.inBox);

export const changesRequestedOnGitHub = (state: Pr): boolean => state.stage === "Approved" && state.changesRequested;

export const placementHere = (inBox: boolean): string => (inBox ? "on this computer (boat.dev signed out)" : "on this computer");

export function startProviders(saved: Provider, chosen: Provider, accounts: readonly AccountEntry[]): readonly Provider[] {
  const offered = cycleProviders.filter((each) => each === saved || each === chosen || accounts.some((entry) => entry.provider === each));
  return offered.length > 0 ? offered : cycleProviders;
}

export interface TraceChoices {
  readonly standing: TraceStanding;
  readonly open: boolean;
  readonly withhold: boolean;
  readonly share: boolean;
  readonly remove: boolean;
  readonly why: string;
  readonly subtitle: string;
}

export function traceChoices(state: Trace, entry: TraceEntry, consent: ReturnType<typeof useTraceConsent>): TraceChoices {
  const now = traceStanding(state, entry, consent.granted);
  const contributing = entry.kind === "Contributor" && (state.linked || state.stage === "Recording");
  const why = now === "Refused" || now === "Withheld" ? entry.why : "";
  return {
    standing: now,
    open: onThisMac(state),
    withhold: contributing && enabledTrace(state, { type: "withhold" }),
    share: consent.sharing && contributing && enabledTrace(state, { type: "shareAgain" }),
    remove: enabledTrace(state, { type: "discard" }),
    why,
    subtitle: why === "" ? traceShown[now].label : `${traceShown[now].label} · ${why}`,
  };
}

export const showsSession = (provider: Provider, state: Account): boolean => hasSession(provider) && (state.session >= 0 || (state.long < 0 && provider !== "ChatGPT"));

export function projectsBusy(phases: ReadonlyMap<string, ProjectPhase>): { readonly working: number; readonly held: number } {
  const all = [...phases.values()];
  return { working: all.filter((phase) => phase === "Working").length, held: all.filter((phase) => phase === "Held").length };
}

export interface SlopApproval {
  readonly granted: boolean;
  readonly asking: boolean;
  readonly offered: boolean;
  readonly allowed: boolean;
  readonly waitingLabel: string;
}

export function slopApproval(state: Slop, at: number, waitingCount: number): SlopApproval {
  const granted = mayWrite(state, at);
  const asking = state.link === "Asking";
  return {
    granted,
    asking,
    offered: !granted && !asking && waitingCount > 0,
    allowed: enabledSlop(state, { type: "ask" }) || enabledSlop(state, { type: "expire", at }),
    waitingLabel: counted(waitingCount, "trace") + " waiting for upload",
  };
}
