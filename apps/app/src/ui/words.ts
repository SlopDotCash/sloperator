import { Effect, Exit, Stream } from "effect";
import { useCallback, useState, useSyncExternalStore } from "react";
import { type Account, full, room } from "../../gen/app__accounts.ts";
import { type Size, milliDollarsPerHourOf } from "../../gen/app__boat.ts";
import type { Phase as BoxPhase } from "../../gen/app__boat__box.ts";
import { type Item, type Stage as ItemStage, droppedAsRefused } from "../../gen/app__contributor__item.ts";
import { Machine as ProjectMachine } from "../../gen/app__maintainer.effect.vibe";
import type { GuardedPolicy, HandlingMode, Phase as ProjectPhase, Project, Shown } from "../../gen/app__maintainer.ts";
import { type Health, type Watch, enabled as enabledCi } from "../../gen/app__maintainer__ci.ts";
import { Machine as PrMachine } from "../../gen/app__maintainer__pr.effect.vibe";
import { type Ci, type CloseReason, type Pr, type Stage, type Why, enabled as enabledPr, maxAttempts as maxPrAttempts, mayTouchGuarded } from "../../gen/app__maintainer__pr.ts";
import { Machine as TraceMachine } from "../../gen/app__traces.effect.vibe";
import { type Trace, waitsForSignIn } from "../../gen/app__traces.ts";
import { confines } from "../agent.vibe";
import { providers } from "../accounts.vibe";
import type { AccountEntry, BranchCi, FundedEntry, BranchStatus, ItemEntry, Pairing, ProposedPull, Provider, PullEntry, TraceEntry } from "../world.ts";
import type { Tone } from "./bits.tsx";
import { type VendorSignInSnapshot, createIncrementalStore, money, providerNames, resetting, useSloperator } from "./here.ts";

export type Standing = { tone: Tone; label: string };

export const shownAs: Record<Shown, Standing> = {
  ShownStopped: { tone: "Idle", label: "Stopped" },
  ShownWatching: { tone: "Ok", label: "Watching" },
  ShownWorking: { tone: "Live", label: "Working" },
  ShownHeld: { tone: "Warn", label: "Held" },
  ShownStalled: { tone: "Bad", label: "Stalled" },
};
export const stages: Record<Stage, Standing> = {
  Unseen: { tone: "Idle", label: "Not seen" },
  Found: { tone: "Idle", label: "Found" },
  Reviewing: { tone: "Live", label: "Reviewing" },
  Fixing: { tone: "Live", label: "Fixing" },
  WaitingForAuthor: { tone: "Info", label: "Waiting for author" },
  Approved: { tone: "Ok", label: "Approved" },
  Merging: { tone: "Live", label: "Merging" },
  Merged: { tone: "Ok", label: "Merged" },
  NeedsPerson: { tone: "Warn", label: "Needs you" },
  Closed: { tone: "Idle", label: "Closed" },
};
export const checks: Record<Ci, Standing> = {
  NoChecks: { tone: "Idle", label: "No checks" },
  Pending: { tone: "Live", label: "CI running" },
  Passing: { tone: "Ok", label: "CI passing" },
  Failing: { tone: "Bad", label: "CI failing" },
};
export const whys: Record<Why, string> = { NoReason: "", OutOfAttempts: "Out of tries", Refused: "Refused", Guarded: "Changes guarded files", NeedsABox: "Outside code needs a box", MergeRefused: "GitHub refused the merge", NoVerdict: "No verdict", CannotPush: "Fix not pushed" };
export const closeReasons: Record<CloseReason, string> = {
  NotClosedByReview: "",
  Duplicate: "Closed as duplicate",
  Superseded: "Closed as superseded",
  Useless: "Closed as useless",
  Adversarial: "Closed as adversarial",
  OffScope: "Closed as off-scope",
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

export function isWorkingStage(stage: Stage | undefined): boolean {
  return stage === "Reviewing" || stage === "Fixing" || stage === "Merging";
}

export function handedWhy(state: Pr, project: Project, boxed: boolean): string {
  if (state.why !== "NeedsABox") return whys[state.why];
  if (!mayTouchGuarded(state.guarded, state.outside, project.guardedPolicy)) return whys.Guarded;
  return boxed && !confines[project.provider] ? `${providerNames[project.provider]} cannot be held to a box` : whys.NeedsABox;
}

export function isFinishedStage(stage: Stage | undefined): boolean {
  return stage === "Merged" || stage === "Closed";
}

export function stageRank(stage: Stage | undefined): number {
  if (stage === "NeedsPerson") return 0;
  if (isFinishedStage(stage)) return 2;
  return 1;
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


export const orgPolicyUrl = /https:\/\/github\.com\/organizations\/[A-Za-z0-9-]+\/settings\/oauth_application_policy/;

export const sizes: readonly Size[] = ["Small", "Standard", "Large", "XLarge"];
export const hourly = (size: Size) => `$${(milliDollarsPerHourOf(size) / 1000).toFixed(3)}/h`;

export const boxPhases: Record<BoxPhase, { tone: Tone; label: string }> = {
  NoBox: { tone: "Idle", label: "Stopped" },
  Starting: { tone: "Live", label: "Starting" },
  Idle: { tone: "Ok", label: "Idle" },
  Busy: { tone: "Live", label: "Busy" },
  Stopping: { tone: "Warn", label: "Stopping" },
};

export function standing(state: Account, active: boolean): { tone: Tone; label: string } {
  if (state.login === "Lapsed") return { tone: "Bad", label: "Sign-in lapsed" };
  if (!room(state)) return { tone: "Warn", label: "Ran out" };
  return active ? { tone: "Ok", label: "Active" } : { tone: "Idle", label: "Ready" };
}

export function nextReset(state: Account, at: number): string {
  const resets: number[] = [];
  if (state.session >= full && state.sessionReset > at) resets.push(state.sessionReset);
  if (state.long >= full && state.longReset > at) resets.push(state.longReset);
  if (resets.length === 0) return "";
  return resetting(full, Math.max(...resets), at);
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

export type TraceStanding = "Recording" | "Sending" | "Stored" | "StoredOnly" | "Refused" | "Withheld" | "Waiting" | "Here";

export const traceShown: Record<TraceStanding, { tone: Tone; chip: string; label: string }> = {
  Recording: { tone: "Live", chip: "Recording", label: "Recording" },
  Sending: { tone: "Live", chip: "Storing", label: "Storing in slop.cash" },
  Stored: { tone: "Ok", chip: "Stored", label: "Stored in slop.cash · permanent" },
  StoredOnly: { tone: "Ok", chip: "Stored", label: "Stored in slop.cash · permanent · removed from this computer" },
  Refused: { tone: "Bad", chip: "Refused", label: "Refused by slop.cash" },
  Withheld: { tone: "Idle", chip: "Withheld", label: "Withheld" },
  Waiting: { tone: "Warn", chip: "Waiting", label: "Waiting for your approval on slop.cash" },
  Here: { tone: "Idle", chip: "Local", label: "Stays on this computer" },
};

export function traceStanding(state: Trace, entry: TraceEntry): TraceStanding {
  if (state.sending) return "Sending";
  if (state.stage === "Stored") return state.discarded ? "StoredOnly" : "Stored";
  if (state.stage === "Refused" || state.stage === "Recording") return state.stage;
  if (!state.share) return "Withheld";
  return entry.kind === "Contributor" && waitsForSignIn(state) ? "Waiting" : "Here";
}

export function traceSize(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : bytes < 1_048_576 ? `${(bytes / 1024).toFixed(1)} kB` : `${(bytes / 1_048_576).toFixed(1)} MB`;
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
  const idsKey = traces.filter((entry) => entry.kind === "Contributor").map((entry) => entry.id).join("\0");
  const subscribe = useCallback((notify: () => void) => store.subscribe(notify, () => {
    const ids = idsKey === "" ? [] : idsKey.split("\0");
    store.sync(
      "traces",
      ids.map((id) => ({ id, key: id })),
      (id) => {
        const runtime = world.trace(id);
        if (runtime.cachedContext === undefined) return undefined;
        const now = runtime.runSyncExit(Effect.flatMap(TraceMachine, (machine) => machine.get()));
        return Exit.isSuccess(now) ? waitsForSignIn(now.value) : undefined;
      },
      (id, onValue) => world.trace(id).runFork(
        Effect.gen(function* () {
          const machine = yield* TraceMachine;
          yield* Stream.runForEach(machine.changes, (state) => Effect.sync(() => { onValue(waitsForSignIn(state)); }));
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
  readonly chipTone: Tone;
  readonly label: string;
  readonly refusalWhy: string;
  readonly oauthRefusal: boolean;
  readonly closedNote: string;
  readonly reviewNote: string;
  readonly guardedBlocked: boolean;
  readonly autoRetryScheduled: boolean;
  readonly hasDetails: boolean;
  readonly meta: string;
  readonly canRetry: boolean;
  readonly retryLabel: string;
}

export function pullView(pull: PullEntry, state: Pr, project: Project, boxed: boolean): PullView {
  const done = state.stage === "Merged" || state.stage === "Closed";
  const { tone, label } = stages[state.stage];
  const guardedTag = state.guarded
    ? pull.guardedFiles.length > 0
      ? `guarded (${pull.guardedFiles.slice(0, 2).join(", ")}${pull.guardedFiles.length > 2 ? ` +${pull.guardedFiles.length - 2}` : ""})`
      : "guarded"
    : "";
  const refusalWhy = state.stage === "NeedsPerson" && (state.why === "CannotPush" || state.why === "MergeRefused")
    ? (pull.refusal || (state.why === "MergeRefused" ? pull.said : ""))
    : "";
  const closedNote = state.stage === "Closed" ? closeReasons[state.closedBy] : "";
  const showReviewNote = state.stage === "NeedsPerson" || state.stage === "WaitingForAuthor" || state.stage === "Fixing" || state.stage === "Closed";
  const reviewNote = showReviewNote && refusalWhy === "" ? pull.said : "";
  const guardedBlocked = state.stage === "NeedsPerson" && state.why === "Guarded" && !mayTouchGuarded(state.guarded, state.outside, project.guardedPolicy);
  const autoRetryScheduled = state.stage === "NeedsPerson" && state.why === "OutOfAttempts" && state.attempts < maxPrAttempts;
  const hasDetails = pull.said !== "" || pull.refusal !== "" || pull.guardedFiles.length > 0 || state.changesRequested || closedNote !== "" || state.why !== "NoReason";
  const meta = [pull.author, state.outside ? "outside" : "", guardedTag, closedNote, handedWhy(state, project, boxed), reviewNote].filter((part) => part !== "").join(" · ");
  return {
    done,
    chipTone: done ? "Idle" : tone,
    label,
    refusalWhy,
    oauthRefusal: isOAuthRefusal(refusalWhy),
    closedNote,
    reviewNote,
    guardedBlocked,
    autoRetryScheduled,
    hasDetails,
    meta,
    canRetry: enabledPr(state, { type: "retry" }) && !guardedBlocked,
    retryLabel: state.stage === "WaitingForAuthor" ? "Re-review" : "Retry",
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
  readonly isNotFound: boolean;
  readonly shortSha: string;
  readonly runUrl: string;
  readonly hasRefusal: boolean;
  readonly oauthRefusal: boolean;
  readonly showRetry: boolean;
  readonly proposedStageMeta: Standing | undefined;
}

export function branchView({ watch, status, sha, refusal, proposedPull, proposedStage, watchingActive }: BranchFacts): BranchView {
  const activeHealth = watch && watch.watching && watch.health !== "Green" ? healths[watch.health] : undefined;
  const { tone, label } = activeHealth ?? branchStatuses[status?.ci ?? "Checking"];
  const hasRefusal = refusal !== undefined && refusal !== "";
  const canRetryProposed = watch?.health === "Proposed" && proposedPull !== undefined && (proposedStage === "NeedsPerson" || proposedStage === "Closed");
  return {
    tone,
    label,
    isNotFound: !activeHealth && status?.ci === "NotFound",
    shortSha: (status?.sha || sha).slice(0, 7),
    runUrl: status?.url ?? "",
    hasRefusal,
    oauthRefusal: hasRefusal && isOAuthRefusal(refusal),
    showRetry: watchingActive && watch !== undefined && (watch.health === "GaveUp" || canRetryProposed) && enabledCi(watch, { type: "retry" }),
    proposedStageMeta: proposedStage !== undefined && proposedStage !== "Unseen" ? stages[proposedStage] : undefined,
  };
}

export const suggestsBase = (branches: readonly string[], base: string): boolean => !branches.includes(base);

export function branchesToWatch(typed: string, branches: readonly string[], base: string): string[] {
  const input = typed.trim();
  return (input !== "" ? input.split(",") : suggestsBase(branches, base) ? [base] : [])
    .map((part) => part.trim())
    .filter((part, index, list) => part !== "" && !branches.includes(part) && list.indexOf(part) === index);
}

export interface VendorSigning {
  readonly hasPairing: boolean;
  readonly busy: boolean;
  readonly provider: Provider | undefined;
  readonly againLabel: string | undefined;
  readonly browserHere: (provider: Provider) => boolean;
}

export function vendorSigning(accounts: readonly AccountEntry[], signingId: string, pairing: Pairing, signIn: VendorSignInSnapshot): VendorSigning {
  const lower = signingId.toLowerCase();
  const fromDirectory = signingId === "" ? undefined : accounts.find((entry) => entry.id === signingId)?.provider ?? providers.find((provider) => lower.startsWith(`${provider.toLowerCase()}-`));
  const hasPairing = signingId !== "" || pairing.url !== "" || pairing.code !== "";
  const provider = signIn.busy ? signIn.provider : fromDirectory ?? signIn.provider;
  return {
    hasPairing,
    busy: signIn.busy || hasPairing,
    provider,
    againLabel: signIn.againLabel ?? (signingId !== "" ? accounts.find((entry) => entry.id === signingId)?.label : undefined),
    browserHere: (each) => provider === each && ((signIn.busy && signIn.mode === "browser") || hasPairing),
  };
}

export const poolShown = (project: FundedEntry): string => (project.pool > 0 ? money(project.pool) : project.shown || "no price");
export const feeAsked = "Pay it on slop.cash yourself if you want this pull request counted. Sloperator never pays.";
