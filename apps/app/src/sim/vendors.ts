import type { Command, Ran } from "../host.vibe";
import type { Provider } from "../world.ts";
import { ran, type Part } from "./part.ts";

type Script = (prompt: string, cwd: string, at: number) => string | undefined;

export interface SimWindow {
  used: number;
  resets: number;
}

export interface SimSeat {
  readonly provider: Provider;
  readonly email: string;
  readonly plan: string;
  signedIn: boolean;
  session: SimWindow;
  long: SimWindow;
  runs: number;
}

export interface Arrival {
  readonly email: string;
  readonly plan: string;
}

export interface SimVendors {
  readonly seats: Map<string, SimSeat>;
  readonly arriving: Record<Provider, Arrival[]>;
  readonly spends: Record<Provider, { session: number; long: number }>;
  refusing: boolean;
}

interface Vendor {
  readonly provider: Provider;
  readonly home: string;
  readonly sessionHours: number;
  readonly longDays: number;
}

const clis: Record<string, Vendor> = {
  claude: { provider: "Claude", home: "CLAUDE_CONFIG_DIR", sessionHours: 5, longDays: 7 },
  codex: { provider: "ChatGPT", home: "CODEX_HOME", sessionHours: 5, longDays: 7 },
  grok: { provider: "Grok", home: "GROK_HOME", sessionHours: 0, longDays: 7 },
  gemini: { provider: "Gemini", home: "GEMINI_CLI_HOME", sessionHours: 0, longDays: 1 },
};

const hour = 3_600_000;
const day = 24 * hour;
const identityFile = "/.gemini/google_accounts.json";

export function simVendors(): SimVendors {
  return {
    seats: new Map(),
    arriving: {
      Claude: [{ email: "ada@analytical.engine", plan: "max" }, { email: "ada@lovelace.dev", plan: "pro" }, { email: "team@analytical.engine", plan: "team" }],
      ChatGPT: [{ email: "ada@analytical.engine", plan: "plus" }, { email: "ada@lovelace.dev", plan: "pro" }],
      Grok: [{ email: "ada@analytical.engine", plan: "SuperGrok" }, { email: "ada@lovelace.dev", plan: "SuperGrok Heavy" }],
      Gemini: [{ email: "ada@analytical.engine", plan: "AI Pro" }, { email: "ada@lovelace.dev", plan: "AI Ultra" }],
    },
    spends: { Claude: { session: 9, long: 2 }, ChatGPT: { session: 12, long: 3 }, Grok: { session: 0, long: 4 }, Gemini: { session: 0, long: 6 } },
    refusing: false,
  };
}

function settled(seat: SimSeat, at: number): SimSeat {
  for (const window of [seat.session, seat.long]) {
    if (window.resets > 0 && at >= window.resets) {
      window.used = 0;
      window.resets = 0;
    }
  }
  return seat;
}

const spentWindow = (seat: SimSeat): "session" | "long" | undefined => (seat.session.used >= 100 ? "session" : seat.long.used >= 100 ? "long" : undefined);
const inSeconds = (ms: number) => Math.floor(ms / 1000);
const jsonLines = (values: readonly unknown[]) => values.map((value) => JSON.stringify(value));
const after = (args: readonly string[], flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] ?? "" : "");

function spend(vendors: SimVendors, vendor: Vendor, seat: SimSeat, at: number) {
  const cost = vendors.spends[vendor.provider];
  seat.runs += 1;
  if (vendor.sessionHours > 0) {
    if (seat.session.resets === 0) seat.session.resets = at + vendor.sessionHours * hour;
    seat.session.used = Math.min(100, seat.session.used + cost.session);
  }
  if (seat.long.resets === 0) seat.long.resets = at + vendor.longDays * day;
  seat.long.used = Math.min(100, seat.long.used + cost.long);
}

function told(lines: readonly string[], heard: (line: string) => void, code = 0): Ran {
  for (const line of lines) heard(line);
  return ran(lines.map((line) => `${line}\n`).join(""), code);
}

interface Turn {
  readonly seat: SimSeat | undefined;
  readonly model: string;
  readonly cwd: string;
  readonly reply: string;
  readonly out: "session" | "long" | undefined;
}

const claudeLimits = (seat: SimSeat, rejected: "session" | "long" | undefined) => [
  ...(seat.session.resets > 0 ? [{ type: "rate_limit_event", rate_limit_info: { status: rejected === "session" ? "rejected" : "allowed", rateLimitType: "five_hour", utilization: seat.session.used / 100, resetsAt: inSeconds(seat.session.resets) } }] : []),
  ...(seat.long.resets > 0 ? [{ type: "rate_limit_event", rate_limit_info: { status: rejected === "long" ? "rejected" : "allowed", rateLimitType: "seven_day", utilization: seat.long.used / 100, resetsAt: inSeconds(seat.long.resets) } }] : []),
];

const streams: Record<string, (turn: Turn) => { lines: string[]; code: number }> = {
  claude: ({ seat, model, cwd, reply, out }) => {
    const init = { type: "system", subtype: "init", session_id: `sim-${seat?.runs ?? 0}`, model: model || "default", cwd, permissionMode: "bypassPermissions" };
    if (!seat?.signedIn) return { code: 1, lines: jsonLines([init, { type: "assistant", message: { content: [{ type: "text", text: "Login expired · Please run /login" }] }, error: "authentication_failed" }, { type: "result", subtype: "success", is_error: true, terminal_reason: "api_error", result: "Login expired · Please run /login" }]) };
    if (out) {
      const words = out === "session" ? "You've hit your session limit" : "You've hit your weekly limit";
      return { code: 1, lines: jsonLines([init, ...claudeLimits(seat, out), { type: "assistant", message: { content: [{ type: "text", text: words }] }, error: "rate_limit" }, { type: "result", subtype: "success", is_error: true, terminal_reason: "api_error", api_error_status: 429, result: words }]) };
    }
    return { code: 0, lines: jsonLines([init, { type: "assistant", message: { content: [{ type: "text", text: reply }] } }, ...claudeLimits(seat, undefined), { type: "result", subtype: "success", is_error: false, terminal_reason: "completed", num_turns: 1, result: reply }]) };
  },
  codex: ({ seat, reply, out }) => {
    const started = [{ type: "thread.started", thread_id: `sim-${seat?.runs ?? 0}` }, { type: "turn.started" }];
    if (!seat?.signedIn) return { code: 1, lines: jsonLines([...started, { type: "turn.failed", error: { message: JSON.stringify({ error: { code: "refresh_token_expired", message: "Your sign-in has expired. Please sign in again." } }) } }]) };
    if (out) {
      const failure = { message: JSON.stringify({ error: { type: "usage_limit_reached", message: "You've hit your usage limit.", resets_at: inSeconds(seat[out].resets) } }) };
      return { code: 1, lines: jsonLines([...started, { type: "error", message: "You've hit your usage limit." }, { type: "turn.failed", error: failure }]) };
    }
    return { code: 0, lines: jsonLines([...started, { type: "item.completed", item: { id: "item_0", type: "agent_message", text: reply } }, { type: "turn.completed", usage: { input_tokens: 1200, cached_input_tokens: 0, output_tokens: 80, reasoning_output_tokens: 0 } }]) };
  },
  grok: ({ seat, reply, out }) => {
    if (!seat?.signedIn) return { code: 1, lines: jsonLines([{ type: "error", message: "Not signed in. Run grok login." }]) };
    if (out) return { code: 1, lines: jsonLines([{ type: "error", message: "You hit your weekly limit." }]) };
    return { code: 0, lines: jsonLines([{ type: "text", text: reply }, { type: "done" }]) };
  },
  gemini: ({ seat, model, reply, out }) => {
    if (!seat?.signedIn) return { code: 41, lines: jsonLines([{ type: "error", message: "Please sign in again." }]) };
    const init = { type: "init", session_id: `sim-${seat.runs}`, model: model || "auto" };
    if (out) return { code: 1, lines: jsonLines([init, { type: "error", message: "TerminalQuotaError: QUOTA_EXHAUSTED: You have exhausted your daily quota on this model." }, { type: "result", status: "error" }]) };
    return { code: 0, lines: jsonLines([init, { type: "message", role: "assistant", content: reply }, { type: "result", status: "success" }]) };
  },
};

function sentCall(line: string): { id: number; method: string } | undefined {
  try {
    const call: unknown = JSON.parse(line);
    return typeof call === "object" && call !== null && "id" in call && typeof call.id === "number" && "method" in call && typeof call.method === "string" ? { id: call.id, method: call.method } : undefined;
  } catch { return undefined; }
}

function called(input: string | undefined, answer: (method: string) => unknown): Ran {
  const lines: string[] = [];
  for (const line of (input ?? "").split("\n")) {
    if (line.trim() === "") continue;
    const call = sentCall(line);
    if (!call) continue;
    const result = answer(call.method);
    lines.push(JSON.stringify(result === undefined ? { jsonrpc: "2.0", id: call.id, error: { code: -32000, message: "not signed in" } } : { jsonrpc: "2.0", id: call.id, result }));
  }
  return ran(lines.map((line) => `${line}\n`).join(""));
}

function signIn(vendors: SimVendors, vendor: Vendor, home: string): Ran {
  if (vendors.refusing) return ran("", 1, "sign-in was not finished");
  const held = vendors.seats.get(home);
  if (held) {
    held.signedIn = true;
    return ran("Login successful\n");
  }
  const taken = new Set([...vendors.seats.values()].filter((seat) => seat.provider === vendor.provider).map((seat) => seat.email));
  const arrival = vendors.arriving[vendor.provider].find((next) => !taken.has(next.email)) ?? { email: `ada+${taken.size + 1}@analytical.engine`, plan: "pro" };
  vendors.seats.set(home, { provider: vendor.provider, email: arrival.email, plan: arrival.plan, signedIn: true, session: { used: 0, resets: 0 }, long: { used: 0, resets: 0 }, runs: 0 });
  return ran("Login successful\n");
}

function files(vendors: SimVendors, command: Command): Ran | undefined {
  const path = command.args.at(-1) ?? "";
  if (!path.includes("/accounts/")) return undefined;
  if (command.program === "mkdir") return ran();
  if (command.program === "rm") {
    vendors.seats.delete(path);
    return ran();
  }
  if (command.program === "cat" && path.endsWith(identityFile)) {
    const seat = vendors.seats.get(path.slice(0, -identityFile.length));
    return seat?.signedIn ? ran(JSON.stringify({ active: seat.email, old: [] })) : ran("", 1, "No such file or directory");
  }
  return undefined;
}

export function vendorClis(vendors: SimVendors, scripts: readonly Script[]): Part {
  return {
    run: (command, at, heard) => {
      const known = vendorOf(command.program);
      if (!known) return files(vendors, command);
      const home = command.env?.[known.home] ?? "";
      const found = vendors.seats.get(home);
      const seat = found ? settled(found, at) : undefined;
      const [first, second] = command.args;
      const headless = command.program === "codex" ? first === "exec" : command.args.includes("-p");
      if (headless) {
        const prompt = command.program === "claude" || command.program === "codex" ? command.input ?? "" : after(command.args, "-p");
        const cwd = command.cwd ?? "";
        const out = seat ? spentWindow(seat) : undefined;
        if (seat?.signedIn && !out) spend(vendors, known, seat, at);
        const reply = scripts.map((script) => script(prompt, cwd, at)).find((answer) => answer !== undefined) ?? "Done.";
        const stream = streams[command.program]?.({ seat, model: after(command.args, command.program === "claude" ? "--model" : "-m"), cwd, reply, out });
        return stream ? told(stream.lines, heard, stream.code) : undefined;
      }
      if (first === "login" && second === "status") return seat?.signedIn ? ran("Logged in using ChatGPT\n") : ran("", 1, "Not logged in");
      if ((first === "auth" && second === "login") || first === "login" || (command.program === "gemini" && command.args.length === 0)) return signIn(vendors, known, home);
      if ((first === "auth" && second === "logout") || first === "logout") {
        if (seat) seat.signedIn = false;
        return ran();
      }
      if (first === "auth" && second === "status") return ran(JSON.stringify(seat?.signedIn ? { loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty", email: seat.email, subscriptionType: seat.plan, loginExpiresAt: null } : { loggedIn: false, authMethod: "none", apiProvider: "firstParty" }), seat?.signedIn ? 0 : 1);
      if (first === "app-server") {
        return called(command.input, (method) => {
          if (method === "initialize") return { userAgent: "codex-sim" };
          if (!seat?.signedIn) return undefined;
          if (method === "account/read") return { account: { type: "chatgpt", email: seat.email, planType: seat.plan }, requiresOpenaiAuth: true };
          if (method === "account/rateLimits/read") return { rateLimits: { primary: { usedPercent: seat.session.used, windowDurationMins: known.sessionHours * 60, resetsAt: inSeconds(seat.session.resets) }, secondary: { usedPercent: seat.long.used, windowDurationMins: known.longDays * 1440, resetsAt: inSeconds(seat.long.resets) }, planType: seat.plan } };
          return undefined;
        });
      }
      if (first === "agent" && second === "stdio") {
        return called(command.input, (method) => {
          if (method === "initialize") return { protocolVersion: 1 };
          if (!seat?.signedIn) return undefined;
          if (method === "x.ai/billing") return { config: { creditUsagePercent: seat.long.used, currentPeriod: { type: "USAGE_PERIOD_TYPE_WEEKLY", start: new Date((seat.long.resets || at + known.longDays * day) - known.longDays * day).toISOString(), end: new Date(seat.long.resets || at + known.longDays * day).toISOString() } }, subscriptionTier: seat.plan };
          return undefined;
        });
      }
      return undefined;
    },
  };
}

function vendorOf(program: string): Vendor | undefined {
  return Object.hasOwn(clis, program) ? clis[program] : undefined;
}

export function drain(vendors: SimVendors, id: string, window: "session" | "long", until: number): void {
  const seat = [...vendors.seats].find(([home]) => home.endsWith(`/${id}`))?.[1];
  if (seat) seat[window] = { used: 100, resets: until };
}

export function revoke(vendors: SimVendors, id: string): void {
  const seat = [...vendors.seats].find(([home]) => home.endsWith(`/${id}`))?.[1];
  if (seat) seat.signedIn = false;
}
