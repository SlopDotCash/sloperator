// spec/app/github/index.md, "There is an active account whenever the person holds any"; spec/app/accounts/roster.md, "There is an active account whenever the person holds any, and the counts agree with it"; spec/app/maintainer/index.md, "Story: Follow a repository I maintain"; spec/app/maintainer/index.md, "Story: See that it is running"; spec/app/contributor/index.md, "Story: Contribute where it pays most"; spec/app/traces/index.md, "Story: Store my traces in slop.cash"; spec/app/boat/box.md, "Story: Run a job off my Mac"
import { actions, always, eventually, now } from "@antithesishq/bombadil";
import { extract } from "@antithesishq/bombadil/browser";
export * from "@antithesishq/bombadil/browser/defaults";

const ready = extract(({ document }) => document.querySelector('nav[aria-label="Areas"], nav[aria-label="Primary"]') !== null);

export const waitForMount = actions<"Wait">(() => ready.current ? [] : ["Wait"]);

export const navigationAppears = always(eventually(() => ready.current).within(5, "seconds"));

const agrees = extract(({ window, document }) => {
  interface Kept { readonly held: number; readonly active: string; readonly handles?: readonly string[]; readonly members?: readonly string[] }
  interface ProjectKept { readonly followed: boolean }
  interface QueueKept { readonly open: number; readonly dry: number; readonly current: string }
  interface TraceKept { readonly stage: string }
  interface BoxKept { readonly phase: string }
  interface Listed {
    readonly github?: readonly { readonly handle: string }[];
    readonly accounts?: readonly { readonly id: string; readonly provider: string }[];
    readonly projects?: readonly { readonly id: string }[];
    readonly funded?: readonly { readonly id: string }[];
    readonly traces?: readonly { readonly id: string }[];
    readonly boxes?: readonly { readonly id: string }[];
  }
  const read = (key: string): unknown => {
    try {
      const raw = (window as Window & { sloperatorRead?: (name: string) => string | null }).sloperatorRead?.(key) ?? null;
      return raw === null ? null : JSON.parse(raw);
    } catch {
      return null;
    }
  };
  const directory = read("directory") as Listed | null;
  const matches = (kept: Kept | null, names: readonly string[], set?: readonly string[]) =>
    (kept?.held ?? 0) === names.length
    && ((kept?.active ?? "") === "" || names.includes(kept?.active ?? ""))
    && (set === undefined || (set.length === names.length && names.every((name) => set.includes(name))));
  const github = read("github") as Kept | null;
  const projects = directory?.projects ?? [];
  const funded = directory?.funded ?? [];
  const traces = directory?.traces ?? [];
  const boxes = directory?.boxes ?? [];
  const queue = read("queue") as QueueKept | null;
  return {
    observed: !document.querySelector('nav[aria-label="Areas"]') || ("sloperatorRead" in window && typeof window.sloperatorRead === "function"),
    github: matches(github, (directory?.github ?? []).map((entry) => entry.handle), github?.handles),
    accounts: ["Claude", "ChatGPT", "Grok", "Antigravity"].every((provider) => {
      const roster = read(`roster/${provider}`) as Kept | null;
      return matches(roster, (directory?.accounts ?? []).filter((entry) => entry.provider === provider).map((entry) => entry.id), roster?.members);
    }),
    projects: projects.every((entry) => {
      const state = read(`project/${entry.id}`) as ProjectKept | null;
      return state === null || state.followed;
    }),
    contributor: queue === null || (queue.open + queue.dry === funded.length && (queue.current === "" || funded.some((entry) => entry.id === queue.current))),
    traces: traces.every((entry) => {
      const state = read(`trace/${entry.id}`) as TraceKept | null;
      return state === null || state.stage !== "NoTrace";
    }),
    boxes: boxes.every((entry) => {
      const state = read(`box/${entry.id}`) as BoxKept | null;
      return state === null || ["NoBox", "Starting", "Idle", "Busy", "Stopping"].includes(state.phase);
    }),
  };
});

const pullTabs = extract(({ document, window }) => {
  interface PullKept { readonly stage: string }
  interface ProjectsKept { readonly projects?: readonly { readonly id: string; readonly pulls?: readonly { readonly number: number }[] }[] }
  const read = (key: string): unknown => {
    try {
      return JSON.parse((window as Window & { sloperatorRead?: (name: string) => string | null }).sloperatorRead?.(key) ?? "null");
    } catch {
      return null;
    }
  };
  const id = document.querySelector("section[aria-label]")?.getAttribute("aria-label") ?? "";
  if (!document.querySelector('[id$="-tab-inProgress"]') || id === "") return { shown: false, agrees: true };
  const count = (name: string) => Number(document.querySelector(`[id$="-tab-${name}"] .tabular-nums`)?.textContent ?? "NaN");
  const directory = read("directory") as ProjectsKept | null;
  const stages: string[] = (directory?.projects?.find((entry) => entry.id === id)?.pulls ?? []).map((pull) => (read(`pull/${id}/${pull.number}`) as PullKept | null)?.stage ?? "Unseen");
  const merged = stages.filter((stage) => stage === "Merged" || stage === "MergedExternally").length;
  const closed = stages.filter((stage) => stage === "Closed").length;
  const open = stages.filter((stage) => !["Unseen", "Merged", "MergedExternally", "Closed"].includes(stage)).length;
  return { shown: true, agrees: count("inProgress") === open && count("merged") === merged && count("closed") === closed };
});

export const pullRequestTabsAgreeWithTheirStages = always(now(() => pullTabs.current.shown).implies(eventually(() => pullTabs.current.agrees).within(5, "seconds")));

export const observesTheRunningApp = always(() => agrees.current.observed);

export const everyGitHubAccountHeldIsListed = always(() => agrees.current.github);

export const everySubscriptionAccountHeldIsListed = always(() => agrees.current.accounts);

export const everyFollowedProjectIsTracked = always(() => agrees.current.projects);

export const everyFundedProjectAgreesWithQueue = always(() => agrees.current.contributor);

export const everyListedTraceExists = always(() => agrees.current.traces);

export const everyListedBoxIsValid = always(() => agrees.current.boxes);
