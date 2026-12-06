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
import * as Pr from "../gen/app__maintainer__pr.effect.vibe";
import * as Slop from "../gen/app__slop.effect.vibe";
import * as Trace from "../gen/app__traces.effect.vibe";

const Provider = Schema.Literals(["Claude", "ChatGPT", "Grok", "Gemini"]);
const AccountEntry = Schema.Struct({ id: Schema.String, provider: Provider, label: Schema.String, plan: Schema.String });
const GitHubEntry = Schema.Struct({ handle: Schema.String, name: Schema.String, via: Schema.Literals(["Device", "Cli"]) });
const PullEntry = Schema.Struct({ number: Schema.Number, title: Schema.String, author: Schema.String, url: Schema.String, branch: Schema.String, sha: Schema.String });
const ProjectEntry = Schema.Struct({ id: Schema.String, pulls: Schema.Array(PullEntry), doing: Schema.String });
const ItemEntry = Schema.Struct({ id: Schema.String, title: Schema.String, url: Schema.String });
const FundedEntry = Schema.Struct({ id: Schema.String, repo: Schema.String, pool: Schema.Number, context: Schema.String, items: Schema.Array(ItemEntry), doing: Schema.String });
const BoxEntry = Schema.Struct({ id: Schema.String, name: Schema.String });
const TraceEntry = Schema.Struct({ id: Schema.String, project: Schema.String, pull: Schema.Number, at: Schema.Number, bytes: Schema.Number });
const LogLine = Schema.Struct({ at: Schema.Number, text: Schema.String, tone: Schema.Literals(["Plain", "Good", "Bad"]) });
const Pairing = Schema.Struct({ code: Schema.String, url: Schema.String });
const Directory = Schema.Struct({
  accounts: Schema.Array(AccountEntry),
  github: Schema.Array(GitHubEntry),
  githubClient: Schema.String,
  pairing: Schema.Struct({ github: Pairing, slop: Pairing }),
  projects: Schema.Array(ProjectEntry),
  funded: Schema.Array(FundedEntry),
  boxes: Schema.Array(BoxEntry),
  traces: Schema.Array(TraceEntry),
  logs: Schema.Record(Schema.String, Schema.Array(LogLine)),
});

export type Provider = typeof Provider.Type;
export type AccountEntry = typeof AccountEntry.Type;
export type GitHubEntry = typeof GitHubEntry.Type;
export type PullEntry = typeof PullEntry.Type;
export type ProjectEntry = typeof ProjectEntry.Type;
export type ItemEntry = typeof ItemEntry.Type;
export type FundedEntry = typeof FundedEntry.Type;
export type BoxEntry = typeof BoxEntry.Type;
export type TraceEntry = typeof TraceEntry.Type;
export type LogLine = typeof LogLine.Type;
export type Pairing = typeof Pairing.Type;
export type Directory = typeof Directory.Type;

export const nothingPaired: Pairing = { code: "", url: "" };
export const logLimit = 400;

const emptyDirectory: Directory = {
  accounts: [], github: [], githubClient: "", pairing: { github: nothingPaired, slop: nothingPaired },
  projects: [], funded: [], boxes: [], traces: [], logs: {},
};

const directoryKey = "directory";
const decodeDirectory = Schema.decodeUnknownOption(Schema.fromJsonString(Directory));

export interface Shelf {
  get(this: void): Directory;
  subscribe(this: void, heard: () => void): () => void;
  edit(this: void, change: (directory: Directory) => Directory): void;
}

function shelfOver(storage: Storage): Shelf {
  let held = Option.getOrElse(decodeDirectory(storage.getItem(directoryKey) ?? ""), () => emptyDirectory);
  const hearers = new Set<() => void>();
  return {
    get: () => held,
    subscribe: (heard) => {
      hearers.add(heard);
      return () => { hearers.delete(heard); };
    },
    edit: (change) => {
      held = change(held);
      try { storage.setItem(directoryKey, JSON.stringify(held)); } catch { held = { ...held, logs: {} }; }
      for (const heard of hearers) heard();
    },
  };
}

type Kept<R, E> = (key: string) => Layer.Layer<R, E, KeyValueStore.KeyValueStore>;
export type Cell<M> = ManagedRuntime.ManagedRuntime<M, unknown>;

export interface World {
  readonly directory: Shelf;
  readonly roster: Cell<Roster.Machine>;
  readonly github: Cell<GitHub.Machine>;
  readonly boat: Cell<Boat.Machine>;
  readonly queue: Cell<Queue.Machine>;
  readonly slop: Cell<Slop.Machine>;
  account(this: void, id: string): Cell<Account.Machine>;
  box(this: void, id: string): Cell<Box.Machine>;
  project(this: void, id: string): Cell<Project.Machine>;
  pull(this: void, project: string, number: number): Cell<Pr.Machine>;
  ci(this: void, project: string, branch: string): Cell<Ci.Machine>;
  item(this: void, id: string): Cell<Item.Machine>;
  trace(this: void, id: string): Cell<Trace.Machine>;
  forget(this: void, prefix: string): Promise<void>;
}

export function worldOver(storage: Storage): World {
  const store = KeyValueStore.layerStorage(() => storage);
  const cells = new Map<string, ManagedRuntime.ManagedRuntime<never, unknown>>();
  const cell = <R, E>(key: string, kept: Kept<R, E>): Cell<R> => {
    const found = cells.get(key);
    if (found) return found as Cell<R>;
    const made = ManagedRuntime.make(Layer.provide(kept(key), store));
    cells.set(key, made);
    return made;
  };
  return {
    directory: shelfOver(storage),
    roster: cell("roster", Roster.stored),
    github: cell("github", GitHub.stored),
    boat: cell("boat", Boat.stored),
    queue: cell("queue", Queue.stored),
    slop: cell("slop", Slop.stored),
    account: (id) => cell(`account/${id}`, Account.stored),
    box: (id) => cell(`box/${id}`, Box.stored),
    project: (id) => cell(`project/${id}`, Project.stored),
    pull: (project, number) => cell(`pull/${project}/${number}`, Pr.stored),
    ci: (project, branch) => cell(`ci/${project}/${branch}`, Ci.stored),
    item: (id) => cell(`item/${id}`, Item.stored),
    trace: (id) => cell(`trace/${id}`, Trace.stored),
    forget: async (prefix) => {
      for (const [key, found] of cells) {
        if (!key.startsWith(prefix)) continue;
        cells.delete(key);
        await found.dispose();
        storage.removeItem(key);
      }
    },
  };
}
