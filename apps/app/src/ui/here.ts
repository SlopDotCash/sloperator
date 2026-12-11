import { Cause, type Effect, Exit, type Fiber, type ManagedRuntime, Option } from "effect";
import { createContext, use, useRef, useState, useSyncExternalStore } from "react";
import { type Hold as ContributorHold, type Queue, shown as shownQueue } from "../../gen/app__contributor.ts";
import { type Hold as MaintainerHold, type Project, shown as shownProject } from "../../gen/app__maintainer.ts";
import type { Issue as MaintainerIssue, SkipReason as IssueSkipReason, Why as IssueWhy } from "../../gen/app__maintainer__issue.ts";
import type { CloseReason as PullCloseReason, Stage as PullStage } from "../../gen/app__maintainer__pr.ts";
import * as Accounts from "../accounts.vibe";
import { type Cli, type InstallResult, type Installed, type World as WorldService, checkCli, clis, installCli, installed } from "../engine.vibe";
import * as GitHub from "../github.vibe";
import type { Host } from "../host.vibe";
import type { AccountEntry, Directory, LogLine, Provider, World } from "../world.ts";
import type { Tone } from "./bits.tsx";

export interface Sloperator {
  readonly world: World;
  readonly engine: ManagedRuntime.ManagedRuntime<WorldService | Host, unknown>;
  readonly simulated: boolean;
}

export type Program<A = unknown> = Effect.Effect<A, unknown, WorldService | Host>;

export const Here = createContext<Sloperator | undefined>(undefined);

export function useSloperator(): Sloperator {
  const here = use(Here);
  if (!here) throw new Error("Sloperator is shown outside its provider");
  return here;
}

function alike(one: unknown, other: unknown): boolean {
  if (Object.is(one, other)) return true;
  if (typeof one !== "object" || typeof other !== "object" || one === null || other === null) return false;
  if (Array.isArray(one) || Array.isArray(other)) {
    if (!Array.isArray(one) || !Array.isArray(other) || one.length !== other.length) return false;
    for (let index = 0; index < one.length; index += 1) {
      if (!Object.is(one[index], other[index])) return false;
    }
    return true;
  }
  const keysOne = Object.keys(one);
  const keysOther = Object.keys(other);
  if (keysOne.length !== keysOther.length) return false;
  for (const key of keysOne) {
    if (!Object.hasOwn(other, key) || !Object.is((one as Record<string, unknown>)[key], (other as Record<string, unknown>)[key])) return false;
  }
  return true;
}

export function useDirectory<T>(select: (directory: Directory) => T): T {
  const { world } = useSloperator();
  const last = useRef<{ readonly value: T } | undefined>(undefined);
  return useSyncExternalStore(world.directory.subscribe, () => {
    const next = select(world.directory.get());
    if (last.current && alike(last.current.value, next)) return last.current.value;
    last.current = { value: next };
    return next;
  });
}

export interface Failure {
  readonly tag: string;
  readonly why: string;
}

const nothingFailed: Failure = { tag: "", why: "" };
const hostReasons: Record<string, string> = { Missing: "Missing", TimedOut: "TimedOut", Offline: "Offline", Stopped: "" };

function parsedMessage(body: string): string {
  try {
    const found: unknown = JSON.parse(body);
    if (typeof found === "object" && found !== null && "message" in found && typeof found.message === "string") return found.message;
  } catch {
    return body.trim();
  }
  return body.trim();
}

export function failureOf(cause: Cause.Cause<unknown>): Failure {
  const failure = Option.getOrUndefined(Cause.findErrorOption(cause));
  if (typeof failure !== "object" || failure === null || !("_tag" in failure) || typeof failure._tag !== "string") return Cause.hasInterruptsOnly(cause) ? nothingFailed : { tag: "Unexpected", why: "" };
  let why = "why" in failure && typeof failure.why === "string" ? failure.why : "";
  if (why === "" && failure._tag === "GitHubRefused") {
    const status = "status" in failure && typeof failure.status === "number" ? failure.status : 0;
    const body = "body" in failure && typeof failure.body === "string" ? failure.body : "";
    why = status > 0 ? GitHub.describeGitHubRefusal(status, body) : parsedMessage(body);
  }
  if (why === "" && failure._tag === "NotInstalled" && "program" in failure && typeof failure.program === "string") {
    why = `${failure.program} is not installed`;
  }
  const reason = failure._tag === "HostFailed" && "reason" in failure && typeof failure.reason === "string" ? hostReasons[failure.reason] : undefined;
  return { tag: reason ?? failure._tag, why };
}

export interface Acting {
  readonly busy: boolean;
  readonly failed: string;
  readonly why: string;
  act<A>(this: void, program: Program<A>): Promise<A | undefined>;
  cancel(this: void): void;
  clear(this: void): void;
}

export function useAct(): Acting {
  const { engine } = useSloperator();
  const [busy, setBusy] = useState(0);
  const [failed, setFailed] = useState(nothingFailed);
  const [running] = useState(() => new Set<Fiber.Fiber<unknown, unknown>>());
  const latest = useRef(0);
  return {
    busy: busy > 0,
    failed: failed.tag,
    why: failed.why,
    act: async <A,>(program: Program<A>) => {
      const turn = ++latest.current;
      setBusy((count) => count + 1);
      const fiber = engine.runFork(program);
      running.add(fiber);
      const exit = await new Promise<Exit.Exit<A, unknown>>((done) => { fiber.addObserver(done); });
      running.delete(fiber);
      setBusy((count) => count - 1);
      if (turn === latest.current) setFailed(Exit.isFailure(exit) ? failureOf(exit.cause) : nothingFailed);
      return Exit.isSuccess(exit) ? exit.value : undefined;
    },
    cancel: () => {
      for (const fiber of running) fiber.interruptUnsafe();
    },
    clear: () => {
      latest.current += 1;
      setFailed(nothingFailed);
    },
  };
}

export const appVersion = "0.1.8";
export const releases = "https://github.com/SlopDotCash/sloperator/releases";
export const dmgDownload = "https://github.com/SlopDotCash/sloperator/releases/latest/download/Sloperator.dmg";
export const archDownload = `${releases}/download/v${appVersion}/Sloperator-x86_64.pkg.tar.zst`;
export const debDownload = `${releases}/download/v${appVersion}/Sloperator-amd64.deb`;
export const repoUrl = "https://github.com/SlopDotCash/sloperator";
export const slopCashUrl = "https://slop.cash";

export const providerNames: Record<Provider, string> = {
  Claude: "Claude",
  ChatGPT: "ChatGPT",
  Grok: "Grok Build",
  Antigravity: "Antigravity",
};

export const pullStageMeta: Record<PullStage, { readonly tone: Tone; readonly label: string }> = {
  Unseen: { tone: "Idle", label: "Not seen" },
  Found: { tone: "Idle", label: "Found" },
  Reviewing: { tone: "Live", label: "Reviewing" },
  Fixing: { tone: "Live", label: "Fixing" },
  WaitingForAuthor: { tone: "Info", label: "Waiting for author" },
  Approved: { tone: "Ok", label: "Approved" },
  Merging: { tone: "Live", label: "Merging" },
  Merged: { tone: "Ok", label: "Merged by Sloperator" },
  MergedExternally: { tone: "Ok", label: "Merged on GitHub" },
  NeedsPerson: { tone: "Warn", label: "Needs you" },
  Closed: { tone: "Idle", label: "Closed" },
};

export const pullCloseReasons: Record<PullCloseReason, string> = {
  NotClosedByReview: "",
  Duplicate: "Closed as duplicate",
  Superseded: "Closed as superseded",
  Useless: "Closed as useless",
  Adversarial: "Closed as adversarial",
  OffScope: "Closed as off-scope",
  CustomRule: "Closed by custom rule",
};

const issueSkipReasons: Record<IssueSkipReason, string> = {
  NotSkipped: "",
  NotABug: "Not a bug",
  AlreadyHandled: "Already handled",
  OutOfScope: "Out of scope",
};

const issueWhys: Record<IssueWhy, string> = {
  NoReason: "",
  NeedsHuman: "Needs human intervention",
  OutOfAttempts: "Out of fix attempts",
  NoVerdict: "No triage verdict",
  CannotPush: "Fix branch could not be pushed",
  ToolOwnedOnly: "Only touches tool-owned files",
};

export function issueShown(state: MaintainerIssue): { readonly tone: Tone; readonly label: string; readonly tip: string } {
  switch (state.stage) {
    case "Unseen": return { tone: "Idle", label: "Not seen", tip: "Not seen yet" };
    case "Found": return { tone: "Idle", label: "Queued", tip: "Queued for bug triage" };
    case "Triaging": return { tone: "Live", label: "Triaging", tip: "Triaging issue for bug criteria" };
    case "Fixing": return { tone: "Live", label: "Fixing", tip: "Implementing bug fix" };
    case "Proposed": return { tone: "Ok", label: "PR opened", tip: state.pullNumber > 0 ? `Fix opened in PR #${state.pullNumber}` : "Fix PR opened" };
    case "Skipped": {
      const reason = issueSkipReasons[state.skipReason];
      return { tone: "Idle", label: "Skipped", tip: reason !== "" ? `Skipped · ${reason}` : "Skipped" };
    }
    case "NeedsPerson": {
      const reason = issueWhys[state.why];
      return { tone: "Warn", label: "Needs you", tip: reason !== "" ? `Needs you · ${reason}` : "Needs you" };
    }
    case "Closed": return { tone: "Idle", label: "Closed", tip: "Closed on GitHub" };
    default: {
      const _exhaustive: never = state.stage;
      return _exhaustive;
    }
  }
}

const clockFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const dayFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });

export const clock = (seconds: number): string => clockFormat.format(seconds * 1000);
export const dayOf = (seconds: number): string => dayFormat.format(seconds * 1000);

export function ago(seconds: number): string {
  if (seconds < 90) return `${Math.max(0, seconds)} s ago`;
  return seconds < 5400 ? `${Math.round(seconds / 60)} min ago` : `${Math.round(seconds / 3600)} h ago`;
}

export function lasting(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  if (whole < 60) return `${whole}s`;
  const minutes = Math.ceil(whole / 60);
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`;
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
}

export const resetting = (used: number, reset: number, at: number): string => (used > 0 && reset > at ? `resets in ${lasting(reset - at)}` : "");
export const longNamed = (days: number): string => (days === 1 ? "Daily" : days === 7 ? "Weekly" : days >= 28 ? "Monthly" : `${days}-day`);

export const dollars = (cents: number): string => `$${(cents / 100).toFixed(2)}`;
const usdWhole = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export const money = (cents: number): string => usdWhole.format(cents / 100);

export const maintainerHolds: Record<MaintainerHold, string> = {
  NotHeld: "",
  NoAccount: "no account is signed in",
  OutOfUsage: "every account is out of usage",
  NoGitHub: "no GitHub account",
  Offline: "no network",
  ModelUnavailable: "chosen model is not offered by this plan",
};

export function projectTold(project: Project, at: number, doing: string): string {
  const seen = shownProject(project, at);
  const last = project.beat > 0 ? `Last pass ${ago(at - project.beat)}` : "No pass yet";
  switch (seen) {
    case "ShownStopped": return project.model === "" ? "Stopped. Choose a model to start" : "Stopped";
    case "ShownStalled": return `Stalled since ${clock(project.beat)}`;
    case "ShownHeld": return `Held: ${maintainerHolds[project.hold]}`;
    case "ShownWorking": return `${doing === "" ? "Working" : doing}. ${last}`;
    case "ShownWatching": return doing !== "" ? `Watching · ${doing}. ${last}` : `Watching. Nothing to do. ${last}`;
    default: {
      const _exhaustive: never = seen;
      return _exhaustive;
    }
  }
}

export const contributorHolds: Record<ContributorHold, string> = {
  NotHeld: "",
  NoAccount: "no account is signed in",
  OutOfUsage: "every account is out of usage",
  NoGitHub: "no GitHub account",
  Offline: "no network",
};

export function contributorShown(queue: Queue, heldText: string, at: number, fallbackBeat: number): { tone: Tone; said: string } {
  if (!queue.on) return { tone: "Idle", said: "Off" };
  if (heldText !== "") return { tone: "Warn", said: `Held: ${heldText}` };
  const beat = queue.beat > 0 ? queue.beat : fallbackBeat;
  const seen = shownQueue({ ...queue, beat }, at);
  switch (seen) {
    case "ShownOff": return { tone: "Idle", said: "Off" };
    case "ShownHeld": return { tone: "Warn", said: `Held: ${contributorHolds[queue.hold]}` };
    case "ShownStalled": return beat > 0 ? { tone: "Bad", said: `Stalled since ${clock(beat)}` } : { tone: "Ok", said: "Looking for work" };
    case "ShownWorking": return { tone: "Live", said: `Working on ${queue.current}` };
    case "ShownLooking": return { tone: "Ok", said: "Looking for work" };
    default: {
      const _exhaustive: never = seen;
      return _exhaustive;
    }
  }
}

const logLineIds = new WeakMap<LogLine, number>();
let nextLogLineId = 1;

export function keyedLogs(lines: readonly LogLine[]): Array<{ key: string; line: LogLine }> {
  return lines.map((line) => {
    let id = logLineIds.get(line);
    if (id === undefined) {
      id = nextLogLineId;
      nextLogLineId += 1;
      logLineIds.set(line, id);
    }
    return { key: String(id), line };
  });
}

export interface IncrementalStore<K, V> {
  sync(
    this: void,
    scope: string,
    entries: readonly { readonly id: string; readonly key: K }[],
    readSync: (key: K) => V | undefined,
    subscribeKey: (key: K, onValue: (value: V) => void) => Fiber.Fiber<unknown, unknown>,
  ): void;
  subscribe(this: void, notify: () => void, onAttach: () => void): () => void;
  subscribeLifecycle(this: void, notify: () => void): () => void;
  lifecycleSnapshot(this: void): number;
  snapshot(this: void, scope: string): ReadonlyMap<K, V>;
}

export function createIncrementalStore<K, V>(): IncrementalStore<K, V> {
  const emptyMap: ReadonlyMap<K, V> = new Map<K, V>();
  let currentScope = "";
  const fibers = new Map<string, Fiber.Fiber<unknown, unknown>>();
  const tokens = new Map<string, object>();
  const values = new Map<K, V>();
  const byId = new Map<string, K>();
  let currentSnapshot: ReadonlyMap<K, V> = emptyMap;
  const listeners = new Set<() => void>();

  const notifyAll = () => {
    for (const listener of [...listeners]) listener();
  };

  const clearAll = () => {
    for (const fiber of fibers.values()) fiber.interruptUnsafe();
    fibers.clear();
    tokens.clear();
    values.clear();
    byId.clear();
    currentSnapshot = emptyMap;
  };

  return {
    sync: (scope, entries, readSync, subscribeKey) => {
      let dirty = false;
      if (currentScope !== scope) {
        clearAll();
        currentScope = scope;
        dirty = true;
      }
      const wanted = new Map<string, K>();
      for (const entry of entries) wanted.set(entry.id, entry.key);
      for (const [id, fiber] of [...fibers]) {
        if (wanted.has(id)) continue;
        fiber.interruptUnsafe();
        fibers.delete(id);
        tokens.delete(id);
        const removed = byId.get(id);
        if (removed !== undefined) values.delete(removed);
        byId.delete(id);
        dirty = true;
      }
      for (const [id, key] of wanted) {
        if (fibers.has(id)) continue;
        byId.set(id, key);
        const seeded = readSync(key);
        if (seeded !== undefined) {
          values.set(key, seeded);
          dirty = true;
        }
        const token = {};
        tokens.set(id, token);
        const fiber = subscribeKey(key, (value) => {
          if (tokens.get(id) !== token) return;
          if (Object.is(values.get(key), value)) return;
          values.set(key, value);
          currentSnapshot = new Map(values);
          notifyAll();
        });
        fibers.set(id, fiber);
      }
      if (dirty) {
        currentSnapshot = values.size === 0 ? emptyMap : new Map(values);
      }
    },
    subscribe: (notify, onAttach) => {
      listeners.add(notify);
      onAttach();
      return () => {
        listeners.delete(notify);
      };
    },
    subscribeLifecycle: () => () => {
      clearAll();
    },
    lifecycleSnapshot: () => 0,
    snapshot: (scope) => (currentScope === scope ? currentSnapshot : emptyMap),
  };
}

const focusRefreshMs = 30_000;

function attachFocusRefresh(listeners: Set<() => void>, onRefresh: () => void, lastRefreshed: () => number): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return () => undefined;
  const onFocus = () => {
    if (listeners.size === 0) return;
    if (Date.now() - lastRefreshed() >= focusRefreshMs) onRefresh();
  };
  window.addEventListener("focus", onFocus);
  return () => { window.removeEventListener("focus", onFocus); };
}

export type CliPhase = "idle" | "checking" | "installing" | "installed" | "failed";

export interface CliState {
  readonly phase: CliPhase;
  readonly cli: Installed;
  readonly line: string;
  readonly output: string;
  readonly error: string;
  readonly checked: boolean;
}

export type CliSnapshot = Readonly<Record<Cli, CliState>>;

export interface CliTools {
  readonly state: CliSnapshot;
  check(this: void, program: Cli): Promise<Installed>;
  install(this: void, program: Cli): Promise<InstallResult>;
  cancel(this: void, program: Cli): void;
  refreshAll(this: void): Promise<void>;
}

interface CliStore {
  subscribe(this: void, listener: () => void): () => void;
  snapshot(this: void): CliSnapshot;
  check(this: void, program: Cli): Promise<Installed>;
  install(this: void, program: Cli): Promise<InstallResult>;
  cancel(this: void, program: Cli): void;
  refreshAll(this: void): Promise<void>;
}

const cliStores = new WeakMap<Sloperator["engine"], CliStore>();

function blankCli(program: Cli): CliState {
  return { phase: "idle", cli: { program, path: "", version: "" }, line: "", output: "", error: "", checked: false };
}

function initialCliSnapshot(): CliSnapshot {
  return Object.fromEntries(clis.map((program) => [program, blankCli(program)])) as CliSnapshot;
}

function cliStoreFor(engine: Sloperator["engine"]): CliStore {
  const existing = cliStores.get(engine);
  if (existing) return existing;
  let current = initialCliSnapshot();
  let loaded = false;
  let generation = 0;
  let lastRefreshedAt = 0;
  let detachFocus: (() => void) | undefined;
  const listeners = new Set<() => void>();
  const running = new Map<Cli, Fiber.Fiber<InstallResult, unknown>>();

  const emit = () => {
    for (const listener of listeners) listener();
  };

  const patch = (program: Cli, update: (prev: CliState) => CliState) => {
    current = { ...current, [program]: update(current[program]) };
    emit();
  };

  const check = async (program: Cli): Promise<Installed> => {
    if (running.has(program)) return current[program].cli;
    patch(program, (prev) => ({ ...prev, phase: "checking" }));
    const fiber = engine.runFork(checkCli(program));
    const exit = await new Promise<Exit.Exit<Installed, unknown>>((done) => { fiber.addObserver(done); });
    const found: Installed = Exit.isSuccess(exit) ? exit.value : { program, path: "", version: "" };
    patch(program, (prev) => ({
      ...prev,
      phase: found.path !== "" ? "installed" : prev.phase === "failed" ? "failed" : "idle",
      cli: found,
      error: found.path !== "" ? "" : prev.error,
      checked: true,
    }));
    return found;
  };

  const refreshAll = async (): Promise<void> => {
    const turn = ++generation;
    lastRefreshedAt = Date.now();
    const fiber = engine.runFork(installed());
    const exit = await new Promise<Exit.Exit<Installed[], unknown>>((done) => { fiber.addObserver(done); });
    if (turn !== generation || !Exit.isSuccess(exit)) return;
    const next = { ...current };
    for (const found of exit.value) {
      const prev = next[found.program];
      if (running.has(found.program)) continue;
      next[found.program] = {
        ...prev,
        phase: found.path !== "" ? "installed" : prev.phase === "failed" ? "failed" : "idle",
        cli: found,
        error: found.path !== "" ? "" : prev.error,
        checked: true,
      };
    }
    current = next;
    emit();
  };

  const install = async (program: Cli): Promise<InstallResult> => {
    const prior = running.get(program);
    if (prior) prior.interruptUnsafe();
    patch(program, (prev) => ({ ...prev, phase: "installing", line: "", output: "", error: "" }));
    const fiber = engine.runFork(installCli(program, (line) => {
      const trimmed = line.trim();
      if (trimmed !== "") patch(program, (prev) => ({ ...prev, line: trimmed }));
    }));
    running.set(program, fiber);
    const exit = await new Promise<Exit.Exit<InstallResult, unknown>>((done) => { fiber.addObserver(done); });
    if (running.get(program) === fiber) running.delete(program);
    if (!Exit.isSuccess(exit)) {
      const cancelled = Cause.hasInterruptsOnly(exit.cause);
      const fallback: InstallResult = { ok: false, cli: current[program].cli, output: "", error: cancelled ? "" : "Installation stopped unexpectedly" };
      patch(program, (prev) => ({
        ...prev,
        phase: prev.cli.path !== "" ? "installed" : cancelled ? "idle" : "failed",
        line: "",
        error: fallback.error,
        checked: true,
      }));
      return fallback;
    }
    const result = exit.value;
    patch(program, () => ({
      phase: result.ok ? "installed" : "failed",
      cli: result.cli,
      line: "",
      output: result.output,
      error: result.error,
      checked: true,
    }));
    return result;
  };

  const cancel = (program: Cli) => {
    const fiber = running.get(program);
    if (fiber) fiber.interruptUnsafe();
  };

  const store: CliStore = {
    subscribe: (listener) => {
      listeners.add(listener);
      if (listeners.size === 1) {
        detachFocus = attachFocusRefresh(listeners, () => { void refreshAll(); }, () => lastRefreshedAt);
      }
      if (!loaded || Date.now() - lastRefreshedAt >= focusRefreshMs) {
        loaded = true;
        void refreshAll();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          detachFocus?.();
          detachFocus = undefined;
        }
      };
    },
    snapshot: () => current,
    check,
    install,
    cancel,
    refreshAll,
  };
  cliStores.set(engine, store);
  return store;
}

export function useCliTools(): CliTools {
  const { engine } = useSloperator();
  const store = cliStoreFor(engine);
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  return { state, check: store.check, install: store.install, cancel: store.cancel, refreshAll: store.refreshAll };
}

export interface LocalGitHub {
  readonly handles: readonly string[];
  readonly checking: boolean;
  refresh(this: void): Promise<readonly string[]>;
}

interface LocalGitHubStore {
  subscribe(this: void, listener: () => void): () => void;
  snapshot(this: void): { readonly handles: readonly string[]; readonly checking: boolean };
  refresh(this: void): Promise<readonly string[]>;
}

const localGitHubStores = new WeakMap<Sloperator["engine"], LocalGitHubStore>();

function localGitHubStoreFor(engine: Sloperator["engine"]): LocalGitHubStore {
  const existing = localGitHubStores.get(engine);
  if (existing) return existing;
  let current: { readonly handles: readonly string[]; readonly checking: boolean } = { handles: [], checking: false };
  let loaded = false;
  let generation = 0;
  let lastRefreshedAt = 0;
  let detachFocus: (() => void) | undefined;
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) listener();
  };

  const refresh = async (): Promise<readonly string[]> => {
    const turn = ++generation;
    lastRefreshedAt = Date.now();
    current = { ...current, checking: true };
    emit();
    const fiber = engine.runFork(GitHub.onThisMac());
    const exit = await new Promise<Exit.Exit<string[], unknown>>((done) => { fiber.addObserver(done); });
    if (turn !== generation) return current.handles;
    const handles = Exit.isSuccess(exit) ? exit.value : [];
    current = { handles, checking: false };
    emit();
    return handles;
  };

  const store: LocalGitHubStore = {
    subscribe: (listener) => {
      listeners.add(listener);
      if (listeners.size === 1) {
        detachFocus = attachFocusRefresh(listeners, () => { void refresh(); }, () => lastRefreshedAt);
      }
      if (!loaded || Date.now() - lastRefreshedAt >= focusRefreshMs) {
        loaded = true;
        void refresh();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          detachFocus?.();
          detachFocus = undefined;
        }
      };
    },
    snapshot: () => current,
    refresh,
  };
  localGitHubStores.set(engine, store);
  return store;
}

export function useLocalGitHub(): LocalGitHub {
  const { engine } = useSloperator();
  const store = localGitHubStoreFor(engine);
  const { handles, checking } = useSyncExternalStore(store.subscribe, store.snapshot);
  return { handles, checking, refresh: store.refresh };
}

export interface LocalAccounts {
  readonly accounts: readonly Accounts.LocalAccount[];
  readonly checking: boolean;
  refresh(this: void): Promise<readonly Accounts.LocalAccount[]>;
}

interface LocalAccountsStore {
  subscribe(this: void, listener: () => void): () => void;
  snapshot(this: void): { readonly accounts: readonly Accounts.LocalAccount[]; readonly checking: boolean };
  refresh(this: void): Promise<readonly Accounts.LocalAccount[]>;
}

const localAccountsStores = new WeakMap<Sloperator["engine"], LocalAccountsStore>();

function localAccountsStoreFor(engine: Sloperator["engine"]): LocalAccountsStore {
  const existing = localAccountsStores.get(engine);
  if (existing) return existing;
  let current: { readonly accounts: readonly Accounts.LocalAccount[]; readonly checking: boolean } = { accounts: [], checking: false };
  let loaded = false;
  let generation = 0;
  let lastRefreshedAt = 0;
  let detachFocus: (() => void) | undefined;
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) listener();
  };

  const refresh = async (): Promise<readonly Accounts.LocalAccount[]> => {
    const turn = ++generation;
    lastRefreshedAt = Date.now();
    current = { ...current, checking: true };
    emit();
    const fiber = engine.runFork(Accounts.onThisMac());
    const exit = await new Promise<Exit.Exit<Accounts.LocalAccount[], unknown>>((done) => { fiber.addObserver(done); });
    if (turn !== generation) return current.accounts;
    const accounts = Exit.isSuccess(exit) ? exit.value : [];
    current = { accounts, checking: false };
    emit();
    return accounts;
  };

  const store: LocalAccountsStore = {
    subscribe: (listener) => {
      listeners.add(listener);
      if (listeners.size === 1) {
        detachFocus = attachFocusRefresh(listeners, () => { void refresh(); }, () => lastRefreshedAt);
      }
      if (!loaded || Date.now() - lastRefreshedAt >= focusRefreshMs) {
        loaded = true;
        void refresh();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          detachFocus?.();
          detachFocus = undefined;
        }
      };
    },
    snapshot: () => current,
    refresh,
  };
  localAccountsStores.set(engine, store);
  return store;
}

export function useLocalAccounts(): LocalAccounts {
  const { engine } = useSloperator();
  const store = localAccountsStoreFor(engine);
  const { accounts, checking } = useSyncExternalStore(store.subscribe, store.snapshot);
  return { accounts, checking, refresh: store.refresh };
}

export interface VendorSignInSnapshot {
  readonly busy: boolean;
  readonly provider: Provider | undefined;
  readonly mode: "browser" | "local" | undefined;
  readonly againLabel: string | undefined;
  readonly failed: string;
  readonly why: string;
}

export interface VendorSignIn extends VendorSignInSnapshot {
  startBrowser(this: void, provider: Provider, entry?: AccountEntry): Promise<boolean>;
  takeLocal(this: void, provider: Provider): Promise<boolean>;
  cancel(this: void): void;
  clear(this: void): void;
}

interface VendorSignInStore {
  subscribe(this: void, listener: () => void): () => void;
  snapshot(this: void): VendorSignInSnapshot;
  startBrowser(this: void, provider: Provider, entry?: AccountEntry): Promise<boolean>;
  takeLocal(this: void, provider: Provider): Promise<boolean>;
  cancel(this: void): void;
  clear(this: void): void;
}

const idleVendorSignIn: VendorSignInSnapshot = {
  busy: false,
  provider: undefined,
  mode: undefined,
  againLabel: undefined,
  failed: "",
  why: "",
};

const vendorSignInStores = new WeakMap<Sloperator["engine"], VendorSignInStore>();

function vendorSignInStoreFor(engine: Sloperator["engine"]): VendorSignInStore {
  const existing = vendorSignInStores.get(engine);
  if (existing) return existing;
  let current: VendorSignInSnapshot = idleVendorSignIn;
  let activeFiber: Fiber.Fiber<unknown, unknown> | undefined;
  let generation = 0;
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) listener();
  };

  const run = async (provider: Provider, mode: "browser" | "local", againLabel: string | undefined, program: Program<unknown>): Promise<boolean> => {
    const turn = ++generation;
    current = { busy: true, provider, mode, againLabel, failed: "", why: "" };
    emit();
    const fiber = engine.runFork(program);
    activeFiber = fiber;
    const exit = await new Promise<Exit.Exit<unknown, unknown>>((done) => { fiber.addObserver(done); });
    if (activeFiber === fiber) activeFiber = undefined;
    if (turn !== generation) return Exit.isSuccess(exit);
    if (Exit.isSuccess(exit)) {
      current = idleVendorSignIn;
      emit();
      return true;
    }
    const failure = failureOf(exit.cause);
    current = failure.tag === ""
      ? idleVendorSignIn
      : { busy: false, provider, mode, againLabel, failed: failure.tag, why: failure.why };
    emit();
    return false;
  };

  const store: VendorSignInStore = {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    snapshot: () => current,
    startBrowser: (provider, entry) => run(provider, "browser", entry?.label, entry ? Accounts.signInAgain(entry.id) : Accounts.add(provider)),
    takeLocal: (provider) => run(provider, "local", undefined, Accounts.takeLocal(provider)),
    cancel: () => {
      generation += 1;
      activeFiber?.interruptUnsafe();
      activeFiber = undefined;
      current = idleVendorSignIn;
      emit();
    },
    clear: () => {
      if (current.failed === "" && current.why === "") return;
      current = { ...current, failed: "", why: "" };
      emit();
    },
  };
  vendorSignInStores.set(engine, store);
  return store;
}

export function useVendorSignIn(): VendorSignIn {
  const { engine } = useSloperator();
  const store = vendorSignInStoreFor(engine);
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  return {
    ...state,
    startBrowser: store.startBrowser,
    takeLocal: store.takeLocal,
    cancel: store.cancel,
    clear: store.clear,
  };
}
