import { Layer, ManagedRuntime, Option, Schema } from "effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Account from "../gen/app__accounts.effect.vibe";
import * as Roster from "../gen/app__accounts__roster.effect.vibe";
import * as Boat from "../gen/app__boat.effect.vibe";
import * as Box from "../gen/app__boat__box.effect.vibe";
import * as Queue from "../gen/app__contributor.effect.vibe";
import * as Item from "../gen/app__contributor__item.effect.vibe";
import * as GitHub from "../gen/app__github.effect.vibe";
import * as Project from "../gen/app__maintainer.effect.vibe";
import * as Ci from "../gen/app__maintainer__ci.effect.vibe";
import * as Issue from "../gen/app__maintainer__issue.effect.vibe";
import * as Pr from "../gen/app__maintainer__pr.effect.vibe";
import * as Slop from "../gen/app__slop.effect.vibe";
import * as Trace from "../gen/app__traces.effect.vibe";

const Provider = Schema.Literals(["Claude", "ChatGPT", "Grok", "Antigravity"]);
const CycleScope = Schema.Literals(["CycleAccount", "CycleProvider", "CycleAll"]);
const AccountEntry = Schema.Struct({ id: Schema.String, provider: Provider, label: Schema.String, plan: Schema.String, ends: Schema.Number, local: Schema.optionalKey(Schema.Boolean) });
const GitHubEntry = Schema.Struct({ handle: Schema.String, name: Schema.String, via: Schema.Literals(["OAuth", "Cli"]) });
const PullEntry = Schema.Struct({ number: Schema.Number, title: Schema.String, body: Schema.String, author: Schema.String, url: Schema.String, branch: Schema.String, base: Schema.optionalKey(Schema.String), sha: Schema.String, said: Schema.String, refusal: Schema.String, guardedFiles: Schema.Array(Schema.String) });
const IssueEntry = Schema.Struct({ number: Schema.Number, title: Schema.String, author: Schema.String, url: Schema.String, said: Schema.String, updated: Schema.Number });
const ProposedPull = Schema.Struct({ number: Schema.Number, url: Schema.String });
const BranchCi = Schema.Literals(["NoChecks", "Pending", "Passing", "Failing", "Checking", "NotFound"]);
const BranchStatus = Schema.Struct({ ci: BranchCi, sha: Schema.String, url: Schema.String });
const ProjectEntry = Schema.Struct({
  id: Schema.String,
  handle: Schema.String,
  base: Schema.String,
  pulls: Schema.Array(PullEntry),
  issues: Schema.optionalKey(Schema.Array(IssueEntry)),
  proposed: Schema.Record(Schema.String, Schema.String),
  proposedPulls: Schema.optionalKey(Schema.Record(Schema.String, ProposedPull)),
  branchShas: Schema.Record(Schema.String, Schema.String),
  branchStatus: Schema.Record(Schema.String, BranchStatus),
  branchRefusals: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  doing: Schema.String,
  activeCount: Schema.optionalKey(Schema.Number),
});
const ItemEntry = Schema.Struct({ id: Schema.String, title: Schema.String, url: Schema.String, kind: Schema.Literals(["Gap", "Issue", "Review", "Proof"]), number: Schema.Number, evidence: Schema.String, result: Schema.String, trace: Schema.String });
const FundedEntry = Schema.Struct({ id: Schema.String, repo: Schema.String, pool: Schema.Number, context: Schema.String, items: Schema.Array(ItemEntry), doing: Schema.String, base: Schema.String, shown: Schema.String, standing: Schema.Literals(["Open", "Dry"]), inventoried: Schema.Boolean, dryAt: Schema.Number, wanted: Schema.Array(Schema.String) });
const ContributorEntry = Schema.Struct({ account: Schema.String, model: Schema.String, cycleScope: CycleScope, prompt: Schema.String, boxed: Schema.Boolean, traces: Schema.Boolean, held: Schema.String, at: Schema.Number, next: Schema.Number });
const BoxEntry = Schema.Struct({ id: Schema.String, name: Schema.String, seen: Schema.Number });
const BoatEntry = Schema.Struct({ who: Schema.String, missing: Schema.Boolean, refused: Schema.Array(Schema.String) });
const TraceEntry = Schema.Struct({ id: Schema.String, author: Schema.optionalKey(Schema.String), project: Schema.String, pull: Schema.Number, at: Schema.Number, bytes: Schema.Number, kind: Schema.Literals(["Maintainer", "Contributor"]), repo: Schema.String, url: Schema.String, node: Schema.String, path: Schema.String, sha256: Schema.String, provider: Schema.String, model: Schema.String, why: Schema.String, retryAt: Schema.optionalKey(Schema.Number) });
const LogLine = Schema.Struct({ at: Schema.Number, text: Schema.String, tone: Schema.Literals(["Plain", "Good", "Bad"]) });
const Pairing = Schema.Struct({ code: Schema.String, url: Schema.String });
const Need = Schema.Struct({ key: Schema.String, area: Schema.Literals(["Accounts", "Maintainer", "Contributor"]), text: Schema.String });
const Directory = Schema.Struct({
  accounts: Schema.Array(AccountEntry),
  github: Schema.Array(GitHubEntry),
  pairing: Schema.Struct({ github: Pairing, slop: Pairing, vendor: Pairing, boat: Pairing }),
  signing: Schema.String,
  projects: Schema.Array(ProjectEntry),
  funded: Schema.Array(FundedEntry),
  contributor: ContributorEntry,
  boxes: Schema.Array(BoxEntry),
  boat: BoatEntry,
  traces: Schema.Array(TraceEntry),
  needs: Schema.Array(Need),
  kept: Schema.Record(Schema.String, Schema.String),
  logs: Schema.Record(Schema.String, Schema.Array(LogLine)),
  at: Schema.Number,
});

export type Provider = typeof Provider.Type;
export type CycleScope = typeof CycleScope.Type;
export type AccountEntry = typeof AccountEntry.Type;
export type GitHubEntry = typeof GitHubEntry.Type;
export type PullEntry = typeof PullEntry.Type;
export type IssueEntry = typeof IssueEntry.Type;
export type ProposedPull = typeof ProposedPull.Type;
export type BranchCi = typeof BranchCi.Type;
export type BranchStatus = typeof BranchStatus.Type;
export type ProjectEntry = typeof ProjectEntry.Type;
export type ItemEntry = typeof ItemEntry.Type;
export type FundedEntry = typeof FundedEntry.Type;
export type ContributorEntry = typeof ContributorEntry.Type;
export type BoxEntry = typeof BoxEntry.Type;
export type BoatEntry = typeof BoatEntry.Type;
export type TraceEntry = typeof TraceEntry.Type;
export type LogLine = typeof LogLine.Type;
export type Pairing = typeof Pairing.Type;
export type Need = typeof Need.Type;
export type Directory = typeof Directory.Type;

export const nothingPaired: Pairing = { code: "", url: "" };
export const nothingPairedAnywhere: Directory["pairing"] = { github: nothingPaired, slop: nothingPaired, vendor: nothingPaired, boat: nothingPaired };
export const logLimit = 400;
export const lineLimit = 2000;

const emptyDirectory: Directory = {
  accounts: [], github: [], pairing: nothingPairedAnywhere, signing: "",
  projects: [], funded: [], contributor: { account: "", model: "", cycleScope: "CycleAll", prompt: "", boxed: false, traces: true, held: "", at: 0, next: 0 }, boxes: [], boat: { who: "", missing: false, refused: [] }, traces: [], needs: [], kept: {}, logs: {}, at: 0,
};

const blankAccount: AccountEntry = { id: "", provider: "Claude", label: "", plan: "", ends: 0 };
const blankGitHub: GitHubEntry = { handle: "", name: "", via: "OAuth" };
const blankPull: PullEntry = { number: 0, title: "", body: "", author: "", url: "", branch: "", sha: "", said: "", refusal: "", guardedFiles: [] };
const blankIssue: IssueEntry = { number: 0, title: "", author: "", url: "", said: "", updated: 0 };
const blankProject: ProjectEntry = { id: "", handle: "", base: "", pulls: [], issues: [], proposed: {}, branchShas: {}, branchStatus: {}, doing: "", activeCount: 0 };
const blankItem: ItemEntry = { id: "", title: "", url: "", kind: "Issue", number: 0, evidence: "", result: "", trace: "" };
const blankFunded: FundedEntry = { id: "", repo: "", pool: 0, context: "", items: [], doing: "", base: "", shown: "", standing: "Open", inventoried: false, dryAt: 0, wanted: [] };
const blankBox: BoxEntry = { id: "", name: "", seen: 0 };
const blankTrace: TraceEntry = { id: "", project: "", pull: 0, at: 0, bytes: 0, kind: "Maintainer", repo: "", url: "", node: "", path: "", sha256: "", provider: "", model: "", why: "", retryAt: 0 };

type Loose = Record<string, unknown>;
const isLoose = (found: unknown): found is Loose => typeof found === "object" && found !== null && !Array.isArray(found);
const over = (blank: object, found: unknown): Loose => ({ ...blank, ...(isLoose(found) ? found : {}) });

const isProvider = Schema.is(Provider);
const migratedProvider = (value: unknown): unknown => (value === "Gemini" ? "Antigravity" : value);
const asCycleScope = (value: unknown, fallback: CycleScope): CycleScope =>
  value === "CycleAccount" || value === "CycleProvider" || value === "CycleAll" ? value : fallback;
const asString = (value: unknown, fallback = ""): string => (typeof value === "string" ? value : fallback);
const asNumber = (value: unknown, fallback = 0): number => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
const asBoolean = (value: unknown, fallback = false): boolean => (typeof value === "boolean" ? value : fallback);
const asStrings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
const stringRecord = (value: unknown): Record<string, string> => (
  isLoose(value)
    ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
    : {}
);

const decodeAccount = Schema.decodeUnknownOption(AccountEntry);
const decodeGitHub = Schema.decodeUnknownOption(GitHubEntry);
const decodePull = Schema.decodeUnknownOption(PullEntry);
const decodeIssue = Schema.decodeUnknownOption(IssueEntry);
const decodeProposedPull = Schema.decodeUnknownOption(ProposedPull);
const decodeBranchStatus = Schema.decodeUnknownOption(BranchStatus);
const decodeProject = Schema.decodeUnknownOption(ProjectEntry);
const decodeItem = Schema.decodeUnknownOption(ItemEntry);
const decodeFunded = Schema.decodeUnknownOption(FundedEntry);
const decodeBox = Schema.decodeUnknownOption(BoxEntry);
const decodeTrace = Schema.decodeUnknownOption(TraceEntry);
const decodeLogLine = Schema.decodeUnknownOption(LogLine);

function validRecord<A>(value: unknown, decode: (input: unknown) => Option.Option<A>): Record<string, A> {
  if (!isLoose(value)) return {};
  const out: Record<string, A> = {};
  for (const [key, item] of Object.entries(value)) {
    const parsedItem = decode(item);
    if (Option.isSome(parsedItem)) out[key] = parsedItem.value;
  }
  return out;
}

function validArray<A>(value: unknown, prepare: (item: unknown) => unknown, decode: (input: unknown) => Option.Option<A>): A[] {
  if (!Array.isArray(value)) return [];
  const out: A[] = [];
  for (const item of value) {
    const parsedItem = decode(prepare(item));
    if (Option.isSome(parsedItem)) out.push(parsedItem.value);
  }
  return out;
}

function identified<A>(items: readonly A[], identify: (item: A) => string): A[] {
  const byId = new Map<string, A>();
  for (const item of items) {
    const id = identify(item);
    if (id.trim() !== "" && !byId.has(id)) byId.set(id, item);
  }
  return [...byId.values()];
}

function filled(stored: unknown): unknown {
  if (!isLoose(stored)) return undefined;
  const whole = over(emptyDirectory, stored);
  const storedContributor = isLoose(stored.contributor) ? stored.contributor : undefined;
  const rawContributor = over(emptyDirectory.contributor, whole.contributor);
  const tracesFlag = stored.shareTraces === false && (!storedContributor || !("traces" in storedContributor))
    ? false
    : asBoolean(rawContributor.traces, true);
  const rawContributorAccount = asString(rawContributor.account);
  const contributor: ContributorEntry = {
    account: rawContributorAccount,
    model: asString(rawContributor.model),
    cycleScope: asCycleScope(storedContributor?.cycleScope, rawContributorAccount !== "" ? "CycleAccount" : "CycleAll"),
    prompt: asString(rawContributor.prompt),
    boxed: asBoolean(rawContributor.boxed),
    traces: tracesFlag,
    held: asString(rawContributor.held),
    at: asNumber(rawContributor.at),
    next: asNumber(rawContributor.next),
  };
  const rawBoat = over(emptyDirectory.boat, whole.boat);
  const boat: BoatEntry = {
    who: asString(rawBoat.who),
    missing: asBoolean(rawBoat.missing),
    refused: asStrings(rawBoat.refused),
  };
  const logs: Record<string, LogLine[]> = {};
  if (isLoose(whole.logs)) {
    for (const [key, value] of Object.entries(whole.logs)) {
      if (!Array.isArray(value)) continue;
      logs[key] = validArray(value, (line) => line, decodeLogLine);
    }
  }
  return {
    accounts: identified(validArray(whole.accounts, (raw) => {
      const entry = over(blankAccount, raw);
      const { local, ...rest } = entry;
      return { ...rest, provider: migratedProvider(rest.provider), ...(local === true ? { local: true } : {}) };
    }, decodeAccount), (entry) => entry.id),
    github: identified(validArray(whole.github, (raw) => {
      const entry = over(blankGitHub, raw);
      return { ...entry, via: entry.via === "Cli" ? "Cli" : "OAuth" };
    }, decodeGitHub), (entry) => entry.handle),
    pairing: nothingPairedAnywhere,
    signing: "",
    projects: validArray(whole.projects, (raw) => {
      const project = over(blankProject, raw);
      const { proposedPulls, branchRefusals, ...rest } = project;
      const cleanProposedPulls = isLoose(proposedPulls) ? validRecord(proposedPulls, decodeProposedPull) : undefined;
      const cleanBranchRefusals = isLoose(branchRefusals) ? stringRecord(branchRefusals) : undefined;
      return {
        ...rest,
        id: asString(rest.id),
        handle: asString(rest.handle),
        base: asString(rest.base),
        doing: asString(rest.doing),
        pulls: validArray(project.pulls, (pull) => {
          const item = over(blankPull, pull);
          return { ...item, guardedFiles: asStrings(item.guardedFiles) };
        }, decodePull),
        issues: validArray(project.issues, (issue) => over(blankIssue, issue), decodeIssue),
        proposed: stringRecord(project.proposed),
        branchShas: stringRecord(project.branchShas),
        branchStatus: validRecord(project.branchStatus, decodeBranchStatus),
        activeCount: Math.max(0, Math.floor(asNumber(rest.activeCount, 0))),
        ...(cleanProposedPulls !== undefined ? { proposedPulls: cleanProposedPulls } : {}),
        ...(cleanBranchRefusals !== undefined ? { branchRefusals: cleanBranchRefusals } : {}),
      };
    }, decodeProject),
    funded: validArray(whole.funded, (raw) => {
      const funded = over(blankFunded, raw);
      return {
        ...funded,
        standing: funded.standing === "Dry" ? "Dry" : "Open",
        wanted: asStrings(funded.wanted),
        items: validArray(funded.items, (item) => over(blankItem, item), decodeItem),
      };
    }, decodeFunded),
    contributor,
    boxes: validArray(whole.boxes, (raw) => over(blankBox, raw), decodeBox),
    boat,
    traces: validArray(whole.traces, (raw) => {
      const trace = over(blankTrace, raw);
      return { ...trace, provider: migratedProvider(trace.provider) };
    }, decodeTrace),
    needs: [],
    kept: stringRecord(whole.kept),
    logs,
    at: asNumber(whole.at),
  };
}

const directoryKey = "directory";
const unreadableKey = "directory.unreadable";
const logPrefix = "log/";
const corruptPrefix = "corrupt/";
const maxCorruptBackupBytes = 65536;
const directoryCompareKeys = (Object.keys(emptyDirectory) as (keyof Directory)[]).filter((name) => name !== "logs" && name !== "at" && name !== "signing" && name !== "pairing");
const decodeDirectory = Schema.decodeUnknownOption(Directory);
const decodeLog = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(LogLine)));

function parsed(text: string): unknown {
  try { return JSON.parse(text); } catch { return undefined; }
}

function keysOf(storage: Storage): string[] {
  return Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter((key) => key !== null);
}

export function appended(directory: Directory, log: string, line: LogLine): Directory {
  const cut = line.text.charCodeAt(lineLimit - 1) >= 0xd800 && line.text.charCodeAt(lineLimit - 1) <= 0xdbff ? lineLimit - 1 : lineLimit;
  const capped = line.text.length > lineLimit ? { ...line, text: `${line.text.slice(0, cut)}…` } : line;
  return { ...directory, logs: { ...directory.logs, [log]: [...(directory.logs[log] ?? []), capped].slice(-logLimit) } };
}

export interface Shelf {
  readonly unreadable: boolean;
  get(this: void): Directory;
  subscribe(this: void, heard: () => void): () => void;
  edit(this: void, change: (directory: Directory) => Directory): void;
  flush(this: void): void;
}

function trySet(storage: Storage, key: string, value: string): boolean {
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

interface AppStorage extends Storage {
  saveDirectory?(value: Directory): void;
  retry?(): void;
}

function shelfOver(storage: AppStorage): Shelf {
  const raw = storage.getItem(directoryKey) ?? "";
  const stored = parsed(raw);
  const read = raw === "" ? Option.some(emptyDirectory) : decodeDirectory(filled(stored));
  const missing = (records: unknown, count: number) => records !== undefined && (!Array.isArray(records) || records.length !== count);
  const partial = Option.isSome(read) && isLoose(stored) && (missing(stored.accounts, read.value.accounts.length) || missing(stored.github, read.value.github.length));
  const damaged = Option.isNone(read) || partial;
  const backedUp = damaged && (storage.getItem(unreadableKey) === raw || (storage.getItem(unreadableKey) === null && trySet(storage, unreadableKey, raw)));
  const unreadable = Option.isNone(read) || (partial && !backedUp);
  const saved = new Map<string, readonly LogLine[]>();
  for (const key of keysOf(storage)) {
    if (!key.startsWith(logPrefix)) continue;
    const lines = decodeLog(storage.getItem(key) ?? "");
    if (Option.isSome(lines)) saved.set(key.slice(logPrefix.length), lines.value);
  }
  const first = Option.getOrElse(read, () => emptyDirectory);
  let held: Directory = { ...first, logs: { ...first.logs, ...Object.fromEntries(saved) } };
  if (partial) held = appended(held, "app", { at: held.at, text: backedUp ? "Some account records could not be loaded. The original directory is saved under directory.unreadable." : "Some account records could not be loaded. The original directory has been left untouched.", tone: "Bad" });
  let kept = held;
  const hearers = new Set<() => void>();
  const inlineLogs = Object.entries(first.logs);
  const putDirectory = (): boolean => {
    if (unreadable || !directoryCompareKeys.some((name) => !Object.is(held[name], kept[name]))) return true;
    const logs = Object.fromEntries(inlineLogs.filter(([key]) => key in held.logs && !saved.has(key)));
    const value = { ...held, logs, signing: "", pairing: nothingPairedAnywhere };
    try {
      if (storage.saveDirectory) storage.saveDirectory(value);
      else storage.setItem(directoryKey, JSON.stringify(value));
    } catch {
      return false;
    }
    kept = held;
    return true;
  };
  const putLogs = (): boolean => {
    for (const key of [...saved.keys()]) {
      if (key in held.logs) continue;
      try {
        storage.removeItem(logPrefix + key);
      } catch {
        return false;
      }
      saved.delete(key);
    }
    for (const [key, lines] of Object.entries(held.logs)) {
      if (saved.get(key) === lines) continue;
      if (!trySet(storage, logPrefix + key, JSON.stringify(lines))) return false;
      saved.set(key, lines);
    }
    return true;
  };
  let directoryPending = false;
  let logsPending = false;
  const save = (flush: boolean): void => {
    const warned = directoryPending || logsPending;
    if (flush || !directoryPending) directoryPending = !putDirectory();
    if (flush && !directoryPending) logsPending = !putLogs();
    if (!warned && (directoryPending || logsPending)) {
      held = appended(held, "app", { at: held.at, text: "Some changes could not be saved locally. Sloperator will retry while it is open.", tone: "Bad" });
    }
  };
  return {
    unreadable,
    get: () => held,
    subscribe: (heard) => {
      hearers.add(heard);
      return () => { hearers.delete(heard); };
    },
    edit: (change) => {
      const next = change(held);
      if (next === held) return;
      held = next;
      save(false);
      for (const heard of hearers) heard();
    },
    flush: () => {
      const before = held;
      save(true);
      storage.retry?.();
      if (before === held) return;
      for (const heard of hearers) heard();
    },
  };
}

interface Unit<R, E, S> {
  readonly stored: (key: string) => Layer.Layer<R, E, KeyValueStore.KeyValueStore>;
  readonly parseState: (found: unknown) => S | undefined;
  readonly initial: S;
}
export type Cell<M> = ManagedRuntime.ManagedRuntime<M, unknown>;

function flips(names: readonly string[]): Array<ReadonlySet<string>> {
  const all = names.reduce<Array<Set<string>>>((sets, name) => [...sets, ...sets.map((set) => new Set([...set, name]))], [new Set()]);
  return all.toSorted((one, other) => one.size - other.size);
}

function fitted<S extends object>(parse: (found: unknown) => S | undefined, initial: S, raw: string, seed?: (loose: Loose) => Loose): S | undefined {
  const found = parsed(raw);
  if (!isLoose(found) || parse(found) !== undefined) return undefined;
  const loose = seed ? seed(found) : found;
  const missing = Object.entries(initial).filter(([name, value]) => !(name in loose) && typeof value === "boolean").map(([name]) => name);
  for (const flipped of flips(missing)) {
    const next = parse(Object.fromEntries(Object.entries(initial).map(([name, value]) => [name, name in loose ? loose[name] : flipped.has(name) ? !value : value])));
    if (next !== undefined) return next;
  }
  return undefined;
}

const boatSizes: readonly Boat.Size[] = ["Small", "Standard", "Large", "XLarge"];
const isBoatSize = (value: unknown): value is Boat.Size => typeof value === "string" && boatSizes.some((size) => size === value);

export interface World {
  readonly directory: Shelf;
  readonly github: Cell<GitHub.Machine>;
  readonly boat: Cell<Boat.Machine>;
  readonly queue: Cell<Queue.Machine>;
  readonly slop: Cell<Slop.Machine>;
  roster(this: void, provider: Provider): Cell<Roster.Machine>;
  account(this: void, id: string): Cell<Account.Machine>;
  box(this: void, id: string): Cell<Box.Machine>;
  project(this: void, id: string): Cell<Project.Machine>;
  pull(this: void, project: string, number: number): Cell<Pr.Machine>;
  issue(this: void, project: string, number: number): Cell<Issue.Machine>;
  ci(this: void, project: string, branch: string): Cell<Ci.Machine>;
  item(this: void, id: string): Cell<Item.Machine>;
  trace(this: void, id: string): Cell<Trace.Machine>;
  forget(this: void, prefix: string): Promise<void>;
}

export function worldOver(storage: Storage): World {
  const directory = shelfOver(storage);
  const store = KeyValueStore.layerStorage(() => storage);
  const cells = new Map<string, ManagedRuntime.ManagedRuntime<never, unknown>>();
  const cell = <R, E, S extends object>(key: string, unit: Unit<R, E, S>, seed?: (loose: Loose) => Loose, quarantine = false): Cell<R> => {
    const found = cells.get(key);
    if (found) return found as Cell<R>;
    const raw = storage.getItem(key) ?? "";
    if (raw !== "") {
      const decoded = parsed(raw);
      if (decoded === undefined || unit.parseState(decoded) === undefined) {
        const fit = fitted(unit.parseState, unit.initial, raw, seed);
        if (fit !== undefined) {
          trySet(storage, key, JSON.stringify(fit));
        } else if (quarantine) {
          if (raw.length <= maxCorruptBackupBytes) trySet(storage, corruptPrefix + key, raw);
          storage.removeItem(key);
          directory.edit((dir) => appended(dir, "app", { at: dir.at, text: `Reset unreadable stored state for ${key}`, tone: "Bad" }));
        }
      }
    }
    const made = ManagedRuntime.make(Layer.provide(unit.stored(key), store));
    cells.set(key, made);
    return made;
  };
  const uniqueStrings = (values: readonly string[]): string[] => [...new Set(values.filter((value) => value !== ""))];
  const githubSeed = (loose: Loose): Loose => {
    const active = typeof loose.active === "string" ? loose.active : "";
    const handles = Array.isArray(loose.handles) ? loose.handles : uniqueStrings([...directory.get().github.map((entry) => entry.handle), active]);
    const held = typeof loose.held === "number" && Number.isSafeInteger(loose.held) ? loose.held : handles.length;
    return { ...loose, handles, held: Math.max(held, active === "" ? 0 : 1), lapsed: Array.isArray(loose.lapsed) ? loose.lapsed : [] };
  };
  const rosterSeed = (provider: Provider) => (loose: Loose): Loose => {
    const active = typeof loose.active === "string" ? loose.active : "";
    const members = Array.isArray(loose.members) ? loose.members : uniqueStrings([...directory.get().accounts.filter((entry) => entry.provider === provider).map((entry) => entry.id), active]);
    return { ...loose, members };
  };
  const boxSeed = (loose: Loose): Loose => {
    if ("milliDollarSeconds" in loose) return loose;
    const upFor = typeof loose.upFor === "number" && Number.isSafeInteger(loose.upFor) && loose.upFor >= 0 ? loose.upFor : 0;
    const rate = isBoatSize(loose.size) ? Boat.milliDollarsPerHourOf(loose.size) : Boat.milliDollarsPerHourOf("Small");
    return { ...loose, milliDollarSeconds: upFor * rate };
  };
  const queueSeed = (loose: Loose): Loose => ({
    ...loose,
    ...("hold" in loose ? {} : { hold: "NotHeld" }),
    ...("traces" in loose ? {} : { traces: directory.get().contributor.traces }),
    ...("beat" in loose ? {} : { beat: Math.max(0, directory.get().contributor.at) }),
  });
  const providerSeed = (loose: Loose): Loose => (loose.provider === "Gemini" ? { ...loose, provider: "Antigravity" } : loose);
  const projectSeed = (loose: Loose): Loose => {
    const withProvider = providerSeed(loose);
    const legacyScope: CycleScope = typeof withProvider.account === "string" && withProvider.account !== "" ? "CycleAccount" : "CycleAll";
    return {
      ...withProvider,
      ...("cycleScope" in withProvider ? {} : { cycleScope: legacyScope }),
      ...("closePrompt" in withProvider ? {} : { closePrompt: "" }),
      ...("watchIssues" in withProvider ? {} : { watchIssues: false }),
      ...("issuePrompt" in withProvider ? {} : { issuePrompt: "" }),
      ...("guardedPolicy" in withProvider ? {} : { guardedPolicy: "GuardedInsiders" }),
      ...("handlingMode" in withProvider ? {} : { handlingMode: "FixAndMerge" }),
      ...(withProvider.followed === true && withProvider.model === "" && isProvider(withProvider.provider) ? { model: Project.defaultModel(withProvider.provider) } : {}),
    };
  };
  const withModel = {
    stored: Project.stored,
    initial: Project.initial,
    parseState: (found: unknown) => {
      const state = Project.parseState(found);
      return state?.followed && state.model === "" ? undefined : state;
    },
  };
  const ciSeed = (loose: Loose): Loose => (
    loose.health === "GaveUp" && typeof loose.attempts === "number" && loose.attempts < Ci.maxAttempts
      ? { ...loose, health: "Red" }
      : loose
  );
  const rosterFor = (provider: Provider): Cell<Roster.Machine> => {
    if (provider === "Antigravity" && storage.getItem("roster/Antigravity") === null) {
      const legacy = storage.getItem("roster/Gemini");
      if (legacy !== null) {
        if (cells.has("roster/Gemini") || !trySet(storage, "roster/Antigravity", legacy)) {
          return cell("roster/Gemini", Roster, rosterSeed(provider), true);
        }
        storage.removeItem("roster/Gemini");
      }
    }
    return cell(`roster/${provider}`, Roster, rosterSeed(provider), true);
  };
  const accountFor = (id: string): Cell<Account.Machine> => {
    const entry = directory.get().accounts.find((account) => account.id === id);
    if (!entry) return cell(`account/${id}`, Account, providerSeed, true);
    const initial: typeof Account.initial = { ...Account.initial, login: "Lapsed", provider: entry.provider };
    return cell(`account/${id}`, {
      initial,
      stored: (key) => Account.stored(key, initial),
      parseState: (found) => {
        const state = Account.parseState(found);
        return state?.provider === entry.provider && state.login !== "SignedOut" ? state : undefined;
      },
    }, providerSeed, true);
  };
  return {
    directory,
    github: cell("github", GitHub, githubSeed, true),
    boat: cell("boat", Boat),
    queue: cell("queue", Queue, queueSeed),
    slop: cell("slop", Slop),
    roster: rosterFor,
    account: accountFor,
    box: (id) => cell(`box/${id}`, Box, boxSeed),
    project: (id) => cell(`project/${id}`, withModel, projectSeed),
    pull: (project, number) => cell(`pull/${project}/${number}`, Pr, undefined, true),
    issue: (project, number) => cell(`issue/${project}/${number}`, Issue, undefined, true),
    ci: (project, branch) => cell(`ci/${project}/${branch}`, Ci, ciSeed, true),
    item: (id) => cell(`item/${id}`, Item, undefined, true),
    trace: (id) => cell(`trace/${id}`, Trace, undefined, true),
    forget: async (prefix) => {
      const under = prefix.endsWith("/") ? prefix : `${prefix}/`;
      const meant = (key: string) => key !== directoryKey && key !== unreadableKey && !key.startsWith(logPrefix) && (key === prefix || key.startsWith(under));
      for (const [key, found] of [...cells]) {
        if (!meant(key)) continue;
        cells.delete(key);
        await found.dispose();
      }
      for (const key of keysOf(storage)) if (meant(key)) storage.removeItem(key);
    },
  };
}
