import type { Ask, Command } from "../host.vibe";
import type { MergeMethod } from "../repo.vibe";
import type { SimGitHub } from "./github.ts";
import { answered, bearer, ran, sentJson, type Part } from "./part.ts";

export type Fate = "pass" | "fail";
export type Round = "approve" | "fix" | "refuse";
export type May = "admin" | "push" | "pull";

export interface SimCommit {
  sha: string;
  at: number;
  fate: Fate;
}

export interface SimPull {
  number: number;
  title: string;
  author: string;
  association: "OWNER" | "MEMBER" | "COLLABORATOR" | "CONTRIBUTOR" | "FIRST_TIME_CONTRIBUTOR" | "NONE";
  branch: string;
  headRepo: string;
  base: string;
  files: string[];
  renamed: Record<string, string>;
  held: boolean;
  arrives: number;
  pushes: SimCommit[];
  rounds: Round[];
  reviewed: number;
  fixable: boolean;
  canModify: boolean;
  refusal: string;
  state: "open" | "merged" | "closed";
}

export interface SimIssue {
  number: number;
  title: string;
  body: string;
  author: string;
  labels: string[];
}

export interface SimRepo {
  id: string;
  base: string;
  isPrivate: boolean;
  may: Record<string, May>;
  files: Record<string, string>;
  pulls: SimPull[];
  branches: Record<string, SimCommit[]>;
  issues: SimIssue[];
  ciSeconds: number;
  fixable: boolean;
  merges: MergeMethod[];
  workflows: string[];
  checks: number;
  legs: number;
}

export interface SimCopy {
  repo: string;
  fetched: string;
  head: string;
  dirty: boolean;
  reached: string[];
  lineage: string[];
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
    author: "ada-at-work", association: "COLLABORATOR", branch: `change-${pull.number}`, headRepo: repo, base: "main", files: ["src/mill.ts"], renamed: {}, held: false, arrives,
    pushes: [{ sha: mint(state), at: arrives, fate: "pass" }], rounds: ["approve"], reviewed: 0, fixable: true, canModify: true, refusal: "", state: "open", ...pull,
  };
}

export function simRepo(state: SimRepos, repo: Partial<SimRepo> & Pick<SimRepo, "id">): SimRepo {
  const made: SimRepo = {
    base: "main", isPrivate: false, may: { "ada-lovelace": "admin" }, pulls: [], issues: [], ciSeconds: 60, fixable: true, merges: ["merge", "squash", "rebase"], workflows: [], checks: 0, legs: 1,
    files: { "README.md": `# ${repo.id}\n\nRun \`pnpm test\` before you push.\n`, "CONTRIBUTING.md": "One change per pull request. Tests for every fix.\n" },
    branches: { main: [{ sha: mint(state), at: -3600, fate: "pass" }] }, ...repo,
  };
  state.repos.set(made.id, made);
  return made;
}

export function simRepos(): SimRepos {
  const state: SimRepos = { origin: undefined, minted: 0, limited: false, repos: new Map(), copies: new Map(), said: [] };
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
      { number: 38, title: "Carry is lost past the 31st digit", body: "Adding 1 to thirty-one nines gives zero.", author: "charles-b", labels: ["bug"] },
      { number: 40, title: "Print tables as CSV", body: "The printer only writes fixed-width text.", author: "mary-s", labels: ["enhancement"] },
    ],
  });
  engine.branches.main?.push({ sha: mint(state), at: 300, fate: "fail" });
  const stranger = "charles-b/difference-engine";
  engine.pulls.push(
    simPull(state, { number: 41, title: "Fix carry propagation in the adder", files: ["src/adder.ts", "test/adder.test.ts"] }, engine.id),
    simPull(state, { number: 42, title: "Add a Bernoulli number example", author: "charles-b", association: "CONTRIBUTOR", headRepo: stranger, branch: "bernoulli", arrives: 20, rounds: ["fix", "approve"], files: ["examples/bernoulli.ts"] }, engine.id),
    simPull(state, { number: 43, title: "Cache dependencies in CI", arrives: 45, files: [".github/workflows/ci.yml"] }, engine.id),
    simPull(state, { number: 44, title: "Rewrite the mill in COBOL", author: "mary-s", association: "FIRST_TIME_CONTRIBUTOR", headRepo: "mary-s/difference-engine", branch: "cobol", arrives: 90, rounds: ["refuse"], files: ["src/mill.cbl"] }, engine.id),
    simPull(state, { number: 45, title: "Tidy the punch-card reader", arrives: 180, rounds: ["fix", "fix", "fix", "fix"], files: ["src/reader.ts"] }, engine.id),
    simPull(state, { number: 46, title: "Round half to even in the printer", arrives: 420, files: ["src/printer.ts"], refusal: "At least 1 approving review is required by reviewers with write access." }, engine.id),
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

const since = (state: SimRepos, at: number): number => {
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

function runsOf(repo: SimRepo, commit: SimCommit, id: number, now: number, held: boolean): Record<string, unknown>[] {
  const done = now >= commit.at + repo.ciSeconds;
  const run = (name: string, at: number, fate: Fate) => ({
    id: at, name, head_sha: commit.sha, status: held || done ? "completed" : "in_progress",
    conclusion: held ? "action_required" : done ? (fate === "pass" ? "success" : "failure") : null, html_url: `https://github.com/${repo.id}/actions/runs/${at}`,
  });
  return [run("test", id, commit.fate), ...repo.workflows.map((name, index) => run(name, id * 10 + index + 1, "pass"))].reverse();
}

function commitOf(repo: SimRepo, sha: string): SimCommit | undefined {
  return [...repo.pulls.flatMap((pull) => pull.pushes), ...Object.values(repo.branches).flat()].find((commit) => commit.sha === sha);
}

function shown(repo: SimRepo, pull: SimPull, now: number): Record<string, unknown> {
  const head = latest(pull.pushes, now);
  return {
    number: pull.number, title: pull.title, html_url: urlOf(repo, pull.number), draft: false, state: pull.state === "open" ? "open" : "closed", merged: pull.state === "merged",
    user: { login: pull.author }, author_association: pull.association,
    head: { sha: head?.sha ?? "", ref: pull.branch, repo: { full_name: pull.headRepo } }, base: { ref: pull.base },
  };
}

const shownAlone = (repo: SimRepo, pull: SimPull, now: number): Record<string, unknown> => ({ ...shown(repo, pull, now), maintainer_can_modify: pull.canModify });

function open(state: SimRepos, repo: SimRepo, login: string, now: number, sent: unknown): SimPull | undefined {
  if (typeof sent !== "object" || sent === null || !("head" in sent) || typeof sent.head !== "string" || !("base" in sent) || typeof sent.base !== "string") return undefined;
  const [owner, branch] = sent.head.includes(":") ? sent.head.split(":") : [repo.id.split("/")[0], sent.head];
  const headRepo = `${owner ?? ""}/${repo.id.split("/")[1] ?? ""}`;
  const head = latest(state.repos.get(headRepo)?.branches[branch ?? ""] ?? [], now);
  if (!head) return undefined;
  const pull = simPull(state, {
    number: Math.max(50, ...repo.pulls.map((found) => found.number)) + 1, title: "title" in sent && typeof sent.title === "string" ? sent.title : "Untitled",
    author: login, association: repo.may[login] && repo.may[login] !== "pull" ? "COLLABORATOR" : "CONTRIBUTOR", branch: branch ?? "", headRepo, base: sent.base,
    arrives: now, pushes: [{ ...head, at: now }], files: ["src/fix.ts"],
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
  if (pull.refusal !== "") return answered({ message: pull.refusal }, 405);
  pull.state = "merged";
  const landed = mint(state);
  (repo.branches[pull.base] ??= []).push({ sha: landed, at: now, fate: "pass" });
  return answered({ merged: true, sha: landed, message: "Pull Request successfully merged" });
}

export function gitHubRepos(github: SimGitHub, state: SimRepos): Part {
  const answer = (ask: Ask, at: number) => {
    const url = new URL(ask.url);
    if (url.origin !== "https://api.github.com") return undefined;
    const login = github.tokens.get(bearer(ask));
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
    if (!login) return answered({ message: "Bad credentials" }, 401);
    const repo = state.repos.get(`${owner ?? ""}/${name ?? ""}`);
    if (!repo || (repo.isPrivate && !repo.may[login])) return missing;
    const path = rest.join("/");
    const writes = repo.may[login] === "admin" || repo.may[login] === "push";
    const pull = rest[0] === "pulls" || rest[0] === "issues" ? arrived(repo, now).find((found) => String(found.number) === rest[1]) : undefined;
    if (path === "" && ask.method === "GET") {
      const merges = writes ? { allow_merge_commit: repo.merges.includes("merge"), allow_squash_merge: repo.merges.includes("squash"), allow_rebase_merge: repo.merges.includes("rebase") } : {};
      return answered({ full_name: repo.id, default_branch: repo.base, private: repo.isPrivate, ...merges });
    }
    if (path === "pulls" && ask.method === "GET") return answered(paged(arrived(repo, now).filter((found) => found.state === "open").map((found) => shown(repo, found, now)), url));
    if (path === "pulls" && ask.method === "POST") {
      const made = open(state, repo, login, now, sentJson(ask));
      return made ? answered(shownAlone(repo, made, now), 201) : answered({ message: "Validation Failed" }, 422);
    }
    if (path === "forks" && ask.method === "POST") {
      const copy = simRepo(state, { ...repo, id: `${login}/${name ?? ""}`, may: { [login]: "admin" }, pulls: [], issues: [], branches: { ...repo.branches } });
      return answered({ full_name: copy.id }, 202);
    }
    if (path === "issues" && ask.method === "GET") {
      return answered(paged(repo.issues.map((issue) => ({ number: issue.number, title: issue.title, body: issue.body, html_url: `https://github.com/${repo.id}/issues/${issue.number}`, user: { login: issue.author }, labels: issue.labels.map((label) => ({ name: label })) })), url));
    }
    if (rest[0] === "contents") {
      const text = repo.files[rest.slice(1).join("/")];
      return text === undefined ? missing : { status: 200, body: text };
    }
    if (rest[0] === "commits" && rest[2] === "check-runs") {
      const commit = commitOf(repo, rest[1] ?? "");
      const awaiting = repo.pulls.some((found) => found.held && found.pushes.some((pushed) => pushed.sha === commit?.sha));
      if (!commit || repo.ciSeconds < 0 || awaiting) return answered({ total_count: 0, check_runs: [] });
      const done = now >= commit.at + repo.ciSeconds;
      const runs = [
        ...Array.from({ length: repo.checks }, (_, index) => ({ name: `lint ${index + 1}`, status: "completed", conclusion: "success" })),
        { name: "test", status: done ? "completed" : "in_progress", conclusion: done ? (commit.fate === "pass" ? "success" : "failure") : null },
      ];
      return answered({ total_count: runs.length, check_runs: paged(runs, url) });
    }
    if (rest[0] === "commits" && rest[2] === "status") return answered({ state: "pending", total_count: 0, statuses: [] });
    if (path === "actions/runs") {
      const sha = url.searchParams.get("head_sha");
      if (sha !== null) {
        const owning = repo.pulls.find((found) => found.pushes.some((pushed) => pushed.sha === sha));
        const commit = commitOf(repo, sha);
        if (!commit || repo.ciSeconds < 0) return answered({ total_count: 0, workflow_runs: [] });
        const runs = runsOf(repo, commit, 7000 + (owning?.number ?? 0) * 10 + (owning?.pushes.indexOf(commit) ?? 0), now, owning?.held ?? false);
        return answered({ total_count: runs.length, workflow_runs: paged(runs, url) });
      }
      const commits = (repo.branches[url.searchParams.get("branch") ?? ""] ?? []).filter((commit) => commit.at <= now);
      if (repo.ciSeconds < 0) return answered({ total_count: 0, workflow_runs: [] });
      const runs = commits.map((commit, index) => runsOf(repo, commit, 9000 + index, now, false)).reverse().flat();
      return answered({ total_count: runs.length, workflow_runs: paged(runs, url) });
    }
    if (rest[0] === "actions" && rest[1] === "runs" && rest[3] === "jobs") {
      const run = Number(rest[2]);
      const jobs = Array.from({ length: repo.legs }, (_, leg) => leg === repo.legs - 1
        ? { id: run * 10, name: repo.legs > 1 ? `test (${leg + 1})` : "test", conclusion: "failure" }
        : { id: run * 10 + leg + 1, name: `test (${leg + 1})`, conclusion: "cancelled" });
      return answered({ total_count: jobs.length, jobs: paged(jobs, url) });
    }
    if (rest[0] === "actions" && rest[1] === "jobs" && rest[3] === "logs") {
      return { status: 200, body: Number(rest[2]) % 10 === 0 ? "test/columns.test.ts\n  x adds two columns with a carry\n    expected 1000 to be 0\nERR_PNPM_RECURSIVE_RUN_FIRST_FAIL exit 1\n" : "##[error]The operation was canceled.\n" };
    }
    if (!pull) return undefined;
    if (rest[0] === "pulls" && rest.length === 2) return answered(shownAlone(repo, pull, now));
    if (rest[2] === "files") {
      return answered(paged(pull.files.map((filename) => {
        const before = pull.renamed[filename];
        return before === undefined ? { filename, status: "modified" } : { filename, status: "renamed", previous_filename: before };
      }), url));
    }
    if (rest[2] === "merge" && ask.method === "PUT") return writes ? merge(state, repo, pull, now, sentJson(ask)) : answered({ message: "Must have admin rights to Repository." }, 403);
    if ((rest[2] === "comments" || rest[2] === "reviews") && ask.method === "POST") {
      const sent = sentJson(ask);
      state.said.push({ repo: repo.id, number: pull.number, body: typeof sent === "object" && sent !== null && "body" in sent && typeof sent.body === "string" ? sent.body : "" });
      return answered({ id: state.said.length }, 201);
    }
    return undefined;
  };
  return { request: answer };
}

function signedAs(github: SimGitHub, command: Command): string | undefined {
  const header = command.env?.GIT_CONFIG_VALUE_0 ?? "";
  const token = atob(header.replace(/^AUTHORIZATION: basic /, "")).replace(/^x-access-token:/, "");
  return github.tokens.get(token);
}

const fatal = (why: string) => ran("", 128, `fatal: ${why}`);
const named = (url: string): string => url.replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "");

export function git(github: SimGitHub, state: SimRepos): Part {
  return {
    run: (command, at) => {
      if (command.program !== "git") return undefined;
      const within = command.args[0] === "-C";
      const dir = within ? (command.args[1] ?? "") : (command.cwd ?? "");
      const [verb, ...rest] = within ? command.args.slice(2) : command.args;
      const login = signedAs(github, command);
      const now = since(state, at);
      if (verb === "clone") {
        const repo = state.repos.get(named(rest[0] ?? ""));
        if (!repo || (repo.isPrivate && !(login && repo.may[login]))) return fatal("repository not found");
        const commits = repo.branches[repo.base] ?? [];
        const head = latest(commits, now)?.sha ?? "";
        const lineage = upTo(commits, head, now);
        state.copies.set(rest[1] ?? "", { repo: repo.id, fetched: head, head, dirty: false, reached: lineage, lineage });
        return ran();
      }
      const copy = state.copies.get(dir);
      const repo = copy && state.repos.get(copy.repo);
      if (!copy || !repo) return fatal("not a git repository");
      switch (verb) {
        case "rev-parse": return ran(rest[0] === "HEAD" ? `${copy.head}\n` : "true\n");
        case "fetch": {
          const wanted = rest.filter((word) => !word.startsWith("-"))[1];
          if (wanted === undefined) return ran();
          const asked = /^pull\/(\d+)\/head$/.exec(wanted);
          const commits = asked ? arrived(repo, now).find((pull) => String(pull.number) === asked[1])?.pushes ?? [] : repo.branches[wanted] ?? [];
          const found = latest(commits, now);
          if (!found) return fatal(`couldn't find remote ref ${wanted}`);
          copy.fetched = found.sha;
          copy.reached = upTo(commits, found.sha, now);
          return ran();
        }
        case "reset":
        case "clean":
          copy.dirty = false;
          return ran();
        case "checkout":
          copy.head = copy.fetched;
          copy.lineage = copy.reached;
          copy.dirty = false;
          return ran();
        case "add": return ran();
        case "status": return ran(copy.dirty ? " M src/columns.ts\n" : "");
        case "commit":
          if (!copy.dirty) return ran("nothing to commit, working tree clean\n", 1);
          copy.head = mint(state);
          copy.lineage = [...copy.lineage, copy.head];
          copy.dirty = false;
          return ran();
        case "push": {
          const to = named(rest[0] ?? "");
          const refspec = rest[1] ?? "";
          const forced = refspec.startsWith("+") || rest.includes("--force");
          const branch = refspec.replace(/^\+?HEAD:refs\/heads\//, "");
          const pull = [...state.repos.values()].flatMap((found) => found.pulls.map((held) => ({ held, home: found }))).find(({ held }) => held.state === "open" && held.headRepo === to && held.branch === branch);
          const target = state.repos.get(to);
          const mayPush = (found: SimRepo | undefined) => login !== undefined && (found?.may[login] === "admin" || found?.may[login] === "push");
          if (!(mayPush(target) || (pull?.held.canModify && mayPush(pull.home)))) return fatal(`unable to access 'https://github.com/${to}.git/': The requested URL returned error: 403`);
          const there = latest(pull ? pull.held.pushes : target?.branches[branch] ?? [], now);
          if (there && !forced && !copy.lineage.includes(there.sha)) return ran("", 1, ` ! [rejected]        HEAD -> ${branch} (non-fast-forward)\nerror: failed to push some refs to 'https://github.com/${to}.git'`);
          const pushed: SimCommit = { sha: copy.head, at: now, fate: "pass" };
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
    const copy = state.copies.get(cwd);
    if (review) {
      const pull = state.repos.get(review[2] ?? "")?.pulls.find((found) => String(found.number) === review[1]);
      if (!pull) return undefined;
      const round = pull.rounds[pull.reviewed] ?? "approve";
      pull.reviewed += 1;
      const reasons = round === "approve" ? ["One change, with a test that fails without it."] : round === "fix" ? [`${pull.files[0] ?? "The change"} has no test that fails without the fix.`] : ["It replaces working code with a rewrite nobody asked for."];
      return `I read the diff against the repository's rules.\n\n${reasons.join("\n")}\n\n${JSON.stringify({ verdict: round, reasons })}`;
    }
    if (fix) {
      const pull = state.repos.get(fix[2] ?? "")?.pulls.find((found) => String(found.number) === fix[1]);
      if (!pull || !copy) return undefined;
      if (!pull.fixable) return "I could not find a change that makes the tests pass.";
      copy.dirty = true;
      return `Added the missing test and made it pass in ${pull.files[0] ?? "the change"}.`;
    }
    if (ci) {
      const repo = state.repos.get(ci[2] ?? "");
      if (!repo || !copy) return undefined;
      if (!repo.fixable) return "The failure is not in the code: the runner has no network.";
      copy.dirty = true;
      return "The carry test failed because the adder dropped the last column. Restored it.";
    }
    return undefined;
  };
}
