import { ids } from "@vc/kit";
import type { ContainerId, LeaseId, OrgId, ProjectId } from "@vc/kit";

const runTokenPrefix = "vc_run_";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface RunTokenClaims {
  readonly org: OrgId;
  readonly project: ProjectId;
  readonly container: ContainerId;
  readonly lease: LeaseId;
  readonly trusted: boolean;
  readonly exp: number;
}

export interface ExpectedRunScope {
  readonly org: OrgId;
  readonly project: ProjectId;
  readonly container: ContainerId;
}

export type RunAuthOutcome =
  | { readonly ok: true; readonly claims: RunTokenClaims }
  | { readonly ok: false; readonly status: 401 | 403; readonly error: string };

/** @throws {never} */
export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** @throws {never} */
export function fromBase64Url(text: string): Uint8Array | undefined {
  try {
    const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return undefined;
  }
}

/** @throws {never} */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacSignBase64Url(secret: string, payload: string): Promise<string> {
  if (!secret.trim()) throw new Error("Missing run token signing material");
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return toBase64Url(new Uint8Array(sig));
}

export async function mintRunToken(claims: RunTokenClaims, secret: string): Promise<string> {
  const body = toBase64Url(encoder.encode(JSON.stringify(claims)));
  const sig = await hmacSignBase64Url(secret, `run:${body}`);
  return `${runTokenPrefix}${body}.${sig}`;
}

export async function verifyRunToken(
  token: string,
  secret: string,
  now: number,
): Promise<{ readonly valid: true; readonly claims: RunTokenClaims } | { readonly valid: false; readonly reason: "malformed" | "signature" | "expired" | "unkeyed" }> {
  if (!secret.trim()) return { valid: false, reason: "unkeyed" };
  if (!token.startsWith(runTokenPrefix)) return { valid: false, reason: "malformed" };
  const rest = token.slice(runTokenPrefix.length);
  const [body = "", sig = "", ...extra] = rest.split(".");
  if (extra.length > 0 || body === "" || sig === "") return { valid: false, reason: "malformed" };
  const expected = await hmacSignBase64Url(secret, `run:${body}`);
  if (!timingSafeEqual(sig, expected)) return { valid: false, reason: "signature" };
  const decoded = fromBase64Url(body);
  if (decoded === undefined) return { valid: false, reason: "malformed" };
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(decoder.decode(decoded)) as Record<string, unknown>;
  } catch {
    return { valid: false, reason: "malformed" };
  }
  const org = ids.parse("OrgId", parsed.org);
  const project = ids.parse("ProjectId", parsed.project);
  const container = ids.parse("ContainerId", parsed.container);
  const lease = ids.parse("LeaseId", parsed.lease);
  const trusted = typeof parsed.trusted === "boolean" ? parsed.trusted : undefined;
  const exp = typeof parsed.exp === "number" && Number.isFinite(parsed.exp) ? parsed.exp : undefined;
  if (org === undefined || project === undefined || container === undefined || lease === undefined || trusted === undefined || exp === undefined) {
    return { valid: false, reason: "malformed" };
  }
  if (exp <= now) return { valid: false, reason: "expired" };
  return { valid: true, claims: { org, project, container, lease, trusted, exp } };
}

/** @throws {never} */
export function extractBearerToken(authorization: string | undefined): string | undefined {
  if (authorization === undefined || authorization === "") return undefined;
  if (!authorization.toLowerCase().startsWith("bearer ")) return undefined;
  const token = authorization.slice(7).trim();
  return token === "" ? undefined : token;
}

export async function authorizeRunRequest(
  authorization: string | undefined,
  expected: ExpectedRunScope,
  secret: string,
  now: number,
): Promise<RunAuthOutcome> {
  const token = extractBearerToken(authorization);
  if (token === undefined) {
    return { ok: false, status: 401, error: "missing_run_token" };
  }
  const verified = await verifyRunToken(token, secret, now);
  if (!verified.valid) {
    return {
      ok: false,
      status: 401,
      error: verified.reason === "expired" ? "run_token_expired" : "invalid_run_token",
    };
  }
  const { claims } = verified;
  if (claims.org !== expected.org || claims.project !== expected.project || claims.container !== expected.container) {
    return { ok: false, status: 403, error: "run_token_scope_mismatch" };
  }
  return { ok: true, claims };
}
