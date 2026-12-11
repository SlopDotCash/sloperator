import type { Command, Ran } from "../host.vibe";
import type { Provider } from "../world.ts";
import { type Files, option, ran, type Part, type SimUser, type Waits, waits } from "./part.ts";

type Script = (prompt: string, cwd: string, at: number) => string | undefined;
export type Attempt = (prompt: string, cwd: string) => readonly (string | { command: string; output: string; failed: boolean })[] | undefined;
export type Where = "Mac" | "Box" | "Refused";

export interface AgentCommand {
  readonly command: string;
  readonly where: Where;
  readonly sees: string;
  readonly output?: string;
  readonly failed?: boolean;
}

export interface AgentRun {
  readonly program: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly commands: readonly AgentCommand[];
}

export interface SimWindow {
  used: number;
  resets: number;
}

export interface SimScopedLimit {
  readonly type: "seven_day_opus" | "seven_day_sonnet";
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
  loginExpiresAt: string | null;
  overage: boolean;
  noSession?: boolean;
  scopedLimit?: SimScopedLimit;
}

export interface Arrival {
  readonly email: string;
  readonly plan: string;
}

export interface SimVendors {
  readonly seats: Map<string, SimSeat>;
  readonly localSeats: Map<Provider, SimSeat>;
  readonly arriving: Record<Provider, Arrival[]>;
  readonly spends: Record<Provider, { session: number; long: number }>;
  readonly attempts: Attempt[];
  readonly runs: AgentRun[];
  readonly missingModels: Set<string>;
  readonly files: Files | undefined;
  readonly user: SimUser;
  grokPeriod: "weekly" | "monthly";
  refusing: boolean;
  codes: boolean;
  flaky: boolean;
}

interface Vendor {
  readonly provider: Provider;
  readonly home: string;
  readonly sessionHours: number;
  readonly longDays: number;
  readonly defaultModel: string;
  readonly credential: string;
  readonly signInPage: string;
}

const clis: Record<string, Vendor> = {
  claude: { provider: "Claude", home: "CLAUDE_CONFIG_DIR", sessionHours: 5, longDays: 7, defaultModel: "claude-sonnet-4-6", credential: ".credentials.json", signInPage: "https://claude.ai/oauth/authorize?code=true&client_id=sim" },
  codex: { provider: "ChatGPT", home: "CODEX_HOME", sessionHours: 5, longDays: 7, defaultModel: "gpt-5.4", credential: "auth.json", signInPage: "https://auth.openai.com/oauth/authorize?client_id=sim" },
  grok: { provider: "Grok", home: "GROK_HOME", sessionHours: 0, longDays: 7, defaultModel: "grok-code", credential: "auth.json", signInPage: "https://accounts.x.ai/oauth2/auth?client_id=sim" },
  agy: { provider: "Antigravity", home: "HOME", sessionHours: 5, longDays: 7, defaultModel: "gemini-4-neon-high", credential: ".gemini/antigravity-cli/antigravity-oauth-token", signInPage: "https://accounts.google.com/o/oauth2/v2/auth?client_id=antigravity-sim" },
};

const hour = 3_600_000;
const day = 24 * hour;
const pastedCode = "sim-code";

export function simVendors(files?: Files, user: SimUser = { env: {}, files: new Map(), platform: "macos", keyring: true }): SimVendors {
  return {
    user,
    seats: new Map(),
    localSeats: new Map<Provider, SimSeat>([
      ["Antigravity", { provider: "Antigravity", email: "ada@google.example", plan: "AI Pro", signedIn: true, session: { used: 12, resets: 4 * hour }, long: { used: 35, resets: 5 * day }, runs: 0, loginExpiresAt: null, overage: false }],
      ["Claude", { provider: "Claude", email: "ada@local.mac", plan: "max", signedIn: true, session: { used: 18, resets: 4 * hour }, long: { used: 22, resets: 6 * day }, runs: 0, loginExpiresAt: null, overage: false }],
      ["ChatGPT", { provider: "ChatGPT", email: "ada@local.mac", plan: "pro", signedIn: true, session: { used: 0, resets: 0 }, long: { used: 7, resets: 6 * day }, runs: 0, loginExpiresAt: null, overage: false, noSession: true }],
    ]),
    arriving: {
      Claude: [{ email: "ada@analytical.engine", plan: "max" }, { email: "ada@lovelace.dev", plan: "pro" }, { email: "team@analytical.engine", plan: "team" }],
      ChatGPT: [{ email: "ada@analytical.engine", plan: "plus" }, { email: "ada@lovelace.dev", plan: "pro" }],
      Grok: [{ email: "ada@analytical.engine", plan: "SuperGrok" }, { email: "ada@lovelace.dev", plan: "SuperGrok Heavy" }],
      Antigravity: [{ email: "ada@analytical.engine", plan: "AI Pro" }, { email: "ada@lovelace.dev", plan: "AI Ultra" }],
    },
    spends: { Claude: { session: 9, long: 2 }, ChatGPT: { session: 12, long: 3 }, Grok: { session: 0, long: 4 }, Antigravity: { session: 8, long: 3 } },
    attempts: [],
    runs: [],
    missingModels: new Set(),
    files,
    grokPeriod: "weekly",
    refusing: false,
    codes: false,
    flaky: false,
  };
}

function listed(args: readonly string[], flag: string): string[] {
  const start = args.indexOf(flag);
  if (start < 0) return [];
  const rest = args.slice(start + 1);
  const end = rest.findIndex((word) => word.startsWith("--"));
  return (end < 0 ? rest : rest.slice(0, end)).flatMap((word) => (word.startsWith("Bash(") ? [word] : word.split(",")));
}

const globbed = (pattern: string) => new RegExp(`^${pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
const chained = (command: string) => /[;&|`<>\n]|\$\(/.test(command.replace(/'[^']*'/g, "''"));
const placed = (command: string): Where => (/^boat (ssh|push) /.test(command) ? "Box" : "Mac");

function claudeWhere(args: readonly string[], command: string): Where {
  const mode = option(args, "--permission-mode");
  if (mode === "bypassPermissions") return chained(command) ? "Mac" : placed(command);
  if (mode === "plan" || !args.includes("--restricted") || !listed(args, "--tools").includes("Bash")) return "Refused";
  const disallowed = listed(args, "--disallowedTools");
  if (disallowed.includes("Bash") || disallowed.some((rule) => rule.startsWith("Bash(") && globbed(rule.slice(5, -1)).test(command))) return "Refused";
  const allowed = listed(args, "--allowedTools").filter((rule) => rule.startsWith("Bash(")).map((rule) => globbed(rule.slice(5, -1)));
  return !chained(command) && allowed.some((rule) => rule.test(command)) ? placed(command) : "Refused";
}

interface Shell {
  readonly env: Readonly<Record<string, string>>;
  readonly said: readonly string[];
}

function sourced(user: SimUser, text: string, into: Record<string, string>, said: string[], files: Files | undefined): void {
  for (const line of text.split("\n")) {
    const set = /^export ([A-Z_]+)=(?:'(.*)'|(\S*))$/.exec(line);
    const unset = /^unset ([A-Z_]+)$/.exec(line);
    const dotted = /^\. '(.*)'$/.exec(line);
    if (set?.[1] !== undefined) into[set[1]] = (set[2] ?? set[3] ?? "").replaceAll("'\\''", "'");
    else if (unset?.[1] !== undefined) Reflect.deleteProperty(into, unset[1]);
    else if (dotted?.[1] !== undefined) {
      const found = user.files.get(dotted[1]);
      if (found === undefined) said.push(`${dotted[1]}: No such file or directory`);
      else sourced(user, found, into, said, files);
    } else if (line.startsWith('eval "sloperator_env=')) {
      const path = (into.BASH_ENV ?? "").replace(/^\$(?:HOME|\{HOME\})(?=\/)/, into.HOME ?? "");
      const found = user.files.get(path);
      if (found !== undefined) sourced(user, found, into, said, files);
    }
  }
}

function shellEnv(user: SimUser, env: Readonly<Record<string, string>>, files: Files | undefined): Shell {
  const shell: Record<string, string> = { ...user.env, ...env };
  const said: string[] = [];
  const script = shell.BASH_ENV === undefined ? undefined : files?.read(shell.BASH_ENV) ?? user.files.get(shell.BASH_ENV);
  if (script !== undefined) sourced(user, script, shell, said, files);
  return { env: shell, said };
}

function gitConfig(user: SimUser, home: string, path: string, into: Map<string, string>): void {
  for (const line of (user.files.get(path) ?? "").split("\n")) {
    const [key, value] = line.split(" = ");
    if (key === undefined || value === undefined) continue;
    const expanded = value.replace(/^~\//, `${home}/`);
    if (key === "include.path") gitConfig(user, home, expanded, into);
    else into.set(key, expanded);
  }
}

function sees(user: SimUser, env: Readonly<Record<string, string>>, files: Files | undefined, command: string): string {
  const tool = command.split(" ")[0] ?? "";
  const { env: shell, said } = shellEnv(user, env, files);
  const told = (text: string) => [...said, text].filter((part) => part !== "").join("; ");
  const home = shell.HOME ?? "";
  const config = shell.XDG_CONFIG_HOME ?? `${home}/.config`;
  if (tool === "git") {
    const read = new Map<string, string>();
    for (const path of shell.GIT_CONFIG_GLOBAL === undefined ? [`${config}/git/config`, `${home}/.gitconfig`] : [shell.GIT_CONFIG_GLOBAL]) gitConfig(user, home, path, read);
    const ignore = read.get("core.excludesFile") ?? `${config}/git/ignore`;
    const who = read.has("user.name") ? `${read.get("user.name") ?? ""} <${read.get("user.email") ?? ""}>` : "Author identity unknown";
    return told([who, ...(read.has("user.signingKey") ? ["signed"] : []), ...(user.files.has(ignore) ? [`ignoring ${user.files.get(ignore) ?? ""}`] : [])].join(", "));
  }
  if (tool === "gh") return told(user.files.has(`${shell.GH_CONFIG_DIR ?? `${config}/gh`}/hosts.yml`) ? "Logged in to github.com" : "You are not logged into any GitHub hosts");
  if (tool === "printenv") return told(shell[command.split(" ")[1] ?? ""] ?? "");
  return told("");
}

const wheres: Record<string, (args: readonly string[], command: string) => Where> = {
  claude: claudeWhere,
  codex: (args, command) => (option(args, "-s") === "read-only" ? "Refused" : chained(command) ? "Mac" : placed(command)),
  grok: (args, command) => (args.includes("--always-approve") ? (chained(command) ? "Mac" : placed(command)) : "Refused"),
  agy: (args, command) => (args.includes("--dangerously-skip-permissions") ? (chained(command) ? "Mac" : placed(command)) : "Refused"),
};

function settled(seat: SimSeat, at: number): SimSeat {
  for (const window of [seat.session, seat.long]) {
    if (window.resets > 0 && at >= window.resets) {
      window.used = 0;
      window.resets = 0;
    }
  }
  if (seat.scopedLimit && seat.scopedLimit.resets > 0 && at >= seat.scopedLimit.resets) {
    seat.scopedLimit.used = 0;
    seat.scopedLimit.resets = 0;
  }
  return seat;
}

const spentWindow = (seat: SimSeat): "session" | "long" | "scoped" | undefined => {
  if (seat.overage) return undefined;
  if (seat.session.used >= 100) return "session";
  if (seat.long.used >= 100) return "long";
  if (seat.scopedLimit && seat.scopedLimit.used >= 100) return "scoped";
  return undefined;
};
const inSeconds = (ms: number) => Math.floor(ms / 1000);
const jsonLines = (values: readonly unknown[]) => values.map((value) => JSON.stringify(value));

function spend(vendors: SimVendors, vendor: Vendor, seat: SimSeat, at: number) {
  const cost = vendors.spends[vendor.provider];
  const longDays = vendor.provider === "Grok" && vendors.grokPeriod === "monthly" ? 30 : vendor.longDays;
  seat.runs += 1;
  if (vendor.sessionHours > 0 && !seat.noSession) {
    if (seat.session.resets === 0) seat.session.resets = at + vendor.sessionHours * hour;
    seat.session.used = Math.min(100, seat.session.used + cost.session);
  }
  if (seat.long.resets === 0) seat.long.resets = at + longDays * day;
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
  readonly prompt: string;
  readonly reply: string;
  readonly out: "session" | "long" | "scoped" | undefined;
  readonly commands: readonly AgentCommand[];
  readonly at: number;
  readonly missingModel: boolean;
}

const stamp = (ms: number): string => new Date(Math.max(0, ms)).toISOString();

const toolUses = (commands: readonly AgentCommand[], at: number) => commands.flatMap(({ command, where, output, failed }, index) => [
  { type: "assistant", timestamp: stamp(at), message: { content: [{ type: "tool_use", id: `tool-${index}`, name: "Bash", input: { command } }] } },
  { type: "user", timestamp: stamp(at), message: { content: [{ type: "tool_result", tool_use_id: `tool-${index}`, is_error: where === "Refused" || failed === true, content: where === "Refused" ? "Permission to use Bash has been denied." : (output ?? "ok") }] } },
]);
const denials = (commands: readonly AgentCommand[]) => commands.flatMap(({ command, where }, index) => (where === "Refused" ? [{ tool_name: "Bash", tool_use_id: `tool-${index}`, tool_input: { command } }] : []));

const claudeLimits = (seat: SimSeat, rejected: "session" | "long" | "scoped" | undefined) => [
  ...(seat.session.resets > 0 ? [{ type: "rate_limit_event", rate_limit_info: { status: rejected === "session" ? "rejected" : "allowed", rateLimitType: "five_hour", utilization: seat.session.used / 100, resetsAt: inSeconds(seat.session.resets), ...(seat.overage ? { isUsingOverage: true } : {}) } }] : []),
  ...(seat.long.resets > 0 ? [{ type: "rate_limit_event", rate_limit_info: { status: rejected === "long" ? "rejected" : "allowed", rateLimitType: "seven_day", utilization: seat.long.used / 100, resetsAt: inSeconds(seat.long.resets), ...(seat.overage ? { isUsingOverage: true } : {}) } }] : []),
  ...(seat.scopedLimit && seat.scopedLimit.resets > 0 ? [{ type: "rate_limit_event", rate_limit_info: { status: rejected === "scoped" ? "rejected" : "allowed", rateLimitType: seat.scopedLimit.type, utilization: seat.scopedLimit.used / 100, resetsAt: inSeconds(seat.scopedLimit.resets) } }] : []),
];

function writeClaudeSession(files: Files, home: string, cwd: string, sessionId: string, prompt: string, reply: string, commands: readonly AgentCommand[], at: number): void {
  if (home === "" || cwd === "") return;
  const slug = cwd.replace(/[^A-Za-z0-9]/g, "-");
  const start = stamp(at - 1000);
  const end = stamp(at);
  const actions: readonly AgentCommand[] = commands.length > 0 ? commands : [{ command: "git status", where: "Mac", sees: "" }];
  const records = [
    { type: "user", timestamp: start, cwd, message: { role: "user", content: prompt } },
    ...actions.flatMap(({ command, where, output, failed }, index) => [
      { type: "assistant", timestamp: start, cwd, message: { content: [{ type: "tool_use", id: `toolu_${index + 1}`, name: "Bash", input: { command } }] } },
      { type: "user", timestamp: end, cwd, message: { content: [{ type: "tool_result", tool_use_id: `toolu_${index + 1}`, is_error: where === "Refused" || failed === true, content: where === "Refused" ? "Permission to use Bash has been denied." : (output ?? "ok") }] } },
    ]),
    { type: "assistant", timestamp: end, cwd, message: { content: [{ type: "text", text: reply }] } },
  ];
  files.write(`${home}/projects/${slug}/${sessionId}.jsonl`, `${jsonLines(records).join("\n")}\n`);
}

function writeCodexSession(files: Files, home: string, cwd: string, threadId: string, model: string, prompt: string, reply: string, commands: readonly AgentCommand[], at: number): void {
  if (home === "" || cwd === "") return;
  const date = new Date(Math.max(0, at));
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dayOfMonth = String(date.getUTCDate()).padStart(2, "0");
  const start = stamp(at - 1000);
  const end = stamp(at);
  const actions: readonly AgentCommand[] = commands.length > 0 ? commands : [{ command: "git status", where: "Mac", sees: "" }];
  const records = [
    { type: "session_meta", timestamp: start, payload: { id: threadId, cwd } },
    { type: "turn_context", timestamp: start, payload: { cwd, model } },
    { type: "response_item", timestamp: start, payload: { type: "message", role: "user", content: [{ type: "input_text", text: prompt }] } },
    ...actions.flatMap(({ command, where, output }, index) => [
      { type: "response_item", timestamp: start, payload: { type: "function_call", name: "shell", call_id: `call_${index + 1}`, arguments: JSON.stringify({ command }) } },
      { type: "response_item", timestamp: end, payload: { type: "function_call_output", call_id: `call_${index + 1}`, output: where === "Refused" ? "Permission denied" : (output ?? "ok") } },
    ]),
    { type: "response_item", timestamp: end, payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: reply }] } },
  ];
  files.write(`${home}/sessions/${year}/${month}/${dayOfMonth}/rollout-${threadId}.jsonl`, `${jsonLines(records).join("\n")}\n`);
}

const streams: Record<string, (turn: Turn, flaky: boolean, mode: string) => { lines: string[]; code: number }> = {
  claude: ({ seat, model, cwd, reply, out, commands, at, missingModel }, flaky, mode) => {
    const resolved = model || clis.claude.defaultModel;
    const init = { type: "system", subtype: "init", timestamp: stamp(at - 1000), session_id: `sim-${seat?.runs ?? 0}`, model: resolved, cwd, permissionMode: mode || "default" };
    if (!seat?.signedIn) {
      const words = seat ? "Login expired · Please run /login" : "Not logged in · Please run /login";
      return { code: 1, lines: jsonLines([init, { type: "assistant", message: { content: [{ type: "text", text: words }] }, error: "authentication_failed" }, { type: "result", subtype: "success", is_error: true, terminal_reason: "api_error", api_error_status: null, result: words }]) };
    }
    if (missingModel) return { code: 1, lines: jsonLines([init, { type: "assistant", message: { content: [{ type: "text", text: `model_not_found: The model \`${resolved}\` does not exist` }] }, error: "model_not_found" }, { type: "result", subtype: "success", is_error: true, terminal_reason: "api_error", result: `model_not_found: The model \`${resolved}\` does not exist` }]) };
    if (out) {
      const words = out === "session" ? "You've hit your session limit" : out === "scoped" ? "You've hit your Opus limit" : "You've hit your weekly limit";
      return { code: 1, lines: jsonLines([init, ...claudeLimits(seat, out), { type: "assistant", message: { content: [{ type: "text", text: words }] }, error: "rate_limit" }, { type: "result", subtype: "success", is_error: true, terminal_reason: "api_error", api_error_status: 429, result: words }]) };
    }
    const retried = flaky ? [{ type: "system", subtype: "api_retry", attempt: 1, max_retries: 10, retry_delay_ms: 600, error_status: 529, error: "overloaded" }, { type: "system", subtype: "api_retry", attempt: 2, max_retries: 10, retry_delay_ms: 1200, error_status: 429, error: "rate_limit" }] : [];
    return { code: 0, lines: jsonLines([init, ...retried, ...toolUses(commands, at), { type: "assistant", timestamp: stamp(at), message: { content: [{ type: "text", text: reply }] } }, ...claudeLimits(seat, undefined), { type: "result", subtype: "success", is_error: false, terminal_reason: "completed", num_turns: 1 + commands.length, result: reply, permission_denials: denials(commands) }]) };
  },
  codex: ({ seat, model, reply, out, commands, at, missingModel }, flaky) => {
    const resolved = model || clis.codex.defaultModel;
    const started = [{ type: "thread.started", thread_id: `sim-${seat?.runs ?? 0}` }, { type: "turn.started" }];
    const unauthorized = "unexpected status 401 Unauthorized: Missing bearer or basic authentication in header, url: https://api.openai.com/v1/responses";
    if (!seat) return { code: 1, lines: jsonLines([...started, { type: "error", message: `Reconnecting... 1/5 (${unauthorized})` }, { type: "error", message: unauthorized }, { type: "turn.failed", error: { message: unauthorized } }]) };
    if (!seat.signedIn) return { code: 1, lines: jsonLines([...started, { type: "turn.failed", error: { message: "Your access token could not be refreshed. Please log out and sign in again." } }]) };
    if (missingModel) return { code: 1, lines: jsonLines([...started, { type: "turn.failed", error: { message: JSON.stringify({ error: { code: "model_not_found", message: `The model \`${resolved}\` does not exist.` } }) } }]) };
    if (out) {
      const reset = out === "scoped" ? seat.long.resets : seat[out].resets;
      const failure = { message: JSON.stringify({ error: { type: "usage_limit_reached", message: "You've hit your usage limit.", resets_at: inSeconds(reset) } }) };
      return { code: 1, lines: jsonLines([...started, { type: "error", message: "You've hit your usage limit." }, { type: "turn.failed", error: failure }]) };
    }
    const retried = flaky ? [{ type: "error", message: "Reconnecting... 1/5" }] : [];
    const actions = commands.map(({ command, where, output, failed }, index) => ({ type: "item.completed", timestamp: stamp(at), item: { id: `cmd_${index}`, type: "command_execution", command, exit_code: where === "Refused" || failed ? 1 : 0, aggregated_output: where === "Refused" ? "Permission denied" : (output ?? "ok") } }));
    return { code: 0, lines: jsonLines([...started, ...retried, ...actions, { type: "item.completed", timestamp: stamp(at), item: { id: "item_0", type: "agent_message", text: reply } }, { type: "turn.completed", timestamp: stamp(at), usage: { input_tokens: 1200, cached_input_tokens: 0, output_tokens: 80, reasoning_output_tokens: 0 } }]) };
  },
  grok: ({ seat, model, cwd, reply, out, commands, at, missingModel }) => {
    const resolved = model || clis.grok.defaultModel;
    if (!seat?.signedIn) return { code: 1, lines: jsonLines([{ type: "error", message: "Not signed in. Run grok login." }]) };
    if (missingModel) return { code: 1, lines: jsonLines([{ type: "error", message: `model_not_found: ${resolved}` }]) };
    if (out) return { code: 1, lines: jsonLines([{ type: "error", message: "You hit your weekly limit." }]) };
    const start = stamp(at - 1000);
    const end = stamp(at);
    const actions: readonly AgentCommand[] = commands.length > 0 ? commands : cwd !== "" ? [{ command: "git status", where: "Mac", sees: "" }] : [];
    const tools = actions.flatMap(({ command, where, output, failed }, index) => [
      { type: "tool_use", timestamp: start, tool_id: `grok-tool-${index}`, tool_name: "shell", parameters: { command } },
      { type: "tool_result", timestamp: end, tool_id: `grok-tool-${index}`, is_error: where === "Refused" || failed === true, output: where === "Refused" ? "Permission denied" : (output ?? "ok") },
    ]);
    return { code: 0, lines: jsonLines([{ type: "init", timestamp: start, model: resolved }, ...tools, { type: "text", timestamp: end, text: reply }, { type: "done", timestamp: end }]) };
  },
  agy: ({ seat, model, cwd, reply, out, commands, at, missingModel }) => {
    const resolved = model || clis.agy.defaultModel;
    const convId = `sim-agy-${seat?.runs ?? 0}`;
    const start = stamp(at - 1000);
    const end = stamp(at);
    if (!seat?.signedIn) {
      return { code: 1, lines: jsonLines([{ event: "result", result: { conversation_id: "", status: "ERROR", error: "authentication required: please sign in" } }]) };
    }
    const init = { event: "init", timestamp: start, conversation_id: convId, init: { cwd, model: resolved, tools: ["run_command", "write_to_file"], permission_mode: "always-proceed" } };
    if (missingModel) {
      return { code: 1, lines: jsonLines([init, { event: "result", result: { conversation_id: convId, status: "ERROR", error: `model_not_found: ${resolved}` } }]) };
    }
    if (out) {
      const words = out === "session" ? "You have hit your 5-hour limit." : "You have hit your weekly limit.";
      return { code: 1, lines: jsonLines([init, { event: "result", result: { conversation_id: convId, status: "ERROR", error: words } }]) };
    }
    const actions: readonly AgentCommand[] = commands.length > 0 ? commands : cwd !== "" ? [{ command: "git status", where: "Mac", sees: "" }] : [];
    const tools = actions.map(({ command, where, output, failed }, index) => ({
      event: "step_update",
      timestamp: start,
      step_update: { conversation_id: convId, step_index: index + 1, state: failed ? "FAILED" : "DONE", step_type: "tool", tool_name: "run_command", tool_info: { input: { command }, output: where === "Refused" ? "Permission denied" : (output ?? "ok") } },
    }));
    return {
      code: 0,
      lines: jsonLines([
        init,
        ...tools,
        { event: "step_update", timestamp: end, step_update: { conversation_id: convId, step_index: actions.length + 1, state: "DONE", step_type: "agent_response", text_delta: reply } },
        { event: "result", timestamp: end, result: { conversation_id: convId, status: "SUCCESS", response: reply, num_turns: 1 } },
      ]),
    };
  },
};

function sentCall(line: string): { id: number; method: string } | undefined {
  try {
    const call: unknown = JSON.parse(line);
    return typeof call === "object" && call !== null && "id" in call && typeof call.id === "number" && "method" in call && typeof call.method === "string" ? { id: call.id, method: call.method } : undefined;
  } catch { return undefined; }
}

interface Refusal { readonly code: number; readonly message: string }

function called(command: Command, answer: (method: string) => unknown, refusal: Refusal | ((method: string) => Refusal) = { code: -32000, message: "not signed in" }): Ran {
  const awaited = new Set([0, ...(command.until ?? [])]);
  const lines: string[] = [];
  for (const line of (command.input ?? "").split("\n")) {
    if (line.trim() === "") continue;
    const call = sentCall(line);
    if (!call || !awaited.has(call.id)) continue;
    const result = answer(call.method);
    const error = typeof refusal === "function" ? refusal(call.method) : refusal;
    lines.push(JSON.stringify(result === undefined ? { jsonrpc: "2.0", id: call.id, error } : { jsonrpc: "2.0", id: call.id, result }));
  }
  return ran(lines.map((line) => `${line}\n`).join(""));
}

const credentialOf = (vendor: Vendor, home: string) => `${home}/${vendor.credential}`;

function seatAt(vendors: SimVendors, vendor: Vendor, home: string, files: Files): SimSeat | undefined {
  if (home === "") return vendors.localSeats.get(vendor.provider);
  const seat = vendors.seats.get(home);
  if (seat && seat.signedIn && files.read(credentialOf(vendor, home)) === undefined) vendors.seats.delete(home);
  return vendors.seats.get(home);
}

function seated(vendors: SimVendors, vendor: Vendor, home: string, files: Files): Ran {
  if (home === "") {
    const existing = vendors.localSeats.get(vendor.provider);
    if (existing) existing.signedIn = true;
    else vendors.localSeats.set(vendor.provider, { provider: vendor.provider, email: "ada@local.mac", plan: "pro", signedIn: true, session: { used: 0, resets: 0 }, long: { used: 0, resets: 0 }, runs: 0, loginExpiresAt: null, overage: false });
    return ran("Login successful\n");
  }
  const held = vendors.seats.get(home);
  const taken = new Set([...vendors.seats.values()].filter((seat) => seat.provider === vendor.provider).map((seat) => seat.email));
  const arrival = held ?? vendors.arriving[vendor.provider].find((next) => !taken.has(next.email)) ?? { email: `ada+${taken.size + 1}@analytical.engine`, plan: "pro" };
  if (held) held.signedIn = true;
  else vendors.seats.set(home, { provider: vendor.provider, email: arrival.email, plan: arrival.plan, signedIn: true, session: { used: 0, resets: 0 }, long: { used: 0, resets: 0 }, runs: 0, loginExpiresAt: null, overage: false });
  files.write(credentialOf(vendor, home), JSON.stringify({ email: arrival.email }));
  if (vendor.provider === "Grok") files.write(credentialOf(vendor, home), JSON.stringify({ "https://auth.x.ai::sim": { email: arrival.email, expires_at: null } }));
  return ran("Login successful\n");
}

function signIn(vendors: SimVendors, vendor: Vendor, home: string, heard: (line: string) => void, files: Files): Ran | Waits {
  const opened = [`Opening ${vendor.signInPage} in your browser`];
  if (vendors.refusing) return ran([...opened, "Sign-in was not finished"].map((line) => `${line}\n`).join(""), 1);
  for (const line of opened) heard(line);
  if (vendor.provider === "Antigravity") {
    seated(vendors, vendor, home, files);
    return waits(["Waiting for Google sign-in..."]);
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

function promptOf(command: Command): string {
  if (command.program === "agy" && command.input !== undefined && command.input !== "") {
    const firstLine = command.input.split("\n").find((line) => line.trim() !== "") ?? "";
    try {
      const parsedInput: unknown = JSON.parse(firstLine);
      if (typeof parsedInput === "object" && parsedInput !== null && "message" in parsedInput && typeof parsedInput.message === "object" && parsedInput.message !== null && "content" in parsedInput.message && typeof parsedInput.message.content === "string") {
        return parsedInput.message.content;
      }
    } catch {
      return command.input;
    }
  }
  if (command.program === "claude" || command.program === "codex") return command.input ?? "";
  if (command.input !== undefined && command.input !== "") return command.input;
  const flag = option(command.args, "-p");
  return flag.startsWith("-") ? "" : flag;
}

function claudeUsagePayload(seat: SimSeat | undefined, cwd: string, at: number): Ran {
  const init = { type: "system", subtype: "init", cwd, session_id: `sim-usage-${seat?.runs ?? 0}`, tools: [], mcp_servers: [], model: clis.claude.defaultModel, permissionMode: "default", slash_commands: ["usage"], claude_code_version: "2.1.331" };
  const zeroUsage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  if (!seat?.signedIn) {
    const text = "Estimated cost:        $0.0000\nTotal duration (API):  0s";
    return ran(`${jsonLines([
      init,
      { type: "assistant", message: { model: "<synthetic>", role: "assistant", usage: zeroUsage, content: [{ type: "text", text }] }, timestamp: stamp(at), local_command_run: { command: "usage", args: "" } },
      { type: "result", subtype: "success", is_error: false, duration_api_ms: 0, num_turns: 0, total_cost_usd: 0, result: text, local_command: "usage" },
    ]).join("\n")}\n`);
  }
  const limits = [
    ...(seat.noSession
      ? []
      : [{ kind: "session", group: "session", percent: seat.session.used, resets_at: seat.session.resets > 0 ? stamp(seat.session.resets) : null, scope: null, severity: "normal", is_active: true }]),
    { kind: "weekly_all", group: "weekly", percent: seat.long.used, resets_at: seat.long.resets > 0 ? stamp(seat.long.resets) : null, scope: null, severity: "normal", is_active: true },
    ...(seat.scopedLimit
      ? [{ kind: "weekly_scoped", group: "weekly", percent: seat.scopedLimit.used, resets_at: seat.scopedLimit.resets > 0 ? stamp(seat.scopedLimit.resets) : null, scope: { model: { display_name: seat.scopedLimit.type === "seven_day_opus" ? "Opus" : "Sonnet" }, surface: null }, severity: "normal", is_active: false }]
      : []),
  ];
  const summary = [
    "You are currently using your subscription to power your Claude Code usage",
    ...(seat.noSession ? [] : [`Current session: ${seat.session.used}% used`]),
    `Current week (all models): ${seat.long.used}% used`,
  ].join("\n");
  return ran(`${jsonLines([
    init,
    { type: "assistant", message: { model: "<synthetic>", role: "assistant", usage: zeroUsage, content: [{ type: "text", text: summary }] }, timestamp: stamp(at), usage_report: { session: { total_cost_usd: 0, total_api_duration_ms: 0 }, rate_limits: { limits } }, local_command_run: { command: "usage", args: "" } },
    { type: "result", subtype: "success", is_error: false, duration_api_ms: 0, num_turns: 0, total_cost_usd: 0, result: summary, local_command: "usage" },
  ]).join("\n")}\n`);
}

function agyUsagePayload(seat: SimSeat): string {
  const buckets = [
    {
      id: "gemini-weekly",
      name: "Weekly Limit Remaining",
      window: "weekly",
      remaining_fraction: Math.max(0, Math.min(1, (100 - seat.long.used) / 100)),
      ...(seat.long.resets > 0 ? { reset_time: stamp(seat.long.resets) } : {}),
    },
    ...(seat.noSession
      ? []
      : [{
          id: "gemini-5h",
          name: "Five Hour Limit Remaining",
          window: "5h",
          remaining_fraction: Math.max(0, Math.min(1, (100 - seat.session.used) / 100)),
          ...(seat.session.resets > 0 ? { reset_time: stamp(seat.session.resets) } : {}),
        }]),
  ];
  return JSON.stringify({
    conversation_id: "",
    status: "SUCCESS",
    response: "",
    command: { name: "usage", data: { groups: [{ name: "Gemini Models", buckets }] } },
  });
}

function configured(args: readonly string[]): { readonly config: readonly string[]; readonly rest: readonly string[] } {
  let at = 0;
  while (args[at] === "-c" && args[at + 1] !== undefined) at += 2;
  return { config: args.slice(0, at).filter((_, index) => index % 2 === 1), rest: args.slice(at) };
}

export function vendorClis(vendors: SimVendors, scripts: readonly Script[]): Part {
  return {
    run: (given, at, heard, files) => {
      const known = vendorOf(given.program);
      if (!known) return undefined;
      const { config, rest } = given.program === "codex" ? configured(given.args) : { config: [], rest: given.args };
      if (config.includes('cli_auth_credentials_store="keyring"') && !vendors.user.keyring) {
        return ran("", 1, "Error: failed to load CLI auth from keyring: Platform secure storage failure: no secret service provider or dbus session found\n");
      }
      const command = { ...given, args: rest };
      if (command.args[0] === "--version") return ran(`${command.program} 1.0.0 (simulated)\n`);
      const fileTokens = command.env?.DBUS_SESSION_BUS_ADDRESS !== undefined || command.env?.SSH_CONNECTION !== undefined;
      const sharedKeyring = known.provider === "Antigravity" && !fileTokens;
      const home = sharedKeyring ? "" : command.env?.[known.home] ?? "";
      const found = seatAt(vendors, known, home, files);
      const seat = found ? settled(found, at) : undefined;
      const [first, second] = command.args;
      if (command.program === "claude" && command.args.includes("-p") && (option(command.args, "-p") === "/usage" || (command.input ?? "").trim() === "/usage")) {
        return claudeUsagePayload(seat, command.cwd ?? "", at);
      }
      const headless = command.program === "codex"
        ? first === "exec" || (first === "-c" && command.args[2] === "exec")
        : command.program === "agy"
          ? command.args.includes("--input-format") || command.args.includes("-p")
          : command.args.includes("-p");
      if (headless && command.program === "grok" && option(command.args, "-p") === "") return ran("", 1, "Error: --single: prompt is empty\n");
      if (headless) {
        const prompt = promptOf(command);
        const cwd = command.cwd ?? "";
        const model = option(command.args, command.program === "claude" || command.program === "agy" ? "--model" : "-m");
        const missingModel = model !== "" && vendors.missingModels.has(model);
        const out = seat ? spentWindow(seat) : undefined;
        if (seat?.signedIn && !out && !missingModel) spend(vendors, known, seat, at);
        const working = seat?.signedIn === true && !out && !missingModel;
        const tried = working ? vendors.attempts.flatMap((attempt) => attempt(prompt, cwd) ?? []) : [];
        const commands = tried.map((attempt) => {
          const result = typeof attempt === "string" ? { command: attempt } : attempt;
          return { ...result, where: wheres[command.program]?.(command.args, result.command) ?? "Refused", sees: sees(vendors.user, command.env ?? {}, files, result.command) };
        });
        vendors.runs.push({ program: command.program, args: given.args, cwd, env: command.env ?? {}, commands });
        const reply = scripts.map((script) => script(prompt, cwd, at)).find((answer) => answer !== undefined) ?? "Done.";
        if (working && seat && home !== "") {
          if (command.program === "claude") writeClaudeSession(files, home, cwd, `sim-${seat.runs}`, prompt, reply, commands, at);
          if (command.program === "codex") writeCodexSession(files, home, cwd, `sim-${seat.runs}`, model || clis.codex.defaultModel, prompt, reply, commands, at);
        }
        const stream = streams[command.program]?.({ seat, model, cwd, prompt, reply, out, commands, at, missingModel }, vendors.flaky, option(command.args, "--permission-mode"));
        return stream ? told(stream.lines, heard, stream.code) : undefined;
      }
      if (command.program === "agy" && first === "usage") {
        if (!seat?.signedIn) return ran("", 1, "Error: Please sign in to view account usage. Launch the CLI without arguments to sign in.\n");
        return ran(`${agyUsagePayload(seat)}\n`);
      }
      const isCodexLoginStatus = (first === "login" && second === "status") || (first === "-c" && command.args[2] === "login" && command.args[3] === "status");
      if (isCodexLoginStatus) return seat?.signedIn ? ran("", 0, "Logged in using ChatGPT\n") : ran("", 1, "Not logged in\n");
      if ((first === "auth" && second === "login") || first === "login" || (command.program === "agy" && command.args.length === 0)) return command.tty ? signIn(vendors, known, home, heard, files) : ran("", 1, "Error: not a terminal");
      if ((first === "auth" && second === "logout") || first === "logout") {
        if (seat) seat.signedIn = false;
        if (home !== "") files.remove(credentialOf(known, home));
        return ran();
      }
      if (first === "auth" && second === "status") return ran(JSON.stringify(seat?.signedIn ? { loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty", email: seat.email, subscriptionType: seat.plan, loginExpiresAt: seat.loginExpiresAt } : { loggedIn: false, authMethod: "none", apiProvider: "firstParty" }), seat?.signedIn ? 0 : 1);
      if (first === "app-server" || (first === "-c" && command.args[2] === "app-server")) {
        return called(command, (method) => {
          if (method === "initialize") return { userAgent: "codex-sim", codexHome: home, platformFamily: "unix", platformOs: "macos" };
          if (method === "account/read") return { account: seat?.signedIn ? { type: "chatgpt", email: seat.email, planType: seat.plan } : null, requiresOpenaiAuth: true, workspaceRouting: null };
          if (!seat?.signedIn) return undefined;
          if (method === "account/rateLimits/read") {
            const weekly = { usedPercent: seat.long.used, windowDurationMins: known.longDays * 1440, resetsAt: inSeconds(seat.long.resets) };
            const snapshot = seat.noSession
              ? { limitId: "codex", limitName: null, normalModelSlug: null, primary: weekly, secondary: null, credits: null, individualLimit: null, spendControlReached: false, planType: seat.plan, rateLimitReachedType: null }
              : { limitId: "codex", limitName: null, normalModelSlug: null, primary: { usedPercent: seat.session.used, windowDurationMins: known.sessionHours * 60, resetsAt: inSeconds(seat.session.resets) }, secondary: weekly, credits: null, individualLimit: null, spendControlReached: false, planType: seat.plan, rateLimitReachedType: null };
            return { ordinaryUsageAllowed: spentWindow(seat) === undefined, rateLimits: snapshot, rateLimitsByLimitId: { codex: snapshot }, rateLimitResetCredits: null, accountId: null, rateLimitUpsell: null };
          }
          return undefined;
        }, { code: -32600, message: "codex account authentication required to read rate limits" });
      }
      if (first === "agent" && second === "stdio") {
        return called(command, (method) => {
          if (method === "initialize") return { protocolVersion: 1 };
          if (!seat?.signedIn) return undefined;
          if (method === "_x.ai/billing") {
            const periodDays = vendors.grokPeriod === "monthly" ? 30 : known.longDays;
            const periodType = vendors.grokPeriod === "monthly" ? "USAGE_PERIOD_TYPE_MONTHLY" : "USAGE_PERIOD_TYPE_WEEKLY";
            const end = seat.long.resets || at + periodDays * day;
            return { email: seat.email, config: { creditUsagePercent: seat.long.used, currentPeriod: { type: periodType, start: new Date(end - periodDays * day).toISOString(), end: new Date(end).toISOString() } }, subscriptionTier: seat.plan };
          }
          return undefined;
        }, (method) => (method.startsWith("_x.ai/") ? { code: -32000, message: "Authentication required" } : { code: -32601, message: "Method not found" }));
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

export function revoke(vendors: SimVendors, id: string, files: Files | undefined = vendors.files): void {
  const found = [...vendors.seats].find(([home]) => home.endsWith(`/${id}`));
  if (!found) return;
  const [home, seat] = found;
  seat.signedIn = false;
  const vendor = vendorFor(seat.provider);
  if (files && vendor && (seat.provider === "Grok" || seat.provider === "Antigravity")) {
    files.remove(credentialOf(vendor, home));
  }
}

const vendorFor = (provider: Provider): Vendor | undefined => Object.values(clis).find((vendor) => vendor.provider === provider);

export function seatsLeft(vendors: SimVendors, files: Files): number {
  return [...vendors.seats].filter(([home, seat]) => {
    const vendor = vendorFor(seat.provider);
    return vendor !== undefined && files.read(credentialOf(vendor, home)) !== undefined;
  }).length;
}
