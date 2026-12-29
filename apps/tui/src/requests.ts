import { Effect } from "effect";
import type { Answer, Ask, HostFailed } from "@repo/app";
import { failed } from "./processes.ts";

const maxResponseBytes = 16 * 1024 * 1024;
const maxRedirects = 10;

const allowedHosts = new Set([
  "api.github.com",
  "github.com",
  "slop.cash",
  "app.slop.cash",
  "api.slop.cash",
  "identity.slop.cash",
  "objects.githubusercontent.com",
  "raw.githubusercontent.com",
]);
const allowedHostSuffixes = [".actions.githubusercontent.com"];

const validSubdomainPrefix = (prefix: string): boolean =>
  prefix !== "" && prefix.split(".").every((label) => label !== "" && !label.startsWith("-") && !label.endsWith("-") && /^[a-z0-9-]+$/.test(label));

export function isAllowedHost(host: string): boolean {
  const lowered = host.toLowerCase();
  if (allowedHosts.has(lowered)) return true;
  const azure = /^productionresultssa(\d+)\.blob\.core\.windows\.net$/.exec(lowered);
  if (azure) return true;
  return allowedHostSuffixes.some((suffix) => lowered.endsWith(suffix) && validSubdomainPrefix(lowered.slice(0, -suffix.length)));
}

export function validatedUrl(raw: string): URL | string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return `${raw} is not a URL`;
  }
  if (url.protocol !== "https:") return `${url.protocol.replace(":", "")} requests are not allowed`;
  if (url.username !== "" || url.password !== "") return "credentials in request URLs are not allowed";
  if (url.port !== "" && url.port !== "443") return `port ${url.port} is not allowed`;
  if (!isAllowedHost(url.hostname)) return `host ${url.hostname} is not allowed`;
  return url;
}

export const withoutCredentials = (headers: Readonly<Record<string, string>>): Readonly<Record<string, string>> =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => !/^(?:authorization|cookie|proxy-authorization)$/i.test(name)));

const withoutBody = (headers: Readonly<Record<string, string>>): Readonly<Record<string, string>> =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => !/^(?:content-length|content-type|transfer-encoding)$/i.test(name)));

export function requester(readBytes: (file: string, allowMissing: boolean) => Effect.Effect<Buffer | undefined, HostFailed>) {
  const bodyOf = (ask: Ask): Effect.Effect<Uint8Array | undefined, HostFailed> => {
    if (ask.file !== undefined) {
      const file = ask.file;
      return Effect.flatMap(readBytes(file, false), (bytes) => (bytes === undefined ? Effect.fail(failed(`read ${file}`, `${file} was not found`)) : Effect.succeed(bytes)));
    }
    if (ask.base64 !== undefined) return Effect.succeed(Buffer.from(ask.base64, "base64"));
    return Effect.succeed(ask.body === undefined ? undefined : Buffer.from(ask.body, "utf8"));
  };

  const fetched = async (start: URL, ask: Ask, body: Uint8Array | undefined, signal: AbortSignal): Promise<Answer> => {
    let url = start;
    let method = ask.method;
    let outgoing: Readonly<Record<string, string>> = ask.headers ?? {};
    let sent = body;
    for (let hops = 0; ; hops += 1) {
      const response = await fetch(url, { method, headers: outgoing, body: sent === undefined ? undefined : new Blob([new Uint8Array(sent)]), redirect: "manual", signal });
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location !== null) {
        if (hops >= maxRedirects) throw new Error("too many redirects");
        const next = validatedUrl(new URL(location, url).toString());
        if (typeof next === "string") throw new Error(next);
        if (next.host !== url.host) outgoing = withoutCredentials(outgoing);
        url = next;
        if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === "POST")) {
          method = "GET";
          sent = undefined;
          outgoing = withoutBody(outgoing);
        }
        await response.body?.cancel();
        continue;
      }
      const length = Number(response.headers.get("content-length") ?? "0");
      if (length > maxResponseBytes) throw new Error(`response exceeds the ${maxResponseBytes} byte limit`);
      const chunks: Uint8Array[] = [];
      let size = 0;
      if (response.body) {
        for await (const chunk of response.body) {
          size += chunk.length;
          if (size > maxResponseBytes) throw new Error(`response exceeds the ${maxResponseBytes} byte limit`);
          chunks.push(chunk);
        }
      }
      const bytes = Buffer.concat(chunks);
      const headers: Record<string, string> = {};
      response.headers.forEach((value, name) => { headers[name] = value; });
      return { status: response.status, body: ask.binary ? bytes.toString("base64") : bytes.toString("utf8"), headers };
    }
  };

  const unreachable = (what: string, cause: unknown): HostFailed => {
    const inner = cause instanceof Error && "cause" in cause ? cause.cause : undefined;
    const code = typeof inner === "object" && inner !== null && "code" in inner && typeof inner.code === "string" ? inner.code : "";
    const why = cause instanceof Error ? (inner instanceof Error ? `${cause.message}: ${inner.message}` : cause.message) : String(cause);
    if (/TIMEOUT/.test(code)) return failed(what, why, "TimedOut");
    if (/^(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|ECONNRESET|ENETDOWN)$/.test(code)) return failed(what, why, "Offline");
    return failed(what, why);
  };

  const request = (ask: Ask): Effect.Effect<Answer, HostFailed> => Effect.gen(function* () {
    const what = `${ask.method} ${ask.url}`;
    const url = validatedUrl(ask.url);
    if (typeof url === "string") return yield* Effect.fail(failed(what, url));
    const body = yield* bodyOf(ask);
    const seconds = Math.min(600, Math.max(1, ask.timeout ?? 60));
    const once = Effect.tryPromise({ try: (signal) => fetched(url, ask, body, signal), catch: (cause) => unreachable(what, cause) }).pipe(
      Effect.timeoutOrElse({ duration: `${seconds} seconds`, orElse: () => Effect.fail(failed(what, `${what} did not answer in ${seconds} s`, "TimedOut")) }),
    );
    const retried = ask.method === "GET" && body === undefined
      ? Effect.catch(once, (error) => (error.reason === "Failed" ? Effect.andThen(Effect.sleep("250 millis"), once) : Effect.fail(error)))
      : once;
    return yield* retried;
  });
  return request;
}
