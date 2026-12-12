import type { Answer, Ask } from "../host.vibe";
import { measured } from "../sha256.ts";
import { answered, bearer, escapeRegExp, sentJson, type Files, type Part } from "./part.ts";

export interface SimWanted {
  readonly number: number;
  readonly title: string;
  readonly description: string;
  readonly link: string;
  state: "open" | "done" | "withdrawn";
}

export interface SimProject {
  readonly id: string;
  readonly repository: string;
  readonly branch: string;
  readonly symbol: string;
  readonly decimals: number;
  readonly revision: string;
  readonly contribution: Readonly<Record<string, string | readonly string[]>>;
  readonly wanted: SimWanted[];
  cap: string;
  vault: string;
  status: "active" | "paused";
  cleared: boolean;
}

export interface SimRun {
  readonly id: string;
  readonly owner: string;
  readonly key: string;
  readonly clientRunId: string;
  readonly projectId: string;
  readonly repository: string;
  readonly provider: string;
  readonly model: string;
  readonly client: string;
  readonly pulls: string[];
  readonly events: Map<string, { readonly occurredAt: string; readonly githubUrl: string; readonly githubObjectId: string | null }>;
  intent?: { readonly capability: string; readonly sha256: string; readonly bytes: number; readonly contentType: string; readonly expiresAt: number; consumed: boolean };
  trace?: string;
  finalized: boolean;
  structure?: Structure;
  doubling?: string;
}

export type Structure = "session_export" | "not_session_export" | "unknown_cleaner" | "identity_mismatch" | "repository_mismatch" | "invalid_window" | "missing_commit" | "too_few_events";

const cleanerPattern = /^slop-session-cleaner-[1-9][0-9]*$/u;
const commitPattern = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u;
const clockSkewMs = 300_000;
const nullableText = (value: unknown): boolean => value === null || typeof value === "string";
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const lineValue = (line: string): unknown => {
  try { return JSON.parse(line); } catch { return undefined; }
};
const isHeader = (value: unknown): value is Record<string, unknown> & { readonly cleaner: string; readonly provider: string; readonly model: string; readonly client: string; readonly repository: string; readonly startedAt: string | null; readonly endedAt: string | null; readonly endCommit: string | null } =>
  isRecord(value) && value.format === "slop-session-v1" && ["cleaner", "provider", "model", "client", "repository"].every((name) => typeof value[name] === "string") && ["startedAt", "endedAt", "endCommit"].every((name) => nullableText(value[name]));
const instantOf = (at: string | null): number => (at === null ? Number.NaN : Date.parse(at));

export function structureOf(body: string, run: Pick<SimRun, "provider" | "model" | "client" | "repository">, finalizedAt: number): Structure {
  const [header, ...events] = body.split("\n").filter((line) => line.trim() !== "").map(lineValue);
  if (!isHeader(header) || !events.every((event) => isRecord(event) && typeof event.kind === "string")) return "not_session_export";
  if (!cleanerPattern.test(header.cleaner)) return "unknown_cleaner";
  if (header.provider !== run.provider || header.model !== run.model || header.client !== run.client) return "identity_mismatch";
  if (header.repository.toLowerCase() !== run.repository.toLowerCase()) return "repository_mismatch";
  const started = instantOf(header.startedAt);
  const ended = instantOf(header.endedAt);
  if (!(started <= ended && ended <= finalizedAt + clockSkewMs)) return "invalid_window";
  if (header.endCommit === null || !commitPattern.test(header.endCommit)) return "missing_commit";
  const kinds = new Set(events.map((event) => (isRecord(event) ? event.kind : undefined)));
  if (!kinds.has("assistant") || !kinds.has("tool_call")) return "too_few_events";
  return "session_export";
}

function doublingOf(run: SimRun, structure: Structure): string {
  const opened = new Set([...run.events.values()].map((event) => event.githubObjectId).filter((id) => id !== null)).size;
  if (structure !== "session_export") return structure;
  if (opened === 0) return "no_pull_request";
  return opened > 1 ? "several_pull_requests" : "eligible";
}

export interface SimSlop {
  readonly projects: SimProject[];
  readonly flows: Map<string, { readonly capability: string; readonly until: number; polls: number }>;
  readonly assertions: Map<string, number>;
  readonly sessions: Map<string, number>;
  readonly runs: SimRun[];
  readonly down: string[];
  readonly retryAfter: Map<string, number>;
  login: string;
  approves: boolean;
  limitBytes: number;
}

const dollars = (whole: number): string => `${whole}000000`;
const sha = (seed: string): string => seed.repeat(40).slice(0, 40);

function project(id: string, repository: string, pool: number, held: number, context: SimProject["contribution"], wanted: readonly (readonly [number, string, string])[] = []): SimProject {
  return {
    id, repository, branch: "main", symbol: "USDC", decimals: 6, revision: sha(String(id.length % 10) + "c4f"), contribution: context, cap: dollars(pool), vault: dollars(held), status: "active", cleared: true,
    wanted: wanted.map(([number, title, description]) => ({ number, title, description, link: `https://github.com/${repository}/issues/${number}`, state: "open" })),
  };
}

export function simSlop(): SimSlop {
  return {
    projects: [
      project("asi", "SlopDotCash/asi", 2000, 2600, { approvedScope: "Bug fixes and test coverage in packages/core.", requiredTests: ["pnpm check"], reviewExpectations: "One scoped pull request with before and after proof." }, [[41, "Retry the planner when a tool call times out", "The planner gives up after one timeout."], [57, "Property tests for the memory index", "Cover insert, evict and lookup."]]),
      { ...project("eliza", "elizaOS/eliza", 1200, 1200, { approvedScope: "Plugins and documentation.", contributionGuide: "Read CONTRIBUTING.md; no new dependencies.", requiredTests: ["bun test"] }, [[3120, "Discord plugin drops attachments over 8 MB", "Send a link instead of failing."]]), symbol: "USDG" },
      project("analytical-engine", "analytical-engines/engine", 500, 800, { approvedScope: "Anything labelled slop-wanted.", requiredTests: ["pnpm check", "pnpm lint"], maintainerNotes: "Keep the spec true; never edit gen/." }, [[12, "Bernoulli numbers overflow past B(30)", "Use exact rationals."]]),
      project("notes", "ada-lovelace/notes", 50, 75, { approvedScope: "Typos and broken links.", requiredTests: [] }),
      { ...project("paleygraph", "SlopDotCash/paleygraph", 0, 0, { approvedScope: "Graph constructions and proofs." }), symbol: "PALEY", decimals: 18, cap: "100000000000000000000000", vault: "250000000000000000000000" },
      project("charter", "charter-dao/charter", 900, 0, { approvedScope: "Governance contracts." }),
      { ...project("fly-ai", "fly-ai/runtime", 700, 700, { approvedScope: "Runtime fixes." }), status: "paused", cleared: false },
    ],
    flows: new Map(), assertions: new Map(), sessions: new Map(), runs: [], down: [], retryAfter: new Map(),
    login: "ada-lovelace", approves: true, limitBytes: 8_388_608,
  };
}

const identity = "https://identity.slop.cash";
const api = "https://api.slop.cash";
const site = "https://slop.cash";
const flowSeconds = 300;
const sessionSeconds = 600;
const intentSeconds = 300;
const refused = (status: number, error: string, message = ""): Answer => answered({ error, message }, status);
const stablecoins = ["USDC", "USDG"];
const grouped = (digits: string): string => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const displayOf = (found: SimProject): string => {
  const whole = grouped(found.cap.slice(0, -found.decimals).replace(/^0+(?=\d)/, "") || "0");
  return stablecoins.includes(found.symbol) ? `$${whole}` : `${whole} ${found.symbol}`;
};
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const fields = (ask: Ask): Record<string, unknown> => {
  const sent = sentJson(ask);
  return typeof sent === "object" && sent !== null ? { ...sent } : {};
};

function listed(found: SimProject): unknown {
  return {
    id: found.id, status: found.status, listingTier: "funded",
    repositories: [{ id: found.repository, integrationBranch: found.branch }],
    contribution: found.contribution,
    reward: { kind: "monthly-pool", currency: found.symbol, chain: found.symbol === "USDG" ? "robinhood" : "base", cycle: "calendar-month-utc", monthlyCapMinor: found.cap, monthlyCapDisplay: displayOf(found), committedMinor: "0", paymentMode: "disabled", feeBasisPoints: 200, fundingState: "pledged", cycleCaps: [{ cycleId: "2026-10", monthlyCapMinor: "0" }] },
    rewardAsset: { network: found.symbol === "USDG" ? "robinhood" : "base", kind: stablecoins.includes(found.symbol) ? "stablecoin" : "token", symbol: found.symbol, decimals: found.decimals },
  };
}

function reads(slop: SimSlop, path: string, at: number): Answer | undefined {
  const shown = slop.projects.filter((found) => found.cleared);
  if (path === "/.well-known/slop/projects.json") {
    return answered({ schemaVersion: "1", projects: shown.map((found) => ({ project_id: found.id, project_url: `${site}/projects/${found.id}/`, repository: found.repository, skill: `${site}/projects/${found.id}/SKILL.md`, skill_source: "", review_skill: "", review_skill_manifest: "", wanted: `${site}/api/v1/projects/${found.id}/wanted` })) });
  }
  if (path === "/api/v1/projects") return answered({ schemaVersion: "1", projects: slop.projects.map(listed), restrictions: [] });
  if (path === "/api/v1/pool-funding") {
    const observed = new Date(at).toISOString();
    return answered({ schema: "slop-pool-funding-v1", projects: slop.projects.map((found) => ({ projectId: found.id, vaults: [{ network: "base-mainnet", vault: `0x${sha(found.id.length.toString(16))}`, freeBalance: found.vault, totalGrossWithdrawn: "0", blockTime: observed, observedAt: observed, monthStarts: [], openPledgedGross: "0", pledges: [] }] })) });
  }
  if (path === "/api/v1/merge-activity") {
    return answered({ schema: "slop-merge-activity-v1", waitingDays: 7, medianWindowDays: 30, projects: shown.map((found, index) => ({ projectId: found.id, repositories: [{ repository: found.repository, observedAt: new Date(at).toISOString(), lastAttemptFailed: false, lastMergedAt: null, waitingOutside: index, waitingCapped: false, mergedOutsideLast30Days: 4 * (index + 1), medianHoursToMerge: 6 + 5 * index, openOutside: index * 2, openOutsideCapped: false, wantedIssues: found.wanted.filter((item) => item.state === "open").map((item) => ({ number: item.number, title: item.title, url: item.link, openPullRequests: 0 })) }] })) });
  }
  const manifest = /^\/projects\/([^/]+)\/skill-manifest\.json$/.exec(path);
  const detail = /^\/api\/v1\/projects\/([^/]+)(\/wanted)?$/.exec(path);
  const found = slop.projects.find((each) => each.id === (manifest?.[1] ?? detail?.[1]));
  if (!manifest && !detail) return undefined;
  if (!found || found.status !== "active") return manifest ? { status: 404, body: "Project not found.", headers: { "content-type": "text/plain; charset=utf-8" } } : refused(404, "not_found", "Project not found");
  if (manifest) return answered({ schemaVersion: "1", projectId: found.id, repository: found.repository, revision: found.revision });
  if (detail?.[2]) return answered({ projectId: found.id, items: found.wanted.map((item) => ({ ...item, repository: found.repository, createdAt: "2026-12-01T00:00:00.000Z" })) });
  return answered({ schemaVersion: "1", project: listed(found), revision: 3, manifestSha256: sha("ab"), updatedAt: "2026-12-01T00:00:00.000Z", skillsPublished: found.cleared, vetting: {} });
}

function signIns(slop: SimSlop, ask: Ask, at: number): Answer | undefined {
  if (ask.url === `${identity}/v1/oauth/start`) {
    if (fields(ask).audience !== "private-trace-api") return refused(400, "invalid_request");
    const flowId = `flow_${String(slop.flows.size + 1).padStart(24, "0")}`;
    const capability = `poll_${flowId}`.padEnd(43, "0");
    slop.flows.set(flowId, { capability, until: at + flowSeconds * 1000, polls: 0 });
    return answered({ flowId, authorizationUrl: `${identity}/v1/oauth/authorize?flow_id=${flowId}&state=${flowId.slice(5)}`, pollCapability: capability, expiresAt: new Date(at + flowSeconds * 1000).toISOString(), pollAfterSeconds: 2 }, 201);
  }
  if (ask.url === `${identity}/v1/oauth/poll`) {
    const failed = outage(slop, "poll");
    if (failed) return failed;
    const sent = fields(ask);
    if (sent.audience !== "private-trace-api") return refused(400, "invalid_request");
    const flowId = text(sent.flowId);
    const flow = slop.flows.get(flowId);
    if (!flow || flow.capability !== sent.pollCapability || at >= flow.until) return refused(410, "flow_unavailable", "Identity flow is unavailable");
    flow.polls += 1;
    if (!slop.approves || flow.polls < 3) return answered({ status: "pending", retryAfterSeconds: 2 }, 202, { "retry-after": "2" });
    slop.flows.delete(flowId);
    const assertion = `assertion-${flowId}`.padEnd(40, "0");
    slop.assertions.set(assertion, at + 60_000);
    return answered({ status: "complete", assertion, assertionType: "SlopIdentity", expiresAt: new Date(at + 60_000).toISOString() });
  }
  if (ask.url === `${api}/api/v1/auth/session`) {
    const header = ask.headers?.["x-slop-identity-assertion"] ?? "";
    const expires = slop.assertions.get(header);
    slop.assertions.delete(header);
    if (expires === undefined || at >= expires) return refused(401, "unauthorized", "Identity authentication failed");
    const payload = btoa(JSON.stringify({ githubLogin: slop.login })).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    const token = `v1.${payload}.session-${slop.sessions.size + 1}`;
    slop.sessions.set(token, at + sessionSeconds * 1000);
    return answered({ token, tokenType: "Bearer", expiresAt: new Date(at + sessionSeconds * 1000).toISOString() });
  }
  return undefined;
}

const identifier = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const idempotent = /^[A-Za-z0-9_-]{16,128}$/;
const exact = /^[@~]?[A-Za-z0-9](?:[A-Za-z0-9._:@/+~-]{0,126}[A-Za-z0-9])?$/;
const contentTypes = ["text/plain", "application/x-ndjson"];

const stateOf = (run: SimRun): string => (run.finalized ? "finalized" : run.trace === undefined ? "awaiting_trace" : "trace_uploaded");

function outage(slop: SimSlop, step: string): Answer | undefined {
  const wait = slop.retryAfter.get(step);
  if (wait !== undefined) {
    slop.retryAfter.delete(step);
    return answered({ error: "rate_limited", message: "Too many requests" }, 429, { "retry-after": String(wait) });
  }
  const index = slop.down.indexOf(step);
  if (index < 0) return undefined;
  slop.down.splice(index, 1);
  return refused(503, "private_intake_unavailable", "Private trace intake is unavailable");
}

function writes(slop: SimSlop, ask: Ask, at: number, files: Files): Answer | undefined {
  if (!ask.url.startsWith(`${api}/api/v1/`)) return undefined;
  const path = ask.url.slice(api.length + "/api/v1".length);
  const upload = /^\/trace-uploads\/([^/]+)$/.exec(path);
  if (upload && ask.method === "PUT") {
    const run = slop.runs.find((each) => each.intent?.capability === upload[1]);
    if (!run?.intent) return refused(404, "not_found", "Upload capability not found");
    if (run.intent.consumed || at >= run.intent.expiresAt) return refused(410, "upload_capability_invalid", "Upload capability is used or expired");
    if (run.finalized) return refused(409, "run_finalized");
    const body = ask.body ?? (ask.file === undefined ? undefined : files.read(ask.file));
    if (body === undefined) return refused(400, "invalid_request", "missing trace body");
    const sent = measured(body);
    if (ask.headers?.["content-type"] !== run.intent.contentType) return refused(422, "intent_mismatch", "Trace content type does not match upload intent");
    if (sent.bytes !== run.intent.bytes) return refused(422, "intent_mismatch", "Trace size does not match upload intent");
    if (ask.headers.digest !== `sha-256=${sent.sha256}` || sent.sha256 !== run.intent.sha256) return refused(422, "digest_mismatch", "Trace digest does not match its bytes");
    const failed = outage(slop, "put");
    if (failed) return failed;
    run.trace = body;
    run.intent.consumed = true;
    return answered({ serverRunId: run.id, clientRunId: run.clientRunId, traceObjectId: `sha256:${sent.sha256}`, traceSha256: sent.sha256, sizeBytes: sent.bytes, state: "trace_uploaded" }, 201);
  }
  const route = /^\/runs(?:\/([^/]+)\/(trace-intents|events|finalize))?$/.exec(path);
  if (!route || ask.method !== "POST") return undefined;
  if ((slop.sessions.get(bearer(ask)) ?? 0) <= at) return refused(401, "unauthorized");
  const key = ask.headers?.["idempotency-key"] ?? "";
  if (!idempotent.test(key)) return refused(400, "invalid_idempotency_key");
  const sent = fields(ask);
  const failed = outage(slop, route[2] ?? "run");
  if (failed) return failed;
  if (!route[1]) {
    const existing = slop.runs.find((each) => each.key === key);
    if (existing) return answered({ serverRunId: existing.id, clientRunId: existing.clientRunId, state: stateOf(existing) });
    const home = slop.projects.find((each) => each.id === sent.projectId);
    if (!identifier.test(text(sent.clientRunId))) return refused(400, "invalid_request", "invalid clientRunId");
    if (!home || home.status !== "active") return refused(400, "invalid_request", "invalid projectId");
    if (home.repository !== sent.repository) return refused(400, "invalid_request", "Invalid repository");
    if (home.revision !== sent.projectPolicyRevision) return refused(400, "invalid_request", "invalid projectPolicyRevision");
    for (const name of ["provider", "model", "client", "clientVersion"]) if (!exact.test(text(sent[name]))) return refused(400, "invalid_request", `invalid ${name}`);
    const run: SimRun = { id: `run-${slop.runs.length + 1}`, owner: slop.login, key, clientRunId: text(sent.clientRunId), projectId: home.id, repository: home.repository, provider: text(sent.provider), model: text(sent.model), client: text(sent.client), pulls: [], events: new Map(), finalized: false };
    slop.runs.push(run);
    return answered({ serverRunId: run.id, clientRunId: run.clientRunId, state: stateOf(run) }, 201);
  }
  const run = slop.runs.find((each) => each.id === route[1]);
  if (!run) return refused(404, "not_found", "run not found");
  if (route[2] === "finalize") {
    if (run.finalized) return answered({ serverRunId: run.id, clientRunId: run.clientRunId, state: "finalized" });
    if (run.trace === undefined) return refused(409, "trace_required");
    run.finalized = true;
    run.structure = structureOf(run.trace, run, at);
    run.doubling = doublingOf(run, run.structure);
    return answered({ serverRunId: run.id, clientRunId: run.clientRunId, traceObjectId: `sha256:${run.intent?.sha256 ?? ""}`, traceSha256: run.intent?.sha256 ?? "", state: "finalized" });
  }
  if (run.finalized) return refused(409, "run_finalized");
  if (route[2] === "events") {
    if (sent.source !== "agent" && sent.source !== "github") return refused(400, "invalid_request", "invalid event source");
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(text(sent.occurredAt))) return refused(400, "invalid_request", "invalid occurredAt");
    if (sent.kind !== "pull_request_opened") return refused(400, "invalid_request", "invalid event kind");
    if (!new RegExp(`^https://github\\.com/${escapeRegExp(run.repository)}/pull/\\d+$`).test(text(sent.githubUrl))) return refused(400, "invalid_request", "invalid githubUrl");
    const prior = run.events.get(key);
    if (prior) return prior.occurredAt === text(sent.occurredAt) && prior.githubUrl === text(sent.githubUrl) ? answered({ eventId: `event-${[...run.events.keys()].indexOf(key) + 1}`, runId: run.id, kind: sent.kind }) : refused(409, "idempotency_conflict", "Idempotency key or trace was reused");
    if (sent.githubObjectId !== undefined && sent.githubObjectId !== null && !identifier.test(text(sent.githubObjectId))) return refused(400, "invalid_request", "Invalid githubObjectId");
    const githubObjectId = typeof sent.githubObjectId === "string" ? sent.githubObjectId : null;
    run.events.set(key, { occurredAt: text(sent.occurredAt), githubUrl: text(sent.githubUrl), githubObjectId });
    run.pulls.push(text(sent.githubUrl));
    return answered({ eventId: `event-${run.events.size}`, runId: run.id, kind: sent.kind }, 201);
  }
  const bytes = typeof sent.sizeBytes === "number" ? sent.sizeBytes : 0;
  if (!/^[a-f0-9]{64}$/.test(text(sent.sha256))) return refused(400, "invalid_request", "invalid sha256");
  if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > slop.limitBytes) return refused(400, "invalid_request", `sizeBytes must be 1-${slop.limitBytes}`);
  if (!contentTypes.includes(text(sent.contentType))) return refused(415, "unsupported_media_type");
  if (sent.termsVersion !== "private-trace-v4") return refused(400, "invalid_request", "invalid termsVersion");
  if (run.trace !== undefined && run.intent?.sha256 !== sent.sha256) return refused(409, "trace_conflict");
  const intent = run.intent !== undefined && run.intent.sha256 === sent.sha256 && at < run.intent.expiresAt ? run.intent : { capability: `upload-${run.id}-${text(sent.sha256)}`.slice(0, 64), sha256: text(sent.sha256), bytes, contentType: text(sent.contentType), expiresAt: at + intentSeconds * 1000, consumed: false };
  run.intent = intent;
  return answered({ serverRunId: run.id, uploadUrl: `${api}/api/v1/trace-uploads/${intent.capability}`, expiresAt: new Date(intent.expiresAt).toISOString(), sha256: intent.sha256, sizeBytes: bytes, contentType: intent.contentType }, 201);
}

export function slopCash(slop: SimSlop): Part {
  return {
    request: (ask, at, files) => signIns(slop, ask, at) ?? writes(slop, ask, at, files) ?? (ask.method === "GET" && ask.url.startsWith(`${site}/`) ? reads(slop, ask.url.slice(site.length), at) : undefined),
  };
}
