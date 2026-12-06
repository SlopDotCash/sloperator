interface DoStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  deleteAll(): Promise<void>;
  setAlarm(scheduledTime: number): Promise<void>;
}

interface DoState {
  readonly storage: DoStorage;
}

interface DoStub {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

interface DoId {
  toString(): string;
}

interface DoNamespace {
  idFromName(name: string): DoId;
  get(id: DoId): DoStub;
}

interface AssetFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  readonly ASSETS: AssetFetcher;
  readonly GITHUB_AUTH_FLOW: DoNamespace;
  readonly GITHUB_OAUTH_CLIENT_ID?: string;
  readonly GITHUB_OAUTH_CLIENT_SECRET?: string;
  readonly GITHUB_OAUTH_BASE?: string;
  readonly GITHUB_API_BASE?: string;
}

interface StoredFlow {
  readonly flowId: string;
  readonly pollCapability: string;
  readonly oauthState: string;
  readonly codeVerifier: string;
  readonly codeChallenge: string;
  readonly expiresAtMs: number;
  readonly status: "pending" | "processing" | "complete" | "error";
  readonly accessToken?: string;
  readonly login?: string;
  readonly name?: string;
  readonly error?: string;
}

const flowTtlMs = 300_000;
const alarmGraceMs = 60_000;
const pollAfterSeconds = 2;
const githubScopes = "repo workflow read:org";
const secureCookieName = "__Host-sloperator_gh_state";
const localCookieName = "sloperator_gh_state";
const flowIdShape = /^gh_[A-Za-z0-9_-]{24,64}$/;
const oauthErrorShape = /^[a-z0-9_]{1,64}$/;
const flowKey = "flow";

const apiHeaders: Record<string, string> = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
};

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomToken(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return base64Url(new Uint8Array(digest));
}

function constantTimeEqual(left: string, right: string): boolean {
  const leftBytes = new TextEncoder().encode(left);
  const rightBytes = new TextEncoder().encode(right);
  const maxLen = Math.max(leftBytes.length, rightBytes.length);
  let diff = leftBytes.length ^ rightBytes.length;
  for (let index = 0; index < maxLen; index += 1) {
    diff |= (leftBytes[index] ?? 0) ^ (rightBytes[index] ?? 0);
  }
  return diff === 0;
}

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...apiHeaders,
      ...extraHeaders,
    },
  });
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function htmlResponse(title: string, message: string, status: number, extraHeaders?: Record<string, string>): Response {
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>body{font-family:-apple-system,BlinkMacSystemFont,sans-serif;max-width:30rem;margin:5rem auto;padding:0 1.5rem;color:#111;background:#fafafa}h1{font-size:1.25rem;margin-bottom:.75rem}p{color:#555;line-height:1.5}</style></head><body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></body></html>`;
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      ...apiHeaders,
      ...extraHeaders,
    },
  });
}

function cookieNameFor(url: URL): string {
  return url.protocol === "https:" ? secureCookieName : localCookieName;
}

function stateCookieHeader(url: URL, value: string, maxAgeSeconds: number): string {
  const name = cookieNameFor(url);
  const secure = url.protocol === "https:" ? "; Secure" : "";
  return `${name}=${value}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax${secure}`;
}

function readCookie(request: Request, name: string): string | undefined {
  const raw = request.headers.get("cookie");
  if (!raw) return undefined;
  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    if (trimmed.slice(0, eq) === name) return trimmed.slice(eq + 1);
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | undefined> {
  try {
    const parsed: unknown = await request.json();
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function flowStub(env: Env, flowId: string): DoStub {
  return env.GITHUB_AUTH_FLOW.get(env.GITHUB_AUTH_FLOW.idFromName(flowId));
}

function oauthBaseOf(env: Env): string {
  return (env.GITHUB_OAUTH_BASE ?? "https://github.com").replace(/\/+$/, "");
}

function apiBaseOf(env: Env): string {
  return (env.GITHUB_API_BASE ?? "https://api.github.com").replace(/\/+$/, "");
}

async function handleStart(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);
  if (!env.GITHUB_OAUTH_CLIENT_ID || !env.GITHUB_OAUTH_CLIENT_SECRET) {
    return jsonResponse({ error: "github_oauth_not_configured" }, 503);
  }
  const flowId = `gh_${randomToken(24)}`;
  const pollCapability = randomToken(32);
  const oauthState = `${flowId}.${randomToken(32)}`;
  const codeVerifier = randomToken(48);
  const codeChallenge = await sha256Base64Url(codeVerifier);
  const expiresAtMs = Date.now() + flowTtlMs;
  const flow: StoredFlow = {
    flowId,
    pollCapability,
    oauthState,
    codeVerifier,
    codeChallenge,
    expiresAtMs,
    status: "pending",
  };
  const stored = await flowStub(env, flowId).fetch("https://flow/start", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(flow),
  });
  if (!stored.ok) return jsonResponse({ error: "flow_storage_failed" }, 500);
  const authorizationUrl = new URL("/api/github/authorize", url.origin);
  authorizationUrl.searchParams.set("flow", flowId);
  return jsonResponse({
    flowId,
    authorizationUrl: authorizationUrl.toString(),
    pollCapability,
    expiresAt: new Date(expiresAtMs).toISOString(),
    pollAfterSeconds,
  }, 201);
}

async function handleAuthorize(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== "GET") return jsonResponse({ error: "method_not_allowed" }, 405);
  const clientId = env.GITHUB_OAUTH_CLIENT_ID;
  if (!clientId || !env.GITHUB_OAUTH_CLIENT_SECRET) {
    return htmlResponse("GitHub sign-in unavailable", "GitHub OAuth is not configured on this server.", 503);
  }
  const flowId = url.searchParams.get("flow") ?? "";
  if (!flowIdShape.test(flowId)) {
    return htmlResponse("Invalid sign-in link", "Start sign-in again from Sloperator.", 400);
  }
  const res = await flowStub(env, flowId).fetch("https://flow/authorize", { method: "GET" });
  if (res.status === 410) {
    return htmlResponse("Sign-in link expired", "This sign-in link has expired. Start sign-in again from Sloperator.", 410);
  }
  if (!res.ok) {
    return htmlResponse("Sign-in link unavailable", "Start sign-in again from Sloperator.", 404);
  }
  const data: unknown = await res.json();
  if (!isRecord(data) || typeof data.oauthState !== "string" || typeof data.codeChallenge !== "string") {
    return htmlResponse("Sign-in unavailable", "Start sign-in again from Sloperator.", 500);
  }
  const redirectUri = new URL("/api/github/callback", url.origin).toString();
  const target = new URL("/login/oauth/authorize", oauthBaseOf(env));
  target.searchParams.set("client_id", clientId);
  target.searchParams.set("redirect_uri", redirectUri);
  target.searchParams.set("scope", githubScopes);
  target.searchParams.set("state", data.oauthState);
  target.searchParams.set("code_challenge", data.codeChallenge);
  target.searchParams.set("code_challenge_method", "S256");
  return new Response(null, {
    status: 302,
    headers: {
      location: target.toString(),
      "set-cookie": stateCookieHeader(url, data.oauthState, Math.floor(flowTtlMs / 1000)),
      ...apiHeaders,
    },
  });
}

async function exchangeGitHubCode(
  env: Env,
  code: string,
  codeVerifier: string,
  redirectUri: string,
): Promise<{ readonly accessToken: string } | { readonly error: string }> {
  const clientId = env.GITHUB_OAUTH_CLIENT_ID ?? "";
  const clientSecret = env.GITHUB_OAUTH_CLIENT_SECRET ?? "";
  const tokenUrl = new URL("/login/oauth/access_token", oauthBaseOf(env));
  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  });
  let tokenRes: Response;
  try {
    tokenRes = await fetch(tokenUrl.toString(), {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": "sloperator",
      },
      body: form.toString(),
    });
  } catch {
    return { error: "github_unreachable" };
  }
  if (!tokenRes.ok) return { error: "token_exchange_failed" };
  let tokenBody: unknown;
  try {
    tokenBody = await tokenRes.json();
  } catch {
    return { error: "invalid_token_response" };
  }
  if (!isRecord(tokenBody)) return { error: "invalid_token_response" };
  if (typeof tokenBody.access_token === "string" && tokenBody.access_token.length > 0) {
    return { accessToken: tokenBody.access_token };
  }
  const oauthError = typeof tokenBody.error === "string" && oauthErrorShape.test(tokenBody.error)
    ? tokenBody.error
    : "token_exchange_failed";
  return { error: oauthError };
}

async function fetchGitHubUser(
  env: Env,
  accessToken: string,
): Promise<{ readonly login: string; readonly name: string } | { readonly error: string }> {
  const userUrl = new URL("/user", apiBaseOf(env));
  let userRes: Response;
  try {
    userRes = await fetch(userUrl.toString(), {
      method: "GET",
      headers: {
        authorization: `Bearer ${accessToken}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "sloperator",
      },
    });
  } catch {
    return { error: "github_unreachable" };
  }
  if (!userRes.ok) return { error: "user_lookup_failed" };
  let userBody: unknown;
  try {
    userBody = await userRes.json();
  } catch {
    return { error: "invalid_user_response" };
  }
  if (!isRecord(userBody) || typeof userBody.login !== "string" || userBody.login.length === 0) {
    return { error: "invalid_user_response" };
  }
  const name = typeof userBody.name === "string" && userBody.name.length > 0 ? userBody.name : userBody.login;
  return { login: userBody.login, name };
}

async function handleCallback(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== "GET") return jsonResponse({ error: "method_not_allowed" }, 405);
  const clearCookie = { "set-cookie": stateCookieHeader(url, "", 0) };
  if (!env.GITHUB_OAUTH_CLIENT_ID || !env.GITHUB_OAUTH_CLIENT_SECRET) {
    return htmlResponse("GitHub sign-in unavailable", "GitHub OAuth is not configured on this server.", 503, clearCookie);
  }
  const state = url.searchParams.get("state") ?? "";
  const cookie = readCookie(request, cookieNameFor(url));
  const dot = state.indexOf(".");
  const flowId = dot > 0 ? state.slice(0, dot) : "";
  if (!flowIdShape.test(flowId) || !cookie || !constantTimeEqual(state, cookie)) {
    return htmlResponse("Sign-in rejected", "The browser state did not match. Start sign-in again from Sloperator.", 400, clearCookie);
  }
  const stub = flowStub(env, flowId);
  const claimed = await stub.fetch("https://flow/claim", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ oauthState: state }),
  });
  if (claimed.status === 410) {
    return htmlResponse("Sign-in expired", "This sign-in took too long. Start sign-in again from Sloperator.", 410, clearCookie);
  }
  if (!claimed.ok) {
    return htmlResponse("Sign-in already used", "Start a new sign-in from Sloperator.", 400, clearCookie);
  }
  const claimedData: unknown = await claimed.json();
  const codeVerifier = isRecord(claimedData) && typeof claimedData.codeVerifier === "string" ? claimedData.codeVerifier : "";
  const githubError = url.searchParams.get("error");
  if (githubError !== null) {
    const safeError = oauthErrorShape.test(githubError) ? githubError : "access_denied";
    await stub.fetch("https://flow/fail", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ error: safeError }),
    });
    return htmlResponse("Sign-in cancelled", "GitHub did not complete sign-in. You can close this tab and return to Sloperator.", 400, clearCookie);
  }
  const code = url.searchParams.get("code") ?? "";
  if (code.length === 0 || codeVerifier.length === 0) {
    await stub.fetch("https://flow/fail", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ error: "missing_code" }),
    });
    return htmlResponse("Sign-in failed", "GitHub did not return an authorization code. Start sign-in again from Sloperator.", 400, clearCookie);
  }
  const redirectUri = new URL("/api/github/callback", url.origin).toString();
  const tokenResult = await exchangeGitHubCode(env, code, codeVerifier, redirectUri);
  if ("error" in tokenResult) {
    await stub.fetch("https://flow/fail", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ error: tokenResult.error }),
    });
    return htmlResponse("Sign-in failed", "Could not finish exchanging the GitHub sign-in. Start sign-in again from Sloperator.", 502, clearCookie);
  }
  const userResult = await fetchGitHubUser(env, tokenResult.accessToken);
  if ("error" in userResult) {
    await stub.fetch("https://flow/fail", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ error: userResult.error }),
    });
    return htmlResponse("Sign-in failed", "Could not read your GitHub profile. Start sign-in again from Sloperator.", 502, clearCookie);
  }
  const completed = await stub.fetch("https://flow/complete", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      accessToken: tokenResult.accessToken,
      login: userResult.login,
      name: userResult.name,
    }),
  });
  if (!completed.ok) {
    return htmlResponse("Sign-in expired", "This sign-in expired before completing. Start sign-in again from Sloperator.", 410, clearCookie);
  }
  return htmlResponse(
    "Signed in to GitHub",
    `Signed in as ${userResult.login}. You can close this tab and return to Sloperator.`,
    200,
    clearCookie,
  );
}

async function handlePoll(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);
  const body = await readJsonBody(request);
  if (!body || typeof body.flowId !== "string" || typeof body.pollCapability !== "string") {
    return jsonResponse({ error: "invalid_request" }, 400);
  }
  if (!flowIdShape.test(body.flowId) || body.pollCapability.length === 0) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }
  const res = await flowStub(env, body.flowId).fetch("https://flow/poll", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pollCapability: body.pollCapability }),
  });
  return new Response(res.body, {
    status: res.status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...apiHeaders,
    },
  });
}

export class GitHubAuthFlow {
  readonly #state: DoState;

  constructor(state: DoState) {
    this.#state = state;
  }

  async alarm(): Promise<void> {
    await this.#state.storage.deleteAll();
  }

  async fetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    const now = Date.now();

    if (pathname === "/start" && request.method === "POST") {
      const flow = await readJsonBody(request);
      if (!flow) return jsonResponse({ error: "invalid_request" }, 400);
      const stored = flow as unknown as StoredFlow;
      await this.#state.storage.put(flowKey, stored);
      await this.#state.storage.setAlarm(stored.expiresAtMs + alarmGraceMs);
      return jsonResponse({ ok: true }, 201);
    }

    const stored = await this.#state.storage.get<StoredFlow>(flowKey);
    if (!stored) return jsonResponse({ error: "flow_not_found" }, 404);
    if (now >= stored.expiresAtMs) {
      await this.#state.storage.deleteAll();
      return jsonResponse({ error: "flow_expired" }, 410);
    }

    if (pathname === "/authorize" && request.method === "GET") {
      if (stored.status !== "pending") return jsonResponse({ error: "flow_not_pending" }, 409);
      return jsonResponse({ oauthState: stored.oauthState, codeChallenge: stored.codeChallenge });
    }

    if (pathname === "/claim" && request.method === "POST") {
      const body = await readJsonBody(request);
      const oauthState = body && typeof body.oauthState === "string" ? body.oauthState : "";
      if (stored.status !== "pending" || !constantTimeEqual(stored.oauthState, oauthState)) {
        return jsonResponse({ error: "invalid_state" }, 400);
      }
      const codeVerifier = stored.codeVerifier;
      const next: StoredFlow = {
        ...stored,
        status: "processing",
        codeVerifier: "",
      };
      await this.#state.storage.put(flowKey, next);
      return jsonResponse({ codeVerifier });
    }

    if (pathname === "/complete" && request.method === "POST") {
      if (stored.status !== "processing") return jsonResponse({ error: "invalid_flow_status" }, 409);
      const body = await readJsonBody(request);
      if (
        !body
        || typeof body.accessToken !== "string"
        || typeof body.login !== "string"
        || typeof body.name !== "string"
      ) {
        return jsonResponse({ error: "invalid_request" }, 400);
      }
      const next: StoredFlow = {
        ...stored,
        status: "complete",
        accessToken: body.accessToken,
        login: body.login,
        name: body.name,
      };
      await this.#state.storage.put(flowKey, next);
      return jsonResponse({ ok: true });
    }

    if (pathname === "/fail" && request.method === "POST") {
      if (stored.status !== "processing") return jsonResponse({ error: "invalid_flow_status" }, 409);
      const body = await readJsonBody(request);
      const error = body && typeof body.error === "string" ? body.error : "oauth_failed";
      const next: StoredFlow = { ...stored, status: "error", error };
      await this.#state.storage.put(flowKey, next);
      return jsonResponse({ ok: true });
    }

    if (pathname === "/poll" && request.method === "POST") {
      const body = await readJsonBody(request);
      const capability = body && typeof body.pollCapability === "string" ? body.pollCapability : "";
      if (!constantTimeEqual(stored.pollCapability, capability)) {
        return jsonResponse({ error: "invalid_capability" }, 403);
      }
      if (stored.status === "pending" || stored.status === "processing") {
        return jsonResponse({ status: "pending", retryAfterSeconds: pollAfterSeconds });
      }
      if (stored.status === "error") {
        await this.#state.storage.deleteAll();
        return jsonResponse({ status: "error", error: stored.error ?? "oauth_failed" });
      }
      const reply = {
        status: "complete",
        accessToken: stored.accessToken ?? "",
        login: stored.login ?? "",
        name: stored.name ?? "",
      };
      await this.#state.storage.deleteAll();
      return jsonResponse(reply);
    }

    return jsonResponse({ error: "not_found" }, 404);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/github/start") return handleStart(request, env, url);
    if (url.pathname === "/api/github/authorize") return handleAuthorize(request, env, url);
    if (url.pathname === "/api/github/callback") return handleCallback(request, env, url);
    if (url.pathname === "/api/github/poll") return handlePoll(request, env);
    return env.ASSETS.fetch(request);
  },
};
