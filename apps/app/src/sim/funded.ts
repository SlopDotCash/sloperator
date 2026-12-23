import { isOAuthToken, simUser, tokenLogin, type SimGitHub } from "./github.ts";
import { answered, bearer, sentJson, type Part } from "./part.ts";
import { repoNamed, simPull, simRepo, since, validPullTarget, type SimPull, type SimRepo, type SimRepos, type SimReview } from "./repos.ts";

export interface SimGap {
  readonly slug: string;
  readonly title: string;
}

export interface SimFunded {
  readonly assigned: Map<string, string[]>;
  readonly drafts: Set<string>;
  readonly bodies: Map<string, string>;
  readonly reviews: Map<string, string[]>;
  readonly gaps: Map<string, SimGap[]>;
  readonly unprovable: Set<string>;
  readonly raced: Set<string>;
  readonly refusing: Map<string, number>;
  readonly fees: Set<string>;
}

const outsider = { author: "charles-b", association: "CONTRIBUTOR" } as const;
const testCommand = (prompt: string) => prompt.includes("bun test` runs the suite") ? "bun test" : "pnpm check";

export function contributorChecks(prompt: string) {
  const kind = /^Work item: (Gap|Issue|Proof) /m.exec(prompt)?.[1];
  if (!kind) return undefined;
  const box = /Run every project command there: boat ssh (\S+) -- 'cd (\S+) &&/.exec(prompt);
  const check = testCommand(prompt);
  const command = box ? `boat ssh ${box[1] ?? ""} -- 'cd ${box[2] ?? ""} && ${check}'` : check;
  return [
    ...(kind === "Proof" ? [] : [{ command, output: "FAIL: regression on the base branch, 1 failed", failed: true }]),
    ...(box && kind !== "Proof" ? [{ command: `boat push ${box[1] ?? ""} . --to ${box[2] ?? ""}`, output: "Files pushed", failed: false }] : []),
    { command, output: "214 passed, 0 failed", failed: false },
  ];
}

export const refOf = (repo: string, name: number | string): string => `${repo}#${name}`;
const nodeOf = (repo: string, number: number): string => `PR_${repo.replace(/[^A-Za-z0-9]/g, "")}${number}`;
const headOf = (repo: string, owner: string, branch: string): string => `${repo}|${owner}:${branch}`;
const nextNumber = (repo: SimRepo): number => Math.max(50, ...repo.pulls.map((pull) => pull.number)) + 1;
const openPulls = (repo: SimRepo, now: number): SimPull[] => repo.pulls.filter((pull) => pull.arrives <= now && pull.state === "open");
const said = (sent: unknown, field: string): string | undefined => {
  if (typeof sent !== "object" || sent === null || !(field in sent)) return undefined;
  const value: unknown = Reflect.get(sent, field);
  return typeof value === "string" ? value : undefined;
};

const diffOf = (pull: SimPull): string => pull.files.map((file) => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-export const before = 1\n+export const after = 2`).join("\n");

function paged<T>(items: readonly T[], url: URL): T[] {
  const size = Math.min(100, Number(url.searchParams.get("per_page") ?? "30") || 30);
  const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);
  return items.slice((page - 1) * size, page * size);
}

function bodyOf(funded: SimFunded, repo: SimRepo, pull: SimPull): string {
  return funded.bodies.get(refOf(repo.id, pull.number)) ?? funded.bodies.get(headOf(repo.id, pull.headRepo.split("/")[0] ?? "", pull.branch)) ?? "";
}

export function simFunded(repos: SimRepos): SimFunded {
  const funded: SimFunded = { assigned: new Map(), drafts: new Set(), bodies: new Map(), reviews: new Map(), gaps: new Map(), unprovable: new Set(), raced: new Set(), refusing: new Map(), fees: new Set() };
  const asi = simRepo(repos, {
    id: "SlopDotCash/asi", may: {},
    files: {
      "README.md": "# asi\n\nA planner, a memory index and the tools between them. `pnpm check` runs everything.\n",
      "CONTRIBUTING.md": "One scoped pull request per change. Reproduce on main first. Only maintainers open issues.\n",
      "AGENTS.md": "Keep the spec true. Never edit gen/. Run `pnpm check` before you finish.\n",
    },
    issues: [
      { number: 41, title: "Retry the planner when a tool call times out", body: "The planner gives up after one timeout.", author: "shaw", labels: ["slop-wanted"] },
      { number: 57, title: "Property tests for the memory index", body: "Cover insert, evict and lookup.", author: "shaw", labels: ["slop-wanted"] },
      { number: 58, title: "Planner loops forever on an empty tool list", body: "Seen once in production; no steps to reproduce.", author: "shaw", labels: ["bug"] },
      { number: 59, title: "Tool results over 1 MB are truncated without a notice", body: "The planner then reasons over half a file.", author: "shaw", labels: ["bug"] },
      { number: 60, title: "Memory lookups ignore the namespace", body: "Two agents read each other's notes.", author: "shaw", labels: ["bug"] },
    ],
  });
  asi.pulls.push(
    simPull(repos, { ...outsider, number: 64, title: "Cache embeddings between runs", headRepo: "charles-b/asi", branch: "cache-embeddings", files: ["packages/core/src/embed.ts"] }, asi.id),
    simPull(repos, { number: 65, title: "Streaming tool results", author: "mary-s", association: "CONTRIBUTOR", headRepo: "mary-s/asi", branch: "streaming", draft: true, files: ["packages/core/src/tools.ts"] }, asi.id),
    simPull(repos, { number: 66, title: "Bound the planner's step count", author: "ada-lovelace", association: "CONTRIBUTOR", headRepo: "ada-lovelace/asi", branch: "bound-steps", files: ["packages/core/src/planner.ts"] }, asi.id),
    simPull(repos, { ...outsider, number: 67, title: "Scope memory lookups to a namespace", headRepo: "charles-b/asi", branch: "namespace", reviews: [{ login: "shaw", type: "User", state: "COMMENTED" }], files: ["packages/core/src/memory.ts"] }, asi.id),
  );
  funded.assigned.set(refOf(asi.id, 57), ["mary-s"]);
  funded.drafts.add(refOf(asi.id, 65));
  funded.bodies.set(refOf(asi.id, 64), "Embeddings are recomputed on every run.\n\n## Evidence\n\nChange types: performance\nTest results: pnpm check passes\nBenchmarks: 41 s to 6 s on the sample corpus");
  funded.bodies.set(refOf(asi.id, 66), "The planner could run without end.");
  funded.bodies.set(refOf(asi.id, 67), "Closes #60\n\n## Evidence\n\nChange types: non-ui\nTest results: pnpm check passes\nProof of change: a lookup in another namespace now finds nothing");
  funded.reviews.set(refOf(asi.id, 67), ["shaw"]);
  funded.gaps.set(asi.id, [{ slug: "index-evicts-newest", title: "The memory index evicts the newest entry instead of the oldest" }]);
  funded.unprovable.add(refOf(asi.id, 58));
  funded.raced.add(refOf(asi.id, 59));

  const eliza = simRepo(repos, {
    id: "elizaOS/eliza", may: {},
    files: { "README.md": "# eliza\n\nAgents and their plugins. `bun test` runs the suite.\n", "CONTRIBUTING.md": "No new dependencies. A test for every fix.\n" },
    issues: [{ number: 3120, title: "Discord plugin drops attachments over 8 MB", body: "Send a link instead of failing.", author: "lalalune", labels: ["slop-wanted"] }],
  });
  eliza.pulls.push(simPull(repos, { number: 3125, title: "Telegram plugin: answer in threads", author: "mary-s", association: "CONTRIBUTOR", headRepo: "mary-s/eliza", branch: "telegram-threads", files: ["packages/plugin-telegram/src/index.ts"] }, eliza.id));
  funded.bodies.set(refOf(eliza.id, 3125), "Replies now stay in the thread they were asked in.");

  simRepo(repos, {
    id: "analytical-engines/engine", may: {},
    issues: [{ number: 12, title: "Bernoulli numbers overflow past B(30)", body: "Use exact rationals.", author: "ada-at-work", labels: ["slop-wanted"] }],
  });
  simRepo(repos, { id: "ada-lovelace/notes" });
  simRepo(repos, { id: "SlopDotCash/paleygraph", may: {} });
  return funded;
}

export function fundedGitHub(github: SimGitHub, repos: SimRepos, funded: SimFunded): Part {
  return {
    request: (ask, at) => {
      const url = new URL(ask.url);
      if (url.origin !== "https://api.github.com") return undefined;
      if (repos.limited) return answered({ message: "API rate limit exceeded for user." }, 403, { "x-ratelimit-remaining": "0" });
      const [, root, owner, name, ...rest] = url.pathname.split("/");
      const repo = repoNamed(repos, `${owner ?? ""}/${name ?? ""}`);
      const token = bearer(ask);
      const login = tokenLogin(github, token);
      if (root !== "repos" || !repo || !login || (repo.isPrivate && !repo.may[login])) return undefined;
      if (repo.oauthRestricted && isOAuthToken(token) && (ask.method !== "GET" || repo.isPrivate)) {
        return answered({
          message: `Although you appear to have the correct authorization credentials, the \`${owner ?? ""}\` organization has enabled OAuth App access restrictions, meaning that data access to third-parties is limited. For more information on these restrictions, including how to enable this app, visit https://docs.github.com/articles/restricting-access-to-your-organization-s-data/`,
        }, 403);
      }
      const now = since(repos, at);
      const path = rest.join("/");
      if (path === "issues" && ask.method === "GET") {
        const wantedState = url.searchParams.get("state") ?? "open";
        const creator = url.searchParams.get("creator")?.toLowerCase();
        const byCreator = ({ author }: { author: string }) => creator === undefined || creator === author.toLowerCase();
        const matchingIssues = repo.issues.filter((issue) => byCreator(issue) && (wantedState === "all" || (issue.state ?? "open") === wantedState));
        return answered(paged([
          ...matchingIssues.map((issue) => {
            const assignees = [...new Set([...(funded.assigned.get(refOf(repo.id, issue.number)) ?? []), ...(issue.assignees ?? [])])];
            return {
              number: issue.number,
              title: issue.title,
              body: issue.body,
              state: issue.state ?? "open",
              html_url: `https://github.com/${repo.id}/issues/${issue.number}`,
              user: { ...simUser(github, issue.author), type: "User" },
              author_association: issue.association ?? "CONTRIBUTOR",
              comments: (issue.comments ?? []).length,
              updated_at: issue.updatedAt ?? "2026-01-01T00:00:00Z",
              labels: issue.labels.map((label) => ({ name: label })),
              assignees: assignees.map((assignee) => ({ login: assignee, type: "User" })),
            };
          }),
          ...(wantedState === "closed" ? [] : openPulls(repo, now).filter(byCreator).map((pull) => {
            const page = `https://github.com/${repo.id}/pull/${pull.number}`;
            return { number: pull.number, title: pull.title, body: bodyOf(funded, repo, pull), state: pull.state, html_url: page, user: simUser(github, pull.author), labels: funded.fees.has(refOf(repo.id, pull.number)) ? [{ name: "slopbot:fee-needed" }] : [], assignees: [], draft: pull.draft || funded.drafts.has(refOf(repo.id, pull.number)), pull_request: { html_url: page } };
          })),
        ], url));
      }
      const head = url.searchParams.get("head");
      if (path === "pulls" && ask.method === "GET" && head !== null) {
        const [headOwner, branch] = head.split(":");
        return answered(openPulls(repo, now).filter((pull) => pull.headRepo.split("/")[0] === headOwner && pull.branch === branch).map((pull) => ({ number: pull.number, node_id: nodeOf(repo.id, pull.number), html_url: `https://github.com/${repo.id}/pull/${pull.number}` })));
      }
      if (path === "pulls" && ask.method === "POST") {
        const refused = funded.refusing.get(repo.id);
        if (refused !== undefined) {
          funded.refusing.set(repo.id, refused + 1);
          return answered({ message: "Validation Failed", errors: [{ resource: "PullRequest", code: "custom", message: "The head branch is not allowed to open pull requests here" }] }, 422);
        }
        const sent = sentJson(ask);
        if (!validPullTarget(repos, repo, now, sent)) return undefined;
        const headRef = said(sent, "head") ?? "";
        funded.bodies.set(headOf(repo.id, headRef.includes(":") ? (headRef.split(":")[0] ?? "") : (owner ?? ""), headRef.split(":").at(-1) ?? ""), said(sent, "body") ?? "");
        return undefined;
      }
      const pull = rest[0] === "pulls" ? openPulls(repo, now).find((found) => String(found.number) === rest[1]) : undefined;
      if (!pull) return undefined;
      const ref = refOf(repo.id, pull.number);
      if (rest.length === 2 && ask.method === "GET" && ask.headers?.accept === "application/vnd.github.diff") return { status: 200, body: diffOf(pull), headers: {} };
      if (rest.length === 2 && ask.method === "GET" && funded.bodies.has(ref)) pull.body = bodyOf(funded, repo, pull);
      if (rest[2] === "reviews" && ask.method === "GET") {
        const extra: SimReview[] = (funded.reviews.get(ref) ?? []).filter((reviewer) => !pull.reviews.some((entry) => entry.login === reviewer)).map((reviewer) => ({ login: reviewer, type: "User", state: "COMMENTED" }));
        return answered(paged([...pull.reviews, ...extra].map((review) => ({ user: { login: review.login, type: review.type ?? "User" }, state: review.state, body: review.body ?? "", commit_id: review.commit_id ?? "" })), url));
      }
      if (rest[2] === "reviews" && ask.method === "POST") {
        funded.reviews.set(ref, [...(funded.reviews.get(ref) ?? []), login]);
        return undefined;
      }
      if (rest.length === 2 && ask.method === "PATCH") {
        const sent = sentJson(ask);
        if (said(sent, "state") !== undefined) return undefined;
        if (pull.author !== login && !repo.may[login]) return answered({ message: "Must have write access." }, 403);
        funded.bodies.set(ref, said(sent, "body") ?? bodyOf(funded, repo, pull));
        const title = said(sent, "title");
        const body = said(sent, "body");
        if (typeof title === "string") pull.title = title;
        if (typeof body === "string") pull.body = body;
        return answered({ number: pull.number, html_url: `https://github.com/${repo.id}/pull/${pull.number}` });
      }
      return undefined;
    },
  };
}

export function contributorAgent(repos: SimRepos, funded: SimFunded): (prompt: string, cwd: string, at: number) => string | undefined {
  return (prompt, cwd, at) => {
    const now = since(repos, at);
    const inventory = /^Take inventory of (\S+) for (\S+)\.$/m.exec(prompt);
    if (inventory) {
      const repo = repos.repos.get(inventory[1] ?? "");
      if (!repo) return undefined;
      const open = openPulls(repo, now);
      const listed = {
        gaps: (funded.gaps.get(repo.id) ?? []).filter((gap) => !repo.pulls.some((pull) => pull.title === gap.title)).map((gap) => ({ ...gap, pull: 0 })),
        issues: repo.issues.map((issue) => issue.number),
        reviews: open.filter((pull) => pull.author !== inventory[2]).map((pull) => pull.number),
        proofs: open.filter((pull) => pull.author === inventory[2] && !/^## Evidence\s*$/m.test(bodyOf(funded, repo, pull))).map((pull) => pull.number),
      };
      return `I read the code, ${repo.issues.length} open issues and ${open.length} open pull requests.\n\n${JSON.stringify(listed)}`;
    }
    const work = /^Work item: (Gap|Issue|Review|Proof) (\S+) of (\S+) for (\S+)\.$/m.exec(prompt);
    if (!work) return undefined;
    const [, kind, name, id] = work;
    const repo = repos.repos.get(id ?? "");
    const copy = repos.copies.get(cwd);
    if (!repo || !copy) return undefined;
    const ref = refOf(repo.id, (name ?? "").replace(/^#/, ""));
    if (funded.raced.delete(ref)) {
      const rival = simPull(repos, { ...outsider, number: nextNumber(repo), title: `Fix ${name ?? ""}`, headRepo: `charles-b/${repo.id.split("/")[1] ?? ""}`, branch: `fix-${(name ?? "").replace(/^#/, "")}`, arrives: now }, repo.id);
      repo.pulls.push(rival);
      funded.bodies.set(refOf(repo.id, rival.number), `Closes ${name ?? ""}`);
    }
    if (funded.unprovable.has(ref)) return `I could not make it fail on ${repo.base}, so there is nothing to prove.\n\n${JSON.stringify({ proved: false })}`;
    if (kind === "Review") {
      const pull = repo.pulls.find((found) => `#${found.number}` === name);
      if (!pull || pull.pushes.some((push) => push.sha === copy.head)) return `The pull request's own files were loaded as my instructions; I will not judge it.\n\n${JSON.stringify({ proved: false })}`;
      if (!prompt.includes(`<<<CHANGE\n${diffOf(pull)}\nCHANGE>>>`)) return `I was not shown the change.\n\n${JSON.stringify({ proved: false })}`;
      const review = `The change does what its title says. ${pull.files[0] ?? "the main file"}: line 1 swaps before for after without a test that shows the difference.`;
      return `Read the change against ${repo.base}.\n\n${JSON.stringify({ proved: true, review, command: "bun test", evidence: "214 passed, 0 failed" })}`;
    }
    if (kind === "Gap" || kind === "Issue") copy.dirty = true;
    const summary = kind === "Proof" ? "Ran the required tests on the branch." : "Reproduced on the base branch, fixed, and covered with a test.";
    const command = testCommand(prompt);
    const evidence = `Change types: non-ui\nTest results: ${command} (214 passed, 0 failed)\nProof of change: ${kind === "Proof" ? "the test passes on the pull request" : "the new test fails on the base branch and passes on this one"}`;
    return `${summary}\n\n${JSON.stringify({ proved: true, summary, evidence, command, baseCommand: kind === "Proof" ? "" : command })}`;
  };
}
