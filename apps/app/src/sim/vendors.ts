import type { Command, Ran } from "../host.vibe";
import type { Provider } from "../world.ts";
import { type Files, ran, type Part, type Waits, waits } from "./part.ts";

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
  codes: boolean;
  flaky: boolean;
}

interface Vendor {
  readonly provider: Provider;
  readonly home: string;
  readonly sessionHours: number;
  readonly longDays: number;
  readonly credential: string;
  readonly signInPage: string;
}

const clis: Record<string, Vendor> = {
  claude: { provider: "Claude", home: "CLAUDE_CONFIG_DIR", sessionHours: 5, longDays: 7, credential: ".credentials.json", signInPage: "https://claude.ai/oauth/authorize?code=true&client_id=sim" },
  codex: { provider: "ChatGPT", home: "CODEX_HOME", sessionHours: 5, longDays: 7, credential: "auth.json", signInPage: "https://auth.openai.com/oauth/authorize?client_id=sim" },
  grok: { provider: "Grok", home: "GROK_HOME", sessionHours: 0, longDays: 7, credential: "auth.json", signInPage: "https://accounts.x.ai/oauth2/auth?client_id=sim" },
  gemini: { provider: "Gemini", home: "GEMINI_CLI_HOME", sessionHours: 0, longDays: 1, credential: ".gemini/oauth_creds.json", signInPage: "https://accounts.google.com/o/oauth2/v2/auth?client_id=sim" },
};

const hour = 3_600_000;
const day = 24 * hour;
const pastedCode = "sim-code";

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
    codes: false,
    flaky: false,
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

const streams: Record<string, (turn: Turn, flaky: boolean) => { lines: string[]; code: number }> = {
  claude: ({ seat, model, cwd, reply, out }, flaky) => {
    const init = { type: "system", subtype: "init", session_id: `sim-${seat?.runs ?? 0}`, model: model || "default", cwd, permissionMode: "bypassPermissions" };
    if (!seat?.signedIn) return { code: 1, lines: jsonLines([init, { type: "assistant", message: { content: [{ type: "text", text: "Login expired · Please run /login" }] }, error: "authentication_failed" }, { type: "result", subtype: "success", is_error: true, terminal_reason: "api_error", result: "Login expired · Please run /login" }]) };
    if (out) {
      const words = out === "session" ? "You've hit your session limit" : "You've hit your weekly limit";
      return { code: 1, lines: jsonLines([init, ...claudeLimits(seat, out), { type: "assistant", message: { content: [{ type: "text", text: words }] }, error: "rate_limit" }, { type: "result", subtype: "success", is_error: true, terminal_reason: "api_error", api_error_status: 429, result: words }]) };
    }
    const retried = flaky ? [{ type: "system", subtype: "api_retry", attempt: 1, max_retries: 10, retry_delay_ms: 600, error_status: 529, error: "overloaded" }, { type: "system", subtype: "api_retry", attempt: 2, max_retries: 10, retry_delay_ms: 1200, error_status: 429, error: "rate_limit" }] : [];
    return { code: 0, lines: jsonLines([init, ...retried, { type: "assistant", message: { content: [{ type: "text", text: reply }] } }, ...claudeLimits(seat, undefined), { type: "result", subtype: "success", is_error: false, terminal_reason: "completed", num_turns: 1, result: reply }]) };
  },
  codex: ({ seat, reply, out }, flaky) => {
    const started = [{ type: "thread.started", thread_id: `sim-${seat?.runs ?? 0}` }, { type: "turn.started" }];
    if (!seat?.signedIn) return { code: 1, lines: jsonLines([...started, { type: "turn.failed", error: { message: JSON.stringify({ error: { code: "refresh_token_expired", message: "Your sign-in has expired. Please sign in again." } }) } }]) };
    if (out) {
      const failure = { message: JSON.stringify({ error: { type: "usage_limit_reached", message: "You've hit your usage limit.", resets_at: inSeconds(seat[out].resets) } }) };
      return { code: 1, lines: jsonLines([...started, { type: "error", message: "You've hit your usage limit." }, { type: "turn.failed", error: failure }]) };
    }
    const retried = flaky ? [{ type: "error", message: "Reconnecting... 1/5" }] : [];
    return { code: 0, lines: jsonLines([...started, ...retried, { type: "item.completed", item: { id: "item_0", type: "agent_message", text: reply } }, { type: "turn.completed", usage: { input_tokens: 1200, cached_input_tokens: 0, output_tokens: 80, reasoning_output_tokens: 0 } }]) };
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

function called(command: Command, answer: (method: string) => unknown): Ran {
  const awaited = new Set([0, ...(command.until ?? [])]);
  const lines: string[] = [];
  for (const line of (command.input ?? "").split("\n")) {
    if (line.trim() === "") continue;
    const call = sentCall(line);
    if (!call || !awaited.has(call.id)) continue;
    const result = answer(call.method);
    lines.push(JSON.stringify(result === undefined ? { jsonrpc: "2.0", id: call.id, error: { code: -32000, message: "not signed in" } } : { jsonrpc: "2.0", id: call.id, result }));
  }
  return ran(lines.map((line) => `${line}\n`).join(""));
}

const credentialOf = (vendor: Vendor, home: string) => `${home}/${vendor.credential}`;

function seatAt(vendors: SimVendors, vendor: Vendor, home: string, files: Files): SimSeat | undefined {
  const seat = vendors.seats.get(home);
  if (seat && files.read(credentialOf(vendor, home)) === undefined) vendors.seats.delete(home);
  return vendors.seats.get(home);
}

function seated(vendors: SimVendors, vendor: Vendor, home: string, files: Files): Ran {
  const held = vendors.seats.get(home);
  const taken = new Set([...vendors.seats.values()].filter((seat) => seat.provider === vendor.provider).map((seat) => seat.email));
  const arrival = held ?? vendors.arriving[vendor.provider].find((next) => !taken.has(next.email)) ?? { email: `ada+${taken.size + 1}@analytical.engine`, plan: "pro" };
  if (held) held.signedIn = true;
  else vendors.seats.set(home, { provider: vendor.provider, email: arrival.email, plan: arrival.plan, signedIn: true, session: { used: 0, resets: 0 }, long: { used: 0, resets: 0 }, runs: 0 });
  files.write(credentialOf(vendor, home), JSON.stringify({ email: arrival.email }));
  if (vendor.provider === "Grok") files.write(credentialOf(vendor, home), JSON.stringify({ "https://auth.x.ai::sim": { email: arrival.email, expires_at: null } }));
  if (vendor.provider === "Gemini") files.write(`${home}/.gemini/google_accounts.json`, JSON.stringify({ active: arrival.email, old: [] }));
  return ran("Login successful\n");
}

function signIn(vendors: SimVendors, vendor: Vendor, home: string, heard: (line: string) => void, files: Files): Ran | Waits {
  const opened = [`Opening ${vendor.signInPage} in your browser`];
  if (vendors.refusing) return ran([...opened, "Sign-in was not finished"].map((line) => `${line}\n`).join(""), 1);
  for (const line of opened) heard(line);
  if (vendor.provider === "Gemini") {
    seated(vendors, vendor, home, files);
    return waits(["Waiting for authentication..."]);
  }
  if (vendors.codes && vendor.provider === "Claude") {
    return waits(["Paste code here if prompted >"], {
      said: (text, hear) => {
        if (text.trim() === pastedCode) return seated(vendors, vendor, home, files);
        hear("Invalid code");
        return undefined;
      },
    });
  }
  return seated(vendors, vendor, home, files);
}

export function vendorClis(vendors: SimVendors, scripts: readonly Script[]): Part {
  return {
    run: (command, at, heard, files) => {
      const known = vendorOf(command.program);
      if (!known) return undefined;
      if (command.args[0] === "--version") return ran(`${command.program} 1.0.0 (simulated)\n`);
      const home = command.env?.[known.home] ?? "";
      const found = seatAt(vendors, known, home, files);
      const seat = found ? settled(found, at) : undefined;
      const [first, second] = command.args;
      const headless = command.program === "codex" ? first === "exec" : command.args.includes("-p");
      if (headless) {
        const prompt = command.program === "claude" || command.program === "codex" ? command.input ?? "" : after(command.args, "-p");
        const cwd = command.cwd ?? "";
        const out = seat ? spentWindow(seat) : undefined;
        if (seat?.signedIn && !out) spend(vendors, known, seat, at);
        const reply = scripts.map((script) => script(prompt, cwd, at)).find((answer) => answer !== undefined) ?? "Done.";
        const stream = streams[command.program]?.({ seat, model: after(command.args, command.program === "claude" ? "--model" : "-m"), cwd, reply, out }, vendors.flaky);
        return stream ? told(stream.lines, heard, stream.code) : undefined;
      }
      if (first === "login" && second === "status") return seat?.signedIn ? ran("Logged in using ChatGPT\n") : ran("", 1, "Not logged in");
      if ((first === "auth" && second === "login") || first === "login" || (command.program === "gemini" && command.args.length === 0)) return command.tty ? signIn(vendors, known, home, heard, files) : ran("", 1, "Error: not a terminal");
      if ((first === "auth" && second === "logout") || first === "logout") {
        if (seat) seat.signedIn = false;
        files.remove(credentialOf(known, home));
        return ran();
      }
      if (first === "auth" && second === "status") return ran(JSON.stringify(seat?.signedIn ? { loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty", email: seat.email, subscriptionType: seat.plan, loginExpiresAt: null } : { loggedIn: false, authMethod: "none", apiProvider: "firstParty" }), seat?.signedIn ? 0 : 1);
      if (first === "app-server") {
        return called(command, (method) => {
          if (method === "initialize") return { userAgent: "codex-sim" };
          if (!seat?.signedIn) return undefined;
          if (method === "account/read") return { account: { type: "chatgpt", email: seat.email, planType: seat.plan }, requiresOpenaiAuth: true };
          if (method === "account/rateLimits/read") return { rateLimits: { primary: { usedPercent: seat.session.used, windowDurationMins: known.sessionHours * 60, resetsAt: inSeconds(seat.session.resets) }, secondary: { usedPercent: seat.long.used, windowDurationMins: known.longDays * 1440, resetsAt: inSeconds(seat.long.resets) }, planType: seat.plan } };
          return undefined;
        });
      }
      if (first === "agent" && second === "stdio") {
        return called(command, (method) => {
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

const vendorFor = (provider: Provider): Vendor | undefined => Object.values(clis).find((vendor) => vendor.provider === provider);

export function seatsLeft(vendors: SimVendors, files: Files): number {
  return [...vendors.seats].filter(([home, seat]) => {
    const vendor = vendorFor(seat.provider);
    return vendor !== undefined && files.read(credentialOf(vendor, home)) !== undefined;
  }).length;
}
