import { answered, bearer, option, ran, sentForm, sentJson, type Part } from "./part.ts";

export interface SimPairing {
  polls: number;
  readonly login: string;
  readonly expiresAt: number;
}

export interface SimOAuthFlow {
  readonly flowId: string;
  readonly pollCapability: string;
  readonly login: string;
  readonly expiresAt: number;
  polls: number;
  opened: boolean;
  approved: boolean;
  error: string | undefined;
}

export type DeviceError = "slow_down" | "access_denied" | "expired_token";

export interface SimGitHub {
  readonly onThisMac: string[];
  readonly people: Map<string, string>;
  readonly ids: Map<string, number>;
  readonly tokens: Map<string, string>;
  readonly pairings: Map<string, SimPairing>;
  readonly oauthFlows: Map<string, SimOAuthFlow>;
  arriving: string[];
  nextError: DeviceError | undefined;
  oauthConfigured: boolean;
  approves: boolean;
  nextOAuthError: string | undefined;
  ghChecks: "ok" | "rateLimited" | "revoked";
}

export const githubCallbackOrigin = "https://app.slop.cash";

export function simGitHub(): SimGitHub {
  return {
    onThisMac: ["ada-lovelace", "ada-at-work"],
    people: new Map([["ada-lovelace", "Ada Lovelace"], ["ada-at-work", "Ada (Analytical Engines)"], ["grace-hopper", "Grace Hopper"]]),
    ids: new Map([["ada-lovelace", 1815], ["ada-at-work", 1816], ["grace-hopper", 1906]]),
    tokens: new Map([["sim-cli-ada-lovelace", "ada-lovelace"], ["sim-cli-ada-at-work", "ada-at-work"]]),
    pairings: new Map(),
    oauthFlows: new Map(),
    arriving: ["grace-hopper"],
    nextError: undefined,
    oauthConfigured: true,
    approves: true,
    nextOAuthError: undefined,
    ghChecks: "ok",
  };
}

export function simUser(github: SimGitHub, login: string) {
  const key = login.toLowerCase();
  const id = github.ids.get(key) ?? 2000 + github.ids.size;
  github.ids.set(key, id);
  return { login, id };
}

export function tokenLogin(github: SimGitHub, token: string): string | undefined {
  const login = github.tokens.get(token);
  if (!login) return undefined;
  if (token.startsWith("sim-cli-") && !github.onThisMac.includes(login)) return undefined;
  return login;
}

export function isOAuthToken(token: string): boolean {
  return token.startsWith("sim-oauth-") || token.startsWith("sim-device-");
}

export function revokeGitHub(github: SimGitHub, login: string): void {
  for (const [token, owner] of [...github.tokens]) if (owner === login) github.tokens.delete(token);
  const index = github.onThisMac.indexOf(login);
  if (index >= 0) github.onThisMac.splice(index, 1);
}

export function approveGitHubOAuth(github: SimGitHub, flowId: string): void {
  const flow = github.oauthFlows.get(flowId);
  if (!flow) return;
  flow.opened = true;
  flow.approved = true;
}

export function failGitHubOAuth(github: SimGitHub, flowId: string, error = "access_denied"): void {
  const flow = github.oauthFlows.get(flowId);
  if (!flow) return;
  flow.opened = true;
  flow.error = error;
}

export function openedGitHubOAuth(github: SimGitHub, rawUrl: string): void {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return;
  }
  if (url.origin !== githubCallbackOrigin || url.pathname !== "/api/github/authorize") return;
  const flowId = url.searchParams.get("flow") ?? "";
  const flow = github.oauthFlows.get(flowId);
  if (!flow) return;
  flow.opened = true;
  if (github.nextOAuthError !== undefined) {
    flow.error = github.nextOAuthError;
    github.nextOAuthError = undefined;
  }
}

const deviceExpiresMs = 900_000;
const oauthFlowExpiresMs = 300_000;
const oauthPollAfterSeconds = 2;

function nextLogin(github: SimGitHub, count: number): string {
  const active = new Set([...github.tokens].flatMap(([token, owner]) => (tokenLogin(github, token) !== undefined ? [owner] : [])));
  return github.arriving.find((candidate) => !active.has(candidate)) ?? github.arriving[count % Math.max(1, github.arriving.length)] ?? "grace-hopper";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function gitHubAccounts(github: SimGitHub): Part {
  let flowSeq = 0;
  return {
    run: (command) => {
      if (command.program !== "gh") return undefined;
      if (command.args[0] === "--version") return ran("gh version 2.93.0 (simulated)\n");
      if (command.args[0] !== "auth") return undefined;
      if (command.args[1] === "status") {
        if (github.onThisMac.length === 0) return ran(JSON.stringify({ hosts: {} }), 0, "You are not logged into any GitHub hosts. To log in, run: gh auth login\n");
        const checked = { ok: { state: "success", scopes: "gist, read:org, repo, workflow" }, rateLimited: { state: "error", error: "HTTP 403: API rate limit exceeded for user ID 1815. If you reach out to GitHub Support for help, please include the request ID SIM." }, revoked: { state: "error", error: "HTTP 401: Bad credentials (https://api.github.com/)" } }[github.ghChecks];
        return ran(JSON.stringify({ hosts: { "github.com": github.onThisMac.map((login, index) => ({ ...checked, active: index === 0, host: "github.com", login, tokenSource: "keyring", gitProtocol: "https" })) } }));
      }
      if (command.args[1] === "token") {
        const login = option(command.args, "--user");
        if (login !== "" && github.onThisMac.includes(login)) {
          const token = `sim-cli-${login}`;
          github.tokens.set(token, login);
          return ran(`${token}\n`);
        }
        return ran("", 1, `no oauth token found for github.com account ${login}\n`);
      }
      return undefined;
    },
    request: (ask, at) => {
      if (ask.method === "POST" && ask.url === `${githubCallbackOrigin}/api/github/start`) {
        if (!github.oauthConfigured) return answered({ error: "github_oauth_not_configured" }, 503);
        flowSeq += 1;
        const flowId = `gh_sim_${String(flowSeq).padStart(20, "0")}`;
        const pollCapability = `sim-cap-${flowId}`.padEnd(40, "0");
        const expiresAt = at + oauthFlowExpiresMs;
        const login = nextLogin(github, flowSeq - 1);
        github.oauthFlows.set(flowId, { flowId, pollCapability, login, expiresAt, polls: 0, opened: false, approved: false, error: undefined });
        return answered({
          flowId,
          authorizationUrl: `${githubCallbackOrigin}/api/github/authorize?flow=${flowId}`,
          pollCapability,
          expiresAt: new Date(expiresAt).toISOString(),
          pollAfterSeconds: oauthPollAfterSeconds,
        }, 201);
      }
      if (ask.method === "POST" && ask.url === `${githubCallbackOrigin}/api/github/poll`) {
        const body = sentJson(ask);
        const flowId = isRecord(body) && typeof body.flowId === "string" ? body.flowId : "";
        const pollCapability = isRecord(body) && typeof body.pollCapability === "string" ? body.pollCapability : "";
        if (flowId === "" || pollCapability === "") return answered({ error: "invalid_request" }, 400);
        const flow = github.oauthFlows.get(flowId);
        if (!flow) return answered({ error: "flow_not_found" }, 404);
        if (at >= flow.expiresAt) {
          github.oauthFlows.delete(flowId);
          return answered({ error: "flow_expired" }, 410);
        }
        if (flow.pollCapability !== pollCapability) return answered({ error: "invalid_capability" }, 403);
        flow.polls += 1;
        if (flow.error !== undefined) {
          github.oauthFlows.delete(flowId);
          return answered({ status: "error", error: flow.error });
        }
        if (github.nextOAuthError !== undefined) {
          const error = github.nextOAuthError;
          github.nextOAuthError = undefined;
          github.oauthFlows.delete(flowId);
          return answered({ status: "error", error });
        }
        const ready = flow.approved || (flow.opened && github.approves && flow.polls >= 2);
        if (!ready) return answered({ status: "pending", retryAfterSeconds: oauthPollAfterSeconds });
        github.oauthFlows.delete(flowId);
        const accessToken = `sim-oauth-${flow.login}-${at}`;
        github.tokens.set(accessToken, flow.login);
        return answered({
          status: "complete",
          accessToken,
          login: flow.login,
          name: github.people.get(flow.login) ?? flow.login,
        });
      }
      if (ask.url === "https://github.com/login/device/code") {
        const device = `device-${github.pairings.size + 1}`;
        const login = nextLogin(github, github.pairings.size);
        github.pairings.set(device, { polls: 0, login, expiresAt: at + deviceExpiresMs });
        return answered({ device_code: device, user_code: "WDJB-MJHT", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5 });
      }
      if (ask.url === "https://github.com/login/oauth/access_token") {
        const code = sentForm(ask).get("device_code") ?? "";
        const pairing = github.pairings.get(code);
        if (!pairing || at >= pairing.expiresAt) return answered({ error: "expired_token" });
        if (github.nextError !== undefined) {
          const problem = github.nextError;
          github.nextError = undefined;
          if (problem === "slow_down") return answered({ error: "slow_down", interval: 10 });
          if (problem === "expired_token") github.pairings.delete(code);
          return answered({ error: problem });
        }
        pairing.polls += 1;
        if (pairing.polls < 2) return answered({ error: "authorization_pending" });
        const token = `sim-device-${pairing.login}`;
        github.tokens.set(token, pairing.login);
        return answered({ access_token: token, token_type: "bearer", scope: "repo,workflow,read:org" });
      }
      if (ask.url === "https://api.github.com/user") {
        const login = tokenLogin(github, bearer(ask));
        return login ? answered({ ...simUser(github, login), name: github.people.get(login) ?? null }) : answered({ message: "Bad credentials" }, 401);
      }
      if (ask.url.startsWith("https://api.github.com/user/memberships/orgs/")) return answered({ message: "Not Found" }, 404);
      return undefined;
    },
  };
}
