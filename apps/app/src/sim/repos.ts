import type { Ask, Command } from "../host.vibe";
import type { MergeMethod } from "../repo.vibe";
import { isOAuthToken, tokenLogin, type SimGitHub } from "./github.ts";
import { answered, bearer, ran, sentJson, type Part } from "./part.ts";

export type Fate = "pass" | "fail" | "startup_failure" | "cancelled";
export type Round = "approve" | "fix" | "author" | "refuse" | "close";
export type May = "admin" | "push" | "pull";

export interface SimCommit {
  sha: string;
  at: number;
  fate: Fate;
  event?: string;
  staleCheckFailure?: boolean;
  parents?: string[];
  changedFiles?: string[];
}

export interface SimReview {
  readonly login: string;
  readonly type?: "User" | "Bot";
  readonly state: "COMMENTED" | "APPROVED" | "CHANGES_REQUESTED" | "DISMISSED";
  readonly body?: string;
  readonly commit_id?: string;
}

export interface SimPull {
  number: number;
  title: string;
  body: string;
  author: string;
  association: "OWNER" | "MEMBER" | "COLLABORATOR" | "CONTRIBUTOR" | "FIRST_TIME_CONTRIBUTOR" | "NONE";
  branch: string;
  headRepo: string;
  base: string;
  draft: boolean;
  files: string[];
  renamed: Record<string, string>;
  held: boolean;
  arrives: number;
  pushes: SimCommit[];
  reviews: SimReview[];
  rounds: Round[];
  reviewed: number;
  fixable: boolean;
  canModify: boolean;
  refusal: string;
  mergeStatus?: number;
  mergeable?: boolean | null;
  mergeableState?: string;
  closeReason?: string;
  staleBase?: boolean;
  mergeBaseConflict?: boolean;
  baseRaces?: number;
  state: "open" | "merged" | "closed";
}

export type SimIssueOutcome = "fix_bug" | "not_a_bug" | "needs_human" | "out_of_scope" | "already_handled";

export interface SimIssueComment {
  readonly id?: number;
  readonly author: string;
  readonly body: string;
  readonly createdAt?: string;
  readonly type?: "User" | "Bot";
}

export interface SimIssue {
  number: number;
  title: string;
  body: string;
  author: string;
  labels: string[];
  state?: "open" | "closed";
  comments?: SimIssueComment[];
  updatedAt?: string;
  triageOutcome?: SimIssueOutcome;
  fixable?: boolean;
  fixFiles?: string[];
  assignees?: string[];
  association?: SimPull["association"];
}

export interface SimStatus {
  state: string;
  total_count: number;
  statuses?: readonly unknown[];
}

export interface SimRepo {
  id: string;
  base: string;
  isPrivate: boolean;
  license: string;
  may: Record<string, May>;
  files: Record<string, string>;
  branchFiles: Record<string, Record<string, string>>;
  untracked: string[];
  ignored: string[];
  pulls: SimPull[];
  branches: Record<string, SimCommit[]>;
  issues: SimIssue[];
  ciSeconds: number;
  checksStartAfter?: number;
  fixable: boolean;
  merges: MergeMethod[];
  workflows: string[];
  checks: number;
  legs: number;
  status: SimStatus;
  oauthRestricted?: boolean;
  ciFixFiles?: string[];
}

export interface SimBranch {
  head: string;
  lineage: string[];
}

export interface SimCopy {
  repo: string;
  fetched: string;
  head: string;
  branch: string;
  dirty: boolean;
  merging?: boolean;
  changedFiles?: string[];
  reached: string[];
  lineage: string[];
  readonly branches: Record<string, SimBranch>;
}

export interface SimSaid {
  repo: string;
  number: number;
  body: string;
}

export interface SimRepos {
  origin: number | undefined;
  minted: number;
  limited: boolean;
  readonly repos: Map<string, SimRepo>;
  readonly copies: Map<string, SimCopy>;
  readonly said: SimSaid[];
  readonly messages: Map<string, string>;
  readonly parentsOf: Map<string, string[]>;
}

export function mint(state: SimRepos): string {
  state.minted += 1;
  let seed = state.minted * 2654435761;
  let sha = "";
  while (sha.length < 40) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    sha += seed.toString(16).padStart(8, "0");
  }
  return sha.slice(0, 40);
}

export function simPull(state: SimRepos, pull: Partial<SimPull> & Pick<SimPull, "number" | "title">, repo: string): SimPull {
  const arrives = pull.arrives ?? 0;
  return {
    body: "", author: "ada-at-work", association: "COLLABORATOR", branch: `change-${pull.number}`, headRepo: repo, base: "main", draft: false, files: ["src/mill.ts"], renamed: {}, held: false, arrives,
    pushes: [{ sha: mint(state), at: arrives, fate: "pass" }], reviews: [], rounds: ["approve"], reviewed: 0, fixable: true, canModify: true, refusal: "", state: "open", ...pull,
  };
}

export function simRepo(state: SimRepos, repo: Partial<SimRepo> & Pick<SimRepo, "id">): SimRepo {
  const made: SimRepo = {
    base: "main", isPrivate: false, license: "MIT", may: { "ada-lovelace": "admin" }, pulls: [], issues: [], ciSeconds: 60, fixable: true, merges: ["merge", "squash", "rebase"], workflows: [], checks: 0, legs: 1,
    files: { "README.md": `# ${repo.id}\n\nRun \`pnpm test\` before you push.\n`, "CONTRIBUTING.md": "One change per pull request. Tests for every fix.\n" },
    branchFiles: {}, untracked: [], ignored: [],
    branches: { main: [{ sha: mint(state), at: -3600, fate: "pass" }] },
    status: { state: "pending", total_count: 0, statuses: [] },
    ...repo,
  };
  state.repos.set(made.id, made);
  return made;
}

export function simRepos(): SimRepos {
  const state: SimRepos = { origin: undefined, minted: 0, limited: false, repos: new Map(), copies: new Map(), said: [], messages: new Map(), parentsOf: new Map() };
  const engine = simRepo(state, {
    id: "ada-lovelace/difference-engine",
    may: { "ada-lovelace": "admin", "ada-at-work": "push" },
    files: {
      "README.md": "# Difference Engine\n\nA mechanical calculator for polynomial tables. `pnpm test` runs the column tests.\n",
      "CONTRIBUTING.md": "Keep each pull request to one change. Every fix needs a test that fails without it.\n",
      "AGENTS.md": "Never edit generated tables by hand. Squash before merging.\n",
      "vibestack.json": JSON.stringify({ remote: { memoryGb: 6, commands: { test: { memoryGb: 7 } } } }),
    },
    issues: [
      { number: 38, title: "Carry is lost past the 31st digit", body: "Adding 1 to thirty-one nines gives zero.", author: "charles-b", labels: ["bug"], triageOutcome: "fix_bug", fixFiles: ["src/adder.ts", "test/adder.test.ts"] },
      {
        number: 39,
        title: "Rotate HSM signing key on release machine",
        body: "Release signing fails because the physical hardware token expired.",
        author: "ada-at-work",
        labels: ["bug"],
        comments: [
          {
            id: 1,
            author: "ada-lovelace",
            body: "Sloperator triaged this issue: needs human intervention (requires physical HSM hardware key access).\n\n<!-- sloperator:issue:needs-human -->",
            createdAt: "2026-01-01T00:00:00Z",
          },
        ],
      },
      { number: 40, title: "Print tables as CSV", body: "The printer only writes fixed-width text.", author: "mary-s", labels: ["enhancement"], triageOutcome: "not_a_bug" },
    ],
  });
  engine.branches.main?.push({ sha: mint(state), at: 300, fate: "fail" });
  const stranger = "charles-b/difference-engine";
  engine.pulls.push(
    simPull(state, { number: 41, title: "Fix carry propagation in the adder", files: ["src/adder.ts", "test/adder.test.ts"] }, engine.id),
    simPull(state, { number: 42, title: "Add a Bernoulli number example", author: "charles-b", association: "CONTRIBUTOR", headRepo: stranger, branch: "bernoulli", arrives: 20, rounds: ["fix", "approve"], files: ["examples/bernoulli.ts"] }, engine.id),
    simPull(state, { number: 43, title: "Cache dependencies in CI", arrives: 45, files: [".github/workflows/ci.yml"] }, engine.id),
    simPull(state, { number: 44, title: "Rewrite the mill in COBOL", author: "mary-s", association: "FIRST_TIME_CONTRIBUTOR", headRepo: "mary-s/difference-engine", branch: "cobol", arrives: 90, rounds: ["refuse"], files: ["src/mill.cbl"] }, engine.id),
    simPull(state, { number: 45, title: "Tidy the punch-card reader", arrives: 180, rounds: Array.from({ length: 11 }, () => "fix" as const), files: ["src/reader.ts"] }, engine.id),
    simPull(state, { number: 46, title: "Round half to even in the printer", arrives: 420, files: ["src/printer.ts"], refusal: "At least 1 approving review is required by reviewers with write access." }, engine.id),
    simPull(state, { number: 48, title: "Add promotional links to README", author: "spam-bot", association: "NONE", headRepo: "spam-bot/difference-engine", branch: "promo", arrives: 15, rounds: ["close"], closeReason: "useless", files: ["README.md"] }, engine.id),
  );
  const moving = simPull(state, { number: 47, title: "Name the columns", arrives: 600, files: ["src/columns.ts"] }, engine.id);
  moving.pushes.push({ sha: mint(state), at: 640, fate: "pass" });
  engine.pulls.push(moving);
  const mill = simRepo(state, { id: "analytical-engines/mill", may: { "ada-at-work": "admin", "ada-lovelace": "push" }, isPrivate: true });
  mill.pulls.push(
    simPull(state, { number: 7, title: "Store variables on cards", author: "ada-lovelace", arrives: 30, rounds: ["fix", "approve"], files: ["src/store.ts"] }, mill.id),
    simPull(state, { number: 8, title: "Loop over a card deck", author: "ada-lovelace", arrives: 240, files: ["src/loop.ts"] }, mill.id),
  );
  simRepo(state, { id: "grace-hopper/flow-matic", may: { "grace-hopper": "admin" } });
  simRepo(state, { id: "babbage/notes", may: { "ada-lovelace": "pull", "ada-at-work": "pull" } });
  return state;
}

export function repoNamed(state: SimRepos, id: string): SimRepo | undefined {
  return state.repos.get(id) ?? [...state.repos.values()].find((repo) => repo.id.toLowerCase() === id.toLowerCase());
}

export const since = (state: SimRepos, at: number): number => {
  state.origin ??= at;
  return Math.floor((at - state.origin) / 1000);
};
const latest = (commits: readonly SimCommit[], now: number): SimCommit | undefined => commits.filter((commit) => commit.at <= now).at(-1);
const urlOf = (repo: SimRepo, number: number): string => `https://github.com/${repo.id}/pull/${number}`;
const arrived = (repo: SimRepo, now: number): SimPull[] => repo.pulls.filter((pull) => pull.arrives <= now);
const missing = answered({ message: "Not Found" }, 404);
const perPage = 100;
const refusedMethods: Record<MergeMethod, string> = {
  merge: "Merge commits are not allowed on this repository.",
  squash: "Squash merges are not allowed on this repository.",
  rebase: "Rebase merges are not allowed on this repository.",
};

function paged<T>(items: readonly T[], url: URL): T[] {
  const size = Math.min(perPage, Number(url.searchParams.get("per_page") ?? "30") || 30);
  const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);
  return items.slice((page - 1) * size, page * size);
}

const upTo = (commits: readonly SimCommit[], sha: string, now: number): string[] => {
  const reached = commits.filter((commit) => commit.at <= now);
  const at = reached.findIndex((commit) => commit.sha === sha);
  return reached.slice(0, at + 1).map((commit) => commit.sha);
};

const conclusionOf = (fate: Fate): string => (
  fate === "pass" ? "success" : fate === "startup_failure" ? "startup_failure" : fate === "cancelled" ? "cancelled" : "failure"
);

interface RunEntry {
  readonly scope: string;
  readonly sha: string;
  readonly primary: boolean;
}

interface RunRegistry {
  next: number;
  readonly byKey: Map<string, number>;
  readonly byId: Map<number, RunEntry>;
}

const runRegistries = new WeakMap<SimRepo, RunRegistry>();

function registryOf(repo: SimRepo): RunRegistry {
  let reg = runRegistries.get(repo);
  if (!reg) {
    reg = { next: 9000, byKey: new Map(), byId: new Map() };
    runRegistries.set(repo, reg);
  }
  return reg;
}

function runIdFor(repo: SimRepo, scope: string, sha: string, workflow: string, primary: boolean): number {
  const reg = registryOf(repo);
  const key = `${scope}\0${sha}\0${workflow}`;
  const existing = reg.byKey.get(key);
  if (existing !== undefined) return existing;
  const id = reg.next;
  reg.next += 1;
  reg.byKey.set(key, id);
  reg.byId.set(id, { scope, sha, primary });
  return id;
}

const checksStarted = (repo: SimRepo, commit: SimCommit, now: number) => now >= commit.at + (repo.checksStartAfter ?? 0);

function previousAttempt(repo: SimRepo, commit: SimCommit) {
  const branch = Object.keys(repo.branches).find((name) => repo.branches[name]?.includes(commit));
  const pull = repo.pulls.find((item) => item.pushes.includes(commit));
  const scope = pull ? `pr:${pull.number}` : `branch:${branch ?? repo.base}`;
  const id = runIdFor(repo, scope, commit.sha, "test", true);
  return {
    name: "test", status: "completed", conclusion: "failure", completed_at: "2026-01-01T00:00:00Z",
    html_url: `https://github.com/${repo.id}/actions/runs/${id}/job/1`,
  };
}

function runsOf(repo: SimRepo, scope: string, commit: SimCommit, now: number, held: boolean): Record<string, unknown>[] {
  if (!checksStarted(repo, commit, now)) return [];
  const done = now >= commit.at + repo.ciSeconds;
  const run = (name: string, workflowId: number, primary: boolean, fate: Fate) => {
    const id = runIdFor(repo, scope, commit.sha, name, primary);
    return {
      id, workflow_id: workflowId, name, event: commit.event ?? (scope.startsWith("pr:") ? "pull_request" : "push"), head_sha: commit.sha, status: held || done ? "completed" : "in_progress",
      ...(primary && commit.staleCheckFailure ? { run_attempt: 2, run_started_at: "2026-01-01T00:01:00Z" } : {}),
      conclusion: held ? "action_required" : done ? conclusionOf(fate) : null, html_url: `https://github.com/${repo.id}/actions/runs/${id}`,
    };
  };
  return [run("test", 1, true, commit.fate), ...repo.workflows.map((name, index) => run(name, index + 2, false, "pass"))].reverse();
}

function commitOf(repo: SimRepo, sha: string): SimCommit | undefined {
  return [...repo.pulls.flatMap((pull) => pull.pushes), ...Object.values(repo.branches).flat()].find((commit) => commit.sha === sha);
}

function fateOfRun(repo: SimRepo, runId: number): Fate {
  const entry = registryOf(repo).byId.get(runId);
  if (!entry) return "fail";
  if (!entry.primary) return "pass";
  if (entry.scope.startsWith("pr:")) {
    const num = Number(entry.scope.slice(3));
    const pull = repo.pulls.find((found) => found.number === num);
    return pull?.pushes.find((commit) => commit.sha === entry.sha)?.fate ?? "fail";
  }
  if (entry.scope.startsWith("branch:")) {
    const branch = entry.scope.slice(7);
    return (repo.branches[branch] ?? []).find((commit) => commit.sha === entry.sha)?.fate ?? "fail";
  }
  return "fail";
}

function shown(repo: SimRepo, pull: SimPull, now: number): Record<string, unknown> {
  const head = latest(pull.pushes, now);
  return {
    number: pull.number, title: pull.title, body: pull.body, html_url: urlOf(repo, pull.number), draft: pull.draft, state: pull.state === "open" ? "open" : "closed",
    user: { login: pull.author, type: "User" }, author_association: pull.association,
    head: { sha: head?.sha ?? "", ref: pull.branch, repo: { full_name: pull.headRepo } }, base: { ref: pull.base },
  };
}

function diffForPull(pull: SimPull): string {
  return pull.files.map((file) => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1,2 @@\n+// PR #${pull.number}: ${pull.title}\n`).join("");
}

const shownAlone = (repo: SimRepo, pull: SimPull, now: number): Record<string, unknown> => ({
  ...shown(repo, pull, now),
  merged: pull.state === "merged",
  maintainer_can_modify: pull.headRepo !== repo.id && pull.canModify,
  ...(pull.mergeable !== undefined ? { mergeable: pull.mergeable } : {}),
  ...(pull.mergeableState !== undefined ? { mergeable_state: pull.mergeableState } : {}),
});

export function validPullTarget(state: SimRepos, repo: SimRepo, now: number, sent: unknown): boolean {
  if (typeof sent !== "object" || sent === null || !("head" in sent) || typeof sent.head !== "string" || !("base" in sent) || typeof sent.base !== "string") return false;
  const [owner, branch] = sent.head.includes(":") ? sent.head.split(":") : [repo.id.split("/")[0], sent.head];
  const headRepo = `${owner ?? ""}/${repo.id.split("/")[1] ?? ""}`;
  return latest(state.repos.get(headRepo)?.branches[branch ?? ""] ?? [], now) !== undefined;
}

function open(state: SimRepos, repo: SimRepo, login: string, now: number, sent: unknown): SimPull | undefined {
  if (!validPullTarget(state, repo, now, sent) || typeof sent !== "object" || sent === null || !("head" in sent) || typeof sent.head !== "string" || !("base" in sent) || typeof sent.base !== "string") return undefined;
  const [owner, branch] = sent.head.includes(":") ? sent.head.split(":") : [repo.id.split("/")[0], sent.head];
  const headRepo = `${owner ?? ""}/${repo.id.split("/")[1] ?? ""}`;
  const head = latest(state.repos.get(headRepo)?.branches[branch ?? ""] ?? [], now);
  if (!head) return undefined;
  const pull = simPull(state, {
    number: Math.max(50, ...repo.pulls.map((found) => found.number)) + 1,
    title: "title" in sent && typeof sent.title === "string" ? sent.title : "Untitled",
    body: "body" in sent && typeof sent.body === "string" ? sent.body : "",
    author: login, association: repo.may[login] && repo.may[login] !== "pull" ? "COLLABORATOR" : "CONTRIBUTOR", branch: branch ?? "", headRepo, base: sent.base,
    arrives: now, pushes: [{ ...head, at: now }], files: head.changedFiles && head.changedFiles.length > 0 ? [...head.changedFiles] : ["src/fix.ts"],
  }, repo.id);
  repo.pulls.push(pull);
  return pull;
}

function merge(state: SimRepos, repo: SimRepo, pull: SimPull, now: number, sent: unknown): ReturnType<typeof answered> {
  const sha = typeof sent === "object" && sent !== null && "sha" in sent ? sent.sha : undefined;
  const asked = typeof sent === "object" && sent !== null && "merge_method" in sent ? sent.merge_method : "merge";
  const method = repo.merges.find((allowed) => allowed === asked);
  if (pull.state !== "open") return answered({ message: "Pull Request is not mergeable" }, 405);
  if (!method) return answered({ message: refusedMethods[asked === "squash" || asked === "rebase" ? asked : "merge"] }, 405);
  if (sha !== latest(pull.pushes, now)?.sha) return answered({ message: "Head branch was modified. Review and try the merge again." }, 409);
  if (pull.refusal !== "") return answered({ message: pull.refusal }, pull.mergeStatus ?? 405);
  if ((pull.baseRaces ?? 0) > 0) {
    pull.baseRaces = (pull.baseRaces ?? 0) - 1;
    return answered({ message: "Base branch was modified. Review and try the merge again." }, 405);
  }
  pull.state = "merged";
  const landed = mint(state);
  (repo.branches[pull.base] ??= []).push({ sha: landed, at: now, fate: "pass" });
  return answered({ merged: true, sha: landed, message: "Pull Request successfully merged" });
}

function reviewStateOf(sent: unknown): SimReview["state"] {
  const event = typeof sent === "object" && sent !== null && "event" in sent && typeof sent.event === "string" ? sent.event : "";
  if (event === "APPROVE") return "APPROVED";
  if (event === "REQUEST_CHANGES") return "CHANGES_REQUESTED";
  return "COMMENTED";
}

function shownIssue(repo: SimRepo, issue: SimIssue): Record<string, unknown> {
  return {
    number: issue.number,
    title: issue.title,
    body: issue.body,
    state: issue.state ?? "open",
    html_url: `https://github.com/${repo.id}/issues/${issue.number}`,
    user: { login: issue.author, type: "User" },
    author_association: issue.association ?? "CONTRIBUTOR",
    comments: (issue.comments ?? []).length,
    updated_at: issue.updatedAt ?? "2026-01-01T00:00:00Z",
    assignees: (issue.assignees ?? []).map((assignee) => ({ login: assignee, type: "User" })),
    labels: issue.labels.map((label) => ({ name: label })),
  };
}

export function gitHubRepos(github: SimGitHub, state: SimRepos): Part {
  const answer = (ask: Ask, at: number) => {
    const url = new URL(ask.url);
    if (url.origin !== "https://api.github.com") return undefined;
    const token = bearer(ask);
    const login = tokenLogin(github, token);
    const now = since(state, at);
    if (state.limited) return answered({ message: "API rate limit exceeded for user." }, 403, { "x-ratelimit-remaining": "0" });
    if (url.pathname === "/user/repos") {
      if (!login) return answered({ message: "Bad credentials" }, 401);
      return answered(paged([...state.repos.values()].filter((repo) => repo.may[login]).map((repo) => ({
        full_name: repo.id, default_branch: repo.base, private: repo.isPrivate,
        permissions: { admin: repo.may[login] === "admin", maintain: repo.may[login] === "admin", push: repo.may[login] !== "pull", pull: true },
      })), url));
    }
    const [, root, owner, name, ...rest] = url.pathname.split("/");
    if (root !== "repos") return undefined;
    const repo = repoNamed(state, `${owner ?? ""}/${name ?? ""}`);
    const path = rest.join("/");
    if (path === "license" && ask.method === "GET") {
      if (!repo || (repo.isPrivate && !(login && repo.may[login])) || repo.license === "") return missing;
      return answered({ license: { spdx_id: repo.license } });
    }
    if (!login) return answered({ message: "Bad credentials" }, 401);
    if (!repo || (repo.isPrivate && !repo.may[login])) return missing;
    if (repo.oauthRestricted && isOAuthToken(token) && (ask.method !== "GET" || repo.isPrivate)) {
      return answered({
        message: `Although you appear to have the correct authorization credentials, the \`${owner ?? ""}\` organization has enabled OAuth App access restrictions, meaning that data access to third-parties is limited. For more information on these restrictions, including how to enable this app, visit https://docs.github.com/articles/restricting-access-to-your-organization-s-data/`,
      }, 403);
    }
    const writes = repo.may[login] === "admin" || repo.may[login] === "push";
    const pull = rest[0] === "pulls" || rest[0] === "issues" ? arrived(repo, now).find((found) => String(found.number) === rest[1]) : undefined;
    if (path === "" && ask.method === "GET") {
      const merges = writes ? { allow_merge_commit: repo.merges.includes("merge"), allow_squash_merge: repo.merges.includes("squash"), allow_rebase_merge: repo.merges.includes("rebase") } : {};
      return answered({ full_name: repo.id, default_branch: repo.base, private: repo.isPrivate, permissions: { admin: repo.may[login] === "admin", maintain: repo.may[login] === "admin", push: writes, pull: true }, ...merges });
    }
    if (rest[0] === "branches" && rest.length >= 2 && ask.method === "GET") {
      const branch = rest.slice(1).join("/");
      const head = latest(repo.branches[branch] ?? [], now);
      return head ? answered({ name: branch, commit: { sha: head.sha } }) : missing;
    }
    if (rest[0] === "git" && rest[1] === "ref" && rest[2] === "heads" && rest.length >= 4 && ask.method === "GET") {
      const branch = rest.slice(3).join("/");
      const head = latest(repo.branches[branch] ?? [], now);
      return head ? answered({ ref: `refs/heads/${branch}`, object: { sha: head.sha, type: "commit" } }) : missing;
    }
    if (rest[0] === "commits" && rest.length === 2 && ask.method === "GET") {
      const ref = decodeURIComponent(rest[1] ?? "");
      const head = latest(repo.branches[ref] ?? [], now) ?? commitOf(repo, ref);
      return head ? answered({ sha: head.sha }) : answered({ message: `No commit found for SHA: ${ref}`, status: "422" }, 422);
    }
    if (path === "pulls" && ask.method === "GET") return answered(paged(arrived(repo, now).filter((found) => found.state === "open").map((found) => shown(repo, found, now)), url));
    if (path === "pulls" && ask.method === "POST") {
      const made = open(state, repo, login, now, sentJson(ask));
      return made ? answered(shownAlone(repo, made, now), 201) : answered({ message: "Validation Failed" }, 422);
    }
    if (path === "forks" && ask.method === "POST") {
      const forkId = `${login}/${name ?? ""}`;
      const existing = state.repos.get(forkId);
      if (existing) return answered({ full_name: existing.id }, 202);
      const branches = Object.fromEntries(Object.entries(repo.branches).map(([branch, commits]) => [branch, commits.map((commit) => ({ ...commit }))]));
      const copy = simRepo(state, { ...repo, id: forkId, may: { [login]: "admin" }, pulls: [], issues: [], files: { ...repo.files }, branchFiles: {}, branches });
      return answered({ full_name: copy.id }, 202);
    }
    if (path === "issues" && ask.method === "GET") {
      const wantedState = url.searchParams.get("state") ?? "open";
      const matching = repo.issues.filter((issue) => wantedState === "all" || (issue.state ?? "open") === wantedState);
      return answered(paged(matching.map((issue) => shownIssue(repo, issue)), url));
    }
    if (rest[0] === "issues" && rest.length >= 2) {
      const matchedIssue = repo.issues.find((found) => String(found.number) === rest[1]);
      if (matchedIssue) {
        if (rest.length === 2 && ask.method === "GET") return answered(shownIssue(repo, matchedIssue));
        if (rest[2] === "comments" && ask.method === "GET") {
          const items = (matchedIssue.comments ?? []).map((comment, index) => ({
            id: comment.id ?? index + 1,
            user: { login: comment.author, type: comment.type ?? "User" },
            body: comment.body,
            created_at: comment.createdAt ?? "2026-01-01T00:00:00Z",
          }));
          return answered(paged(items, url));
        }
        if (rest[2] === "comments" && ask.method === "POST") {
          const sent = sentJson(ask);
          const body = typeof sent === "object" && sent !== null && "body" in sent && typeof sent.body === "string" ? sent.body : "";
          const id = (matchedIssue.comments?.length ?? 0) + 1;
          matchedIssue.comments = [...(matchedIssue.comments ?? []), { id, author: login, body, createdAt: new Date(at).toISOString(), type: "User" }];
          state.said.push({ repo: repo.id, number: matchedIssue.number, body });
          return answered({ id }, 201);
        }
      }
    }
    if (rest[0] === "contents") {
      const filePath = rest.slice(1).join("/");
      const ref = url.searchParams.get("ref") ?? "";
      const text = (ref !== "" ? repo.branchFiles[ref]?.[filePath] : undefined) ?? repo.files[filePath];
      return text === undefined ? missing : { status: 200, body: text };
    }
    if (rest[0] === "commits" && rest[2] === "check-runs") {
      const commit = commitOf(repo, rest[1] ?? "");
      const awaiting = repo.pulls.some((found) => found.held && found.pushes.some((pushed) => pushed.sha === commit?.sha));
      if (!commit || repo.ciSeconds < 0 || awaiting || commit.fate === "startup_failure" || !checksStarted(repo, commit, now)) return answered({ total_count: 0, check_runs: [] });
      const done = now >= commit.at + repo.ciSeconds;
      const runs = [
        ...Array.from({ length: repo.checks }, (_, index) => ({ name: `lint ${index + 1}`, status: "completed", conclusion: "success" })),
        ...(!done && commit.staleCheckFailure ? [previousAttempt(repo, commit)] : []),
        { name: "test", status: done ? "completed" : "in_progress", conclusion: done ? conclusionOf(commit.fate) : null },
      ];
      return answered({ total_count: runs.length, check_runs: paged(runs, url) });
    }
    if (rest[0] === "commits" && rest[2] === "status") return answered({ state: repo.status.state, total_count: repo.status.total_count, statuses: repo.status.statuses ?? [] });
    if (path === "actions/runs") {
      if (repo.ciSeconds < 0) return answered({ total_count: 0, workflow_runs: [] });
      const sha = url.searchParams.get("head_sha");
      const branch = url.searchParams.get("branch");
      if (branch !== null) {
        const branchCommits = (repo.branches[branch] ?? []).filter((commit) => commit.at <= now && (sha === null || commit.sha === sha));
        if (branchCommits.length > 0) {
          const runs = branchCommits.map((commit) => runsOf(repo, `branch:${branch}`, commit, now, false)).reverse().flat();
          return answered({ total_count: runs.length, workflow_runs: paged(runs, url) });
        }
        const owning = repo.pulls.find((found) => found.branch === branch && (sha === null || found.pushes.some((pushed) => pushed.sha === sha)));
        if (!owning) return answered({ total_count: 0, workflow_runs: [] });
        const pullCommits = owning.pushes.filter((commit) => commit.at <= now && (sha === null || commit.sha === sha));
        const runs = pullCommits.map((commit) => runsOf(repo, `pr:${owning.number}`, commit, now, owning.held)).reverse().flat();
        return answered({ total_count: runs.length, workflow_runs: paged(runs, url) });
      }
      if (sha !== null) {
        const owning = repo.pulls.find((found) => found.pushes.some((pushed) => pushed.sha === sha));
        if (owning) {
          const commit = owning.pushes.find((pushed) => pushed.sha === sha);
          if (!commit) return answered({ total_count: 0, workflow_runs: [] });
          const runs = runsOf(repo, `pr:${owning.number}`, commit, now, owning.held);
          return answered({ total_count: runs.length, workflow_runs: paged(runs, url) });
        }
        for (const [branchName, commits] of Object.entries(repo.branches)) {
          const commit = commits.find((entry) => entry.sha === sha);
          if (commit) {
            const runs = runsOf(repo, `branch:${branchName}`, commit, now, false);
            return answered({ total_count: runs.length, workflow_runs: paged(runs, url) });
          }
        }
        return answered({ total_count: 0, workflow_runs: [] });
      }
      return answered({ total_count: 0, workflow_runs: [] });
    }
    if (rest[0] === "actions" && rest[1] === "runs" && rest[3] === "jobs") {
      const run = Number(rest[2]);
      const fate = fateOfRun(repo, run);
      if (fate === "startup_failure") return answered({ total_count: 0, jobs: [] });
      const jobs = fate === "pass"
        ? Array.from({ length: repo.legs }, (_, leg) => ({ id: run * 10 + leg, name: repo.legs > 1 ? `test (${leg + 1})` : "test", conclusion: "success" }))
        : Array.from({ length: repo.legs }, (_, leg) => leg === repo.legs - 1
          ? { id: run * 10, name: repo.legs > 1 ? `test (${leg + 1})` : "test", conclusion: "failure" }
          : { id: run * 10 + leg + 1, name: `test (${leg + 1})`, conclusion: "cancelled" });
      return answered({ total_count: jobs.length, jobs: paged(jobs, url) });
    }
    if (rest[0] === "actions" && rest[1] === "jobs" && rest[3] === "logs") {
      return { status: 200, body: Number(rest[2]) % 10 === 0 ? "test/columns.test.ts\n  x adds two columns with a carry\n    expected 1000 to be 0\nERR_PNPM_RECURSIVE_RUN_FIRST_FAIL exit 1\n" : "##[error]The operation was canceled.\n" };
    }
    if (!pull) return undefined;
    if (rest[0] === "pulls" && rest.length === 2) {
      if (ask.method === "PATCH") {
        if (!writes) return answered({ message: "Must have write access to Repository." }, 403);
        const sent = sentJson(ask);
        if (typeof sent === "object" && sent !== null && "state" in sent && (sent.state === "closed" || sent.state === "open")) {
          if (pull.state !== "merged") pull.state = sent.state;
        }
        if (typeof sent === "object" && sent !== null && "title" in sent && typeof sent.title === "string") pull.title = sent.title;
        if (typeof sent === "object" && sent !== null && "body" in sent && typeof sent.body === "string") pull.body = sent.body;
        return answered(shownAlone(repo, pull, now));
      }
      if (ask.headers?.accept === "application/vnd.github.diff") return { status: 200, body: diffForPull(pull) };
      return answered(shownAlone(repo, pull, now));
    }
    if (rest[2] === "files") {
      return answered(paged(pull.files.map((filename) => {
        const before = pull.renamed[filename];
        return before === undefined ? { filename, status: "modified" } : { filename, status: "renamed", previous_filename: before };
      }), url));
    }
    if (rest[2] === "reviews" && ask.method === "GET") {
      return answered(paged(pull.reviews.map((review, index) => ({ id: index + 1, user: { login: review.login, type: review.type ?? "User" }, state: review.state, body: review.body ?? "", commit_id: review.commit_id ?? "" })), url));
    }
    if (rest[2] === "merge" && ask.method === "PUT") return writes ? merge(state, repo, pull, now, sentJson(ask)) : answered({ message: "Must have admin rights to Repository." }, 403);
    if (rest[0] === "issues" && rest[2] === "comments" && ask.method === "GET") {
      return answered(paged(state.said.filter((item) => item.repo === repo.id && item.number === pull.number).map((item, index) => ({ id: index + 1, user: { login, type: "User" }, body: item.body, created_at: "2026-01-01T00:00:00Z" })), url));
    }
    if ((rest[2] === "comments" || rest[2] === "reviews") && ask.method === "POST") {
      const sent = sentJson(ask);
      state.said.push({ repo: repo.id, number: pull.number, body: typeof sent === "object" && sent !== null && "body" in sent && typeof sent.body === "string" ? sent.body : "" });
      const commit = typeof sent === "object" && sent !== null && "commit_id" in sent && typeof sent.commit_id === "string" ? sent.commit_id : "";
      if (rest[2] === "reviews") pull.reviews.push({ login, type: "User", state: reviewStateOf(sent), body: state.said.at(-1)?.body ?? "", commit_id: commit });
      return answered({ id: state.said.length }, 201);
    }
    return undefined;
  };
  return { request: answer };
}

function gitToken(command: Command): string {
  const header = command.env?.GIT_CONFIG_VALUE_0 ?? "";
  return atob(header.replace(/^AUTHORIZATION: basic /, "")).replace(/^x-access-token:/, "");
}

function signedAs(github: SimGitHub, command: Command): string | undefined {
  return tokenLogin(github, gitToken(command));
}

const fatal = (why: string) => ran("", 128, `fatal: ${why}`);
const named = (url: string): string => url.replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "");

function resolvedStart(copy: SimCopy, repo: SimRepo, ref: string, now: number): SimBranch | undefined {
  if (ref === "" || ref === "FETCH_HEAD") return { head: copy.fetched, lineage: [...copy.reached] };
  const local = copy.branches[ref] ?? copy.branches[ref.replace(/^refs\/remotes\//, "")] ?? copy.branches[ref.replace(/^origin\//, "")];
  if (local) return { head: local.head, lineage: [...local.lineage] };
  const branchName = ref.replace(/^refs\/remotes\/origin\//, "").replace(/^origin\//, "").replace(/^refs\/heads\//, "");
  const remote = repo.branches[branchName];
  if (remote) {
    const found = latest(remote, now);
    if (found) return { head: found.sha, lineage: upTo(remote, found.sha, now) };
  }
  const commit = commitOf(repo, ref);
  if (commit) return { head: commit.sha, lineage: [commit.sha] };
  return undefined;
}

function pullForSha(repo: SimRepo, sha: string): SimPull | undefined {
  return repo.pulls.find((pull) => pull.pushes.some((commit) => commit.sha === sha));
}

function gitMergeBase(copy: SimCopy, repo: SimRepo, rest: readonly string[], now: number) {
  if (rest[0] === "HEAD" && rest.length === 2) {
    const other = resolvedStart(copy, repo, rest[1] ?? "", now);
    if (!other) return fatal(`Not a valid object name ${rest[1] ?? ""}`);
    return ran(`${copy.lineage.filter((sha) => other.lineage.includes(sha)).at(-1) ?? other.head}\n`);
  }
  if (rest[0] !== "--is-ancestor") return fatal(`unsupported merge-base args ${rest.join(" ")}`);
  const ancestorRef = rest[1] ?? "";
  const descendantRef = rest[2] ?? "HEAD";
  const ancestor = resolvedStart(copy, repo, ancestorRef, now);
  if (!ancestor) return fatal(`Not a valid object name ${ancestorRef}`);
  const descendantLineage = descendantRef === "HEAD" ? copy.lineage : (resolvedStart(copy, repo, descendantRef, now)?.lineage ?? []);
  return ran("", descendantLineage.includes(ancestor.head) ? 0 : 1);
}

function gitCommit(state: SimRepos, copy: SimCopy, rest: readonly string[]) {
  if (!copy.dirty) return ran("nothing to commit, working tree clean\n", 1);
  const before = copy.head;
  copy.head = mint(state);
  state.parentsOf.set(copy.head, [before]);
  state.messages.set(copy.head, rest[rest.indexOf("-m") + 1] ?? "");
  copy.lineage = [...copy.lineage, copy.head];
  if (copy.branch !== "") copy.branches[copy.branch] = { head: copy.head, lineage: [...copy.lineage] };
  copy.dirty = false;
  return ran();
}

function gitRevList(state: SimRepos, copy: SimCopy, repo: SimRepo, rest: readonly string[]) {
  const range = rest.find((word) => word.includes("..")) ?? "";
  const from = range.split("..")[0] ?? "";
  const onBranches = new Set(Object.values(repo.branches).flatMap((commits) => commits.map((commit) => commit.sha)));
  const order: string[] = [];
  const seen = new Set<string>();
  const visit = (sha: string) => {
    if (seen.has(sha) || sha === from || onBranches.has(sha)) return;
    seen.add(sha);
    for (const parent of state.parentsOf.get(sha) ?? []) visit(parent);
    order.push(sha);
  };
  visit(copy.head);
  const rows = order.map((sha) => [sha, ...(state.parentsOf.get(sha) ?? [])].join(" "));
  return ran(rows.length === 0 ? "" : `${rows.join("\n")}\n`);
}

function gitCommitTree(state: SimRepos, rest: readonly string[]) {
  const parents = rest.flatMap((word, index) => (rest[index - 1] === "-p" ? [word] : []));
  const sha = mint(state);
  state.parentsOf.set(sha, parents);
  state.messages.set(sha, rest[rest.indexOf("-m") + 1] ?? "");
  return ran(`${sha}\n`);
}

function gitResetHard(state: SimRepos, copy: SimCopy, sha: string) {
  const kept = new Set<string>();
  const walk = (at: string) => {
    if (kept.has(at)) return;
    kept.add(at);
    for (const parent of state.parentsOf.get(at) ?? []) walk(parent);
  };
  walk(sha);
  copy.head = sha;
  copy.lineage = [...copy.lineage.filter((each) => kept.has(each) || !state.parentsOf.has(each)), ...[...kept].filter((each) => !copy.lineage.includes(each)).reverse()];
  if (copy.branch !== "") copy.branches[copy.branch] = { head: copy.head, lineage: [...copy.lineage] };
}

function gitMerge(state: SimRepos, copy: SimCopy, repo: SimRepo, rest: readonly string[], now: number) {
  if (rest.includes("--abort")) {
    copy.merging = false;
    return ran();
  }
  const ref = rest.filter((word) => !word.startsWith("-"))[0] ?? "";
  const target = resolvedStart(copy, repo, ref, now);
  if (!target) return fatal(`merge: ${ref} - not something we can merge`);
  if (copy.lineage.includes(target.head)) return ran("Already up to date.\n");
  if (pullForSha(repo, copy.head)?.mergeBaseConflict) {
    copy.merging = true;
    return ran("CONFLICT (content): Merge conflict in src/mill.ts\nAutomatic merge failed; fix conflicts and then commit the result.\n", 1);
  }
  const sha = mint(state);
  state.parentsOf.set(sha, [copy.head, target.head]);
  state.messages.set(sha, `Merge ${ref}`);
  copy.head = sha;
  copy.lineage = [...new Set([...copy.lineage, ...target.lineage, sha])];
  if (copy.branch !== "") copy.branches[copy.branch] = { head: copy.head, lineage: [...copy.lineage] };
  copy.dirty = false;
  return ran("Merge made by the 'ort' strategy.\n");
}

export function git(github: SimGitHub, state: SimRepos): Part {
  return {
    run: (command, at) => {
      if (command.program !== "git") return undefined;
      const within = command.args[0] === "-C";
      const dir = within ? (command.args[1] ?? "") : (command.cwd ?? "");
      const [verb, ...rest] = within ? command.args.slice(2) : command.args;
      if (verb === "--version") return ran("git version 2.49.0 (simulated)\n");
      const login = signedAs(github, command);
      const now = since(state, at);
      if (verb === "clone") {
        const positional = rest.filter((word) => !word.startsWith("-"));
        const url = positional[0] ?? "";
        const target = positional[1] ?? "";
        const repo = repoNamed(state, named(url));
        if (!repo || (repo.isPrivate && !(login && repo.may[login]))) return ran("", 128, `Cloning into '${target}'...\nremote: Repository not found.\nfatal: repository '${url}/' not found\n`);
        const commits = repo.branches[repo.base] ?? [];
        const head = latest(commits, now)?.sha ?? "";
        const lineage = upTo(commits, head, now);
        const baseRef: SimBranch = { head, lineage: [...lineage] };
        state.copies.set(target, {
          repo: repo.id, fetched: head, head, branch: repo.base, dirty: false, reached: lineage, lineage,
          branches: { [repo.base]: baseRef, [`origin/${repo.base}`]: { ...baseRef }, [`refs/remotes/origin/${repo.base}`]: { ...baseRef } },
        });
        return ran();
      }
      const copy = state.copies.get(dir);
      const repo = copy && state.repos.get(copy.repo);
      if (!copy || !repo) return fatal("not a git repository");
      switch (verb) {
        case "rev-parse": {
          const target = rest[0] ?? "";
          if (target === "HEAD") return ran(`${copy.head}\n`);
          if (target === "--is-inside-work-tree") return ran("true\n");
          if (target === "FETCH_HEAD") return ran(`${copy.fetched}\n`);
          if (target.endsWith("^{tree}")) return ran(`tree-${target.slice(0, -"^{tree}".length)}\n`);
          const found = copy.branches[target] ?? copy.branches[target.replace(/^refs\/heads\//, "")];
          return found ? ran(`${found.head}\n`) : ran("true\n");
        }
        case "cat-file": {
          const target = (rest.at(-1) ?? "").replace(/\^\{commit\}$/, "");
          return commitOf(repo, target) ? ran() : fatal(`Not a valid object name ${target}`);
        }
        case "ls-files": {
          const others = rest.includes("-o") || rest.includes("--others");
          const ignored = rest.includes("-i") || rest.includes("--ignored");
          const names = others ? (ignored ? repo.ignored : [...repo.untracked, ...repo.ignored]) : Object.keys(repo.files);
          const sep = rest.includes("-z") ? "\0" : "\n";
          return ran(names.length === 0 ? "" : `${names.join(sep)}${sep}`);
        }
        case "fetch": {
          const wanted = rest.filter((word) => !word.startsWith("-"))[1];
          if (wanted === undefined) return ran();
          const plain = wanted.replace(/^\+/, "");
          const [srcSpec, dstSpec] = plain.includes(":") ? plain.split(":") : [plain, ""];
          const src = srcSpec ?? "";
          const dst = dstSpec ?? "";
          const askedPull = /^(?:refs\/)?pull\/(\d+)\/head$/.exec(src);
          const askedBranch = /^refs\/heads\/(.+)$/.exec(src);
          let found: SimCommit | undefined;
          let reached: string[] = [];
          if (askedPull) {
            const matchedPull = arrived(repo, now).find((pull) => String(pull.number) === askedPull[1]);
            const commits = matchedPull?.pushes ?? [];
            found = latest(commits, now);
            if (found && matchedPull) {
              const baseReached = matchedPull.staleBase
                ? []
                : (repo.branches[matchedPull.base] ?? []).filter((commit) => commit.at <= matchedPull.arrives).map((commit) => commit.sha);
              const pullCommits = commits.filter((commit) => commit.at <= now);
              const idx = pullCommits.findIndex((commit) => commit.sha === found?.sha);
              const inherited = pullCommits.slice(0, idx + 1).flatMap((commit) => [...(commit.parents ?? []), commit.sha]);
              reached = [...new Set([...baseReached, ...inherited])];
            }
          } else if (askedBranch) {
            const commits = repo.branches[askedBranch[1] ?? ""] ?? [];
            found = latest(commits, now);
            if (found) reached = upTo(commits, found.sha, now);
          } else if (repo.branches[src]) {
            const commits = repo.branches[src] ?? [];
            found = latest(commits, now);
            if (found) reached = upTo(commits, found.sha, now);
          } else {
            const commit = commitOf(repo, src);
            if (commit) {
              found = commit;
              reached = [commit.sha];
            }
          }
          if (!found) return fatal(`couldn't find remote ref ${src}`);
          copy.fetched = found.sha;
          copy.reached = reached;
          if (dst !== "") {
            const entry: SimBranch = { head: found.sha, lineage: [...reached] };
            copy.branches[dst] = entry;
            if (dst.startsWith("refs/remotes/")) copy.branches[dst.slice("refs/remotes/".length)] = { ...entry };
          }
          return ran();
        }
        case "worktree": {
          const sub = rest[0] ?? "";
          if (sub === "prune") return ran();
          if (sub === "remove") {
            const target = rest.filter((word, index) => index > 0 && !word.startsWith("-"))[0] ?? "";
            state.copies.delete(target);
            return ran();
          }
          if (sub === "add") {
            let branch = "";
            const positional: string[] = [];
            for (let i = 1; i < rest.length; i += 1) {
              const word = rest[i] ?? "";
              if (word === "-B" || word === "-b") {
                branch = rest[i + 1] ?? "";
                i += 1;
              } else if (!word.startsWith("-")) {
                positional.push(word);
              }
            }
            const target = positional[0] ?? "";
            const ref = positional[1] ?? "HEAD";
            const start = resolvedStart(copy, repo, ref, now);
            if (!start || target === "") return fatal(`invalid reference: ${ref}`);
            const branches: Record<string, SimBranch> = { ...copy.branches };
            if (branch !== "") branches[branch] = { head: start.head, lineage: [...start.lineage] };
            state.copies.set(target, {
              repo: copy.repo, fetched: start.head, head: start.head, branch, dirty: false,
              reached: [...start.lineage], lineage: [...start.lineage], branches,
            });
            return ran();
          }
          return fatal(`unknown worktree command ${sub}`);
        }
        case "log": {
          if (rest.includes("--format=%B")) return ran(`${state.messages.get(rest.at(-1) ?? "") ?? ""}\n`);
          const range = rest.at(-1) ?? "";
          const sha = range.includes("..") ? (range.split("..").at(-1) ?? "") : range;
          const pull = pullForSha(repo, sha);
          if (!pull) return ran("");
          return ran(`${sha.slice(0, 7)} ${pull.author} ${pull.title}\n`);
        }
        case "diff": {
          if (rest.includes("--name-only")) {
            const files = copy.changedFiles ?? ["src/columns.ts"];
            const pull = pullForSha(repo, rest.at(-1)?.split("...").at(-1) ?? "");
            const paths = rest.includes("--no-renames") && pull ? [...new Set([...files, ...Object.values(pull.renamed)])] : files;
            const separator = rest.includes("-z") ? "\0" : "\n";
            return ran(paths.length === 0 ? "" : paths.join(separator) + separator);
          }
          const isStat = rest.includes("--stat");
          const range = rest.filter((word) => !word.startsWith("-")).at(-1) ?? "";
          const sha = range.includes("...") ? (range.split("...").at(-1) ?? "") : range;
          const pull = pullForSha(repo, sha);
          if (!pull) return ran("");
          if (isStat) return ran(`${pull.files.map((file) => ` ${file} | 2 ++`).join("\n")}\n ${pull.files.length} file(s) changed\n`);
          return ran(diffForPull(pull));
        }
        case "reset":
          if (rest[0] === "--hard" && /^[0-9a-f]{7,40}$/.test(rest[1] ?? "")) gitResetHard(state, copy, rest[1] ?? "");
          copy.dirty = false;
          return ran();
        case "clean":
          copy.dirty = false;
          return ran();
        case "checkout": {
          if (rest[0] === "-B") {
            const branch = rest[1] ?? "";
            const start = resolvedStart(copy, repo, rest[2] ?? "FETCH_HEAD", now);
            if (!start || branch === "") return fatal(`'${rest[2] ?? "FETCH_HEAD"}' is not a commit and a branch '${branch}' cannot be created from it`);
            copy.branch = branch;
            copy.head = start.head;
            copy.lineage = start.lineage;
            copy.branches[branch] = { head: copy.head, lineage: [...copy.lineage] };
            copy.dirty = false;
            return ran();
          }
          if (rest[0] === "--detach") {
            const start = resolvedStart(copy, repo, rest[1] ?? "FETCH_HEAD", now);
            if (!start) return fatal(`git checkout: --detach does not take a path argument '${rest[1] ?? "FETCH_HEAD"}'`);
            copy.branch = "";
            copy.head = start.head;
            copy.lineage = start.lineage;
            copy.dirty = false;
            return ran();
          }
          const ref = rest[0] ?? "FETCH_HEAD";
          const start = resolvedStart(copy, repo, ref, now);
          if (!start) return fatal(`pathspec '${ref}' did not match any file(s) known to git`);
          copy.branch = ref !== "FETCH_HEAD" && (copy.branches[ref] !== undefined || repo.branches[ref] !== undefined) ? ref : "";
          copy.head = start.head;
          copy.lineage = start.lineage;
          if (copy.branch !== "") copy.branches[copy.branch] = { head: copy.head, lineage: [...copy.lineage] };
          copy.dirty = false;
          return ran();
        }
        case "add": return ran();
        case "status": return ran(copy.dirty ? " M src/columns.ts\n" : "");
        case "commit":
          return gitCommit(state, copy, rest);
        case "rev-list":
          return gitRevList(state, copy, repo, rest);
        case "commit-tree":
          return gitCommitTree(state, rest);
        case "merge-base":
          return gitMergeBase(copy, repo, rest, now);
        case "merge":
          return gitMerge(state, copy, repo, rest, now);
        case "push": {
          const lease = rest.find((word) => word.startsWith("--force-with-lease="))?.split(":").at(-1);
          const words = rest.filter((word) => !word.startsWith("--force-with-lease"));
          const to = named(words[0] ?? "");
          const refspec = words[1] ?? "";
          const forced = refspec.startsWith("+") || rest.includes("--force") || lease !== undefined;
          const plain = refspec.replace(/^\+/, "");
          const paired = /^([^:]+):refs\/heads\/(.+)$/.exec(plain);
          const src = paired?.[1] ?? "HEAD";
          const branch = paired?.[2] ?? plain.replace(/^refs\/heads\//, "");
          const source: SimBranch | undefined = src === "HEAD"
            ? { head: copy.head, lineage: copy.lineage }
            : src.startsWith("refs/heads/")
              ? copy.branches[src.slice("refs/heads/".length)]
              : copy.branches[src] ?? (/^[0-9a-f]{7,40}$/.test(src) ? { head: src, lineage: copy.head === src ? copy.lineage : [src] } : undefined);
          if (!source) return fatal(`src refspec ${src} does not match any`);
          const pull = [...state.repos.values()].flatMap((found) => found.pulls.map((held) => ({ held, home: found }))).find(({ held }) => held.state === "open" && held.headRepo === to && held.branch === branch);
          const target = repoNamed(state, to);
          const pushToken = gitToken(command);
          if (isOAuthToken(pushToken) && (target?.oauthRestricted || pull?.home.oauthRestricted)) {
            return fatal(`unable to access 'https://github.com/${to}.git/': The requested URL returned error: 403`);
          }
          const mayPush = (found: SimRepo | undefined) => login !== undefined && (found?.may[login] === "admin" || found?.may[login] === "push");
          if (!(mayPush(target) || (pull?.held.canModify && mayPush(pull.home)))) return fatal(`unable to access 'https://github.com/${to}.git/': The requested URL returned error: 403`);
          const there = latest(pull ? pull.held.pushes : target?.branches[branch] ?? [], now);
          if (lease !== undefined && there && there.sha !== lease) return ran("", 1, ` ! [rejected]        ${src} -> ${branch} (stale info)\nerror: failed to push some refs to 'https://github.com/${to}.git'`);
          if (there && !forced && !source.lineage.includes(there.sha)) return ran("", 1, ` ! [rejected]        ${src} -> ${branch} (non-fast-forward)\nerror: failed to push some refs to 'https://github.com/${to}.git'`);
          const pushed: SimCommit = {
            sha: source.head, at: now, fate: pull && !pull.held.fixable ? (there?.fate ?? "fail") : "pass", parents: [...source.lineage],
            ...(copy.changedFiles && copy.changedFiles.length > 0 ? { changedFiles: [...copy.changedFiles] } : {}),
          };
          if (pull) pull.held.pushes = [...pull.held.pushes, pushed].sort((first, second) => first.at - second.at);
          if (target) (target.branches[branch] ??= []).push(pushed);
          return ran();
        }
        default: return fatal(`unknown command ${verb ?? ""}`);
      }
    },
  };
}

export type Reply = (prompt: string, cwd: string, at: number) => string | undefined;

export function maintainerAgent(state: SimRepos): Reply {
  return (prompt, cwd) => {
    const review = /^Review pull request #(\d+) of (\S+)\.$/m.exec(prompt);
    const fix = /^Fix pull request #(\d+) of (\S+)\.$/m.exec(prompt);
    const ci = /^Fix the failing CI of branch (\S+) of (\S+)\.$/m.exec(prompt);
    const triageIssue = /^Triage issue #(\d+) of (\S+)\.$/m.exec(prompt);
    const fixIssue = /^Fix issue #(\d+) of (\S+)\.$/m.exec(prompt);
    const copy = state.copies.get(cwd);
    if (triageIssue) {
      const foundIssue = state.repos.get(triageIssue[2] ?? "")?.issues.find((entry) => String(entry.number) === triageIssue[1]);
      if (!foundIssue) return undefined;
      const verdict: SimIssueOutcome = foundIssue.triageOutcome ?? (foundIssue.labels.includes("bug") ? "fix_bug" : "not_a_bug");
      const reasonMap: Record<SimIssueOutcome, string> = {
        fix_bug: `Confirmed reproducible bug in #${foundIssue.number}; self-contained and fixable with a regression test.`,
        not_a_bug: `#${foundIssue.number} is a feature or enhancement request rather than a bug.`,
        needs_human: `#${foundIssue.number} requires human credentials or a product decision before code can be changed.`,
        out_of_scope: `#${foundIssue.number} does not match the project's custom issue criteria.`,
        already_handled: `#${foundIssue.number} was already handled in existing comments or an open pull request.`,
      };
      return `I inspected issue #${foundIssue.number} against the repository rules.\n\n${reasonMap[verdict]}\n\n${JSON.stringify({ verdict, reasons: [reasonMap[verdict]] })}`;
    }
    if (fixIssue) {
      const foundIssue = state.repos.get(fixIssue[2] ?? "")?.issues.find((entry) => String(entry.number) === fixIssue[1]);
      if (!foundIssue || !copy) return undefined;
      if (foundIssue.fixable === false) return "I could not reproduce or fix this issue cleanly.";
      copy.dirty = true;
      copy.changedFiles = foundIssue.fixFiles && foundIssue.fixFiles.length > 0 ? [...foundIssue.fixFiles] : ["src/adder.ts"];
      return `Fixed bug #${foundIssue.number} and added a regression test in ${copy.changedFiles[0] ?? "the change"}.`;
    }
    if (review) {
      const pull = state.repos.get(review[2] ?? "")?.pulls.find((found) => String(found.number) === review[1]);
      if (!pull) return undefined;
      const round = pull.rounds[pull.reviewed] ?? "approve";
      pull.reviewed += 1;
      if (round === "close") {
        const reasons = [`Closed as ${pull.closeReason ?? "invalid"}.`];
        const payload = pull.closeReason !== undefined ? { verdict: "close", closeReason: pull.closeReason, reasons } : { verdict: "close", reasons };
        return `I read the diff against the repository's rules.\n\n${reasons.join("\n")}\n\n${JSON.stringify(payload)}`;
      }
      const reasons = round === "approve" ? ["One change, with a test that fails without it."] : round === "fix" ? [`${pull.files[0] ?? "The change"} has no test that fails without the fix.`] : round === "author" ? ["The title must follow Conventional Commits, as CONTRIBUTING.md asks."] : ["It replaces working code with a rewrite nobody asked for."];
      return `I read the diff against the repository's rules.\n\n${reasons.join("\n")}\n\n${JSON.stringify({ verdict: round, reasons })}`;
    }
    if (fix) {
      const pull = state.repos.get(fix[2] ?? "")?.pulls.find((found) => String(found.number) === fix[1]);
      if (!pull || !copy) return undefined;
      if (!pull.fixable) return "I could not find a change that makes the tests pass.";
      copy.dirty = true;
      copy.changedFiles = pull.files.length > 0 ? [...pull.files] : ["src/mill.ts"];
      if (/resolve all merge conflicts/i.test(prompt)) {
        pull.mergeable = true;
        pull.mergeableState = "clean";
        if (/not mergeable|merge conflict|out of date/i.test(pull.refusal)) {
          pull.refusal = "";
          pull.mergeStatus = undefined;
        }
        return `Merged base branch and resolved merge conflicts cleanly in ${pull.files[0] ?? "the change"}.`;
      }
      return `Added the missing test and made it pass in ${pull.files[0] ?? "the change"}.`;
    }
    if (ci) {
      const repo = state.repos.get(ci[2] ?? "");
      if (!repo || !copy) return undefined;
      if (!repo.fixable) return "The failure is not in the code: the runner has no network.";
      copy.dirty = true;
      copy.changedFiles = repo.ciFixFiles ? [...repo.ciFixFiles] : ["src/columns.ts"];
      return "The carry test failed because the adder dropped the last column. Restored it.";
    }
    return undefined;
  };
}
