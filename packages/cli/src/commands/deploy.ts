import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { DeploymentReceipt, StageTarget } from "vibestack/alchemy";
import type { CliContext, CommandResult } from "../runner.ts";
import { resolveBinCommand, type ResolvedBin } from "../workspace.ts";

interface DeployFlags {
  readonly stage: string | undefined;
  readonly "dry-run": boolean;
  readonly verify: boolean;
  readonly "verify-only": boolean;
  readonly destroy: boolean;
  readonly url: string | undefined;
}

interface DeploySummary {
  readonly action: "plan" | "deploy" | "destroy";
  readonly stage: StageTarget["stage"];
  readonly stageKind: StageTarget["kind"];
  readonly config: string;
  readonly exitCode: number;
  readonly url?: string;
  readonly receipt?: DeploymentReceipt;
  readonly output?: string;
}

const MAX_SUMMARY_OUTPUT = 8192;

function parseHttpUrl(raw: string): URL | undefined {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function isExcludedHost(host: string): boolean {
  const lower = host.toLowerCase();
  return lower === "alchemy.run"
    || lower.endsWith(".alchemy.run")
    || lower === "dash.cloudflare.com"
    || lower === "developers.cloudflare.com"
    || lower === "api.cloudflare.com"
    || lower === "cloudflare.com"
    || lower === "www.cloudflare.com";
}

function isWorkerOrAppHost(host: string, appDomain?: string): boolean {
  const lower = host.toLowerCase();
  if (isExcludedHost(lower)) return false;
  if (appDomain !== undefined) {
    const normalized = appDomain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    if (normalized.length > 0 && lower === normalized) return true;
  }
  return lower.endsWith(".workers.dev")
    || lower.endsWith(".pages.dev")
    || lower === "localhost"
    || lower === "127.0.0.1";
}

function readJsonUrl(parsed: unknown): string | undefined {
  if (typeof parsed !== "object" || parsed === null) return undefined;
  if ("url" in parsed && typeof parsed.url === "string") return parsed.url;
  if ("outputs" in parsed && typeof parsed.outputs === "object" && parsed.outputs !== null && "url" in parsed.outputs && typeof parsed.outputs.url === "string") {
    return parsed.outputs.url;
  }
  return undefined;
}

/** Strip sentence punctuation a URL was wrapped in, keeping a closing bracket the URL itself opened. */
function cleanUrlCandidate(candidate: string): string {
  let cleaned = candidate;
  for (;;) {
    const last = cleaned.at(-1);
    if (last === undefined) return cleaned;
    if (".,;\"'".includes(last)) { cleaned = cleaned.slice(0, -1); continue; }
    const opener = last === ")" ? "(" : last === "]" ? "[" : last === "}" ? "{" : undefined;
    if (opener === undefined) return cleaned;
    const opens = cleaned.split(opener).length - 1;
    const closes = cleaned.split(last).length - 1;
    if (closes <= opens) return cleaned;
    cleaned = cleaned.slice(0, -1);
  }
}

export function extractDeployedUrl(output: string, appDomain?: string): string | undefined {
  const clean = stripVTControlCharacters(output);
  const lines = clean.split(/\r?\n/).toReversed();
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const candidate = readJsonUrl(JSON.parse(trimmed));
      if (candidate === undefined) continue;
      const parsed = parseHttpUrl(candidate);
      if (parsed && !isExcludedHost(parsed.hostname)) return candidate;
    } catch {
      continue;
    }
  }
  for (const line of lines) {
    const labeled = /^\s*["']?url["']?\s*[:=]\s*["']?(https?:\/\/[^\s"'<>]+)/i.exec(line);
    if (!labeled) continue;
    const cleaned = cleanUrlCandidate(labeled[1]);
    const parsed = parseHttpUrl(cleaned);
    if (parsed && !isExcludedHost(parsed.hostname)) return cleaned;
  }
  const matches = clean.match(/https?:\/\/[^\s"'<>]+/g);
  if (!matches) return undefined;
  for (const candidate of matches.toReversed()) {
    const cleaned = cleanUrlCandidate(candidate);
    const parsed = parseHttpUrl(cleaned);
    if (parsed && isWorkerOrAppHost(parsed.hostname, appDomain)) return cleaned;
  }
  return undefined;
}

function summarizeOutput(output: string): string | undefined {
  const clean = stripVTControlCharacters(output).trim();
  if (clean.length === 0) return undefined;
  return clean.length > MAX_SUMMARY_OUTPUT ? clean.slice(-MAX_SUMMARY_OUTPUT) : clean;
}

async function runAlchemy(
  bin: ResolvedBin,
  args: readonly string[],
  cwd: string,
  options: { readonly capture: boolean; readonly tee: boolean; readonly io: CliContext["io"] },
): Promise<{ readonly exitCode: number; readonly output: string; readonly error?: Error }> {
  return new Promise((resolve) => {
    const child = spawn(bin.command, [...bin.prefixArgs, ...args], {
      cwd,
      env: { ...process.env, ALCHEMY_FAST_DISTILLED: "1" },
      stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit",
      ...(bin.shell ? { shell: true } : {}),
    });
    const chunks: string[] = [];
    if (options.capture) {
      child.stdout?.setEncoding("utf8");
      child.stderr?.setEncoding("utf8");
      child.stdout?.on("data", (chunk: string) => {
        chunks.push(chunk);
        if (options.tee) options.io.writeOut(chunk);
      });
      child.stderr?.on("data", (chunk: string) => {
        chunks.push(chunk);
        if (options.tee) options.io.writeErr(chunk);
      });
    }
    child.once("error", (error) => {
      resolve({ exitCode: 1, output: chunks.join(""), error });
    });
    child.once("close", (code) => {
      resolve({ exitCode: code ?? 1, output: chunks.join("") });
    });
  });
}

export async function runDeploy(
  { flags, positionals }: { readonly flags: DeployFlags; readonly positionals: readonly string[] },
  ctx: CliContext,
): Promise<CommandResult> {
  if (positionals.length > 0) {
    return { ok: false, message: `Unexpected positional argument(s): ${positionals.join(" ")}.`, exitCode: 2 };
  }
  if (flags["dry-run"] && flags.destroy) {
    return { ok: false, message: "Cannot combine --dry-run and --destroy.", exitCode: 2 };
  }
  if ((flags.verify || flags["verify-only"]) && (flags["dry-run"] || flags.destroy)) {
    return { ok: false, message: "Cannot combine --verify or --verify-only with --dry-run or --destroy.", exitCode: 2 };
  }
  if (flags.stage !== undefined && flags.stage.trim().length === 0) {
    return { ok: false, message: "Flag --stage requires a non-empty stage name.", exitCode: 2 };
  }
  if (flags.url !== undefined && flags.url.trim().length === 0) {
    return { ok: false, message: "Flag --url requires a non-empty URL.", exitCode: 2 };
  }
  if (flags["verify-only"] && !flags.url) {
    return { ok: false, message: "Flag --verify-only requires --url <url>.", exitCode: 2 };
  }

  const { resolveStage, verifyDeploymentEndpoints } = await import("vibestack/alchemy");
  const configPath = path.join(ctx.rootDir, "alchemy.run.ts");
  const target = resolveStage({ stage: flags.stage, cwd: ctx.rootDir });

  if (flags["verify-only"] && flags.url) {
    const receipt = await verifyDeploymentEndpoints(
      flags.url,
      [{ path: "/", expectedStatus: 200 }],
      { throwOnFailure: false },
    );
    const data: DeploySummary = {
      action: "deploy",
      stage: target.stage,
      stageKind: target.kind,
      config: path.relative(ctx.rootDir, configPath),
      exitCode: receipt.ok ? 0 : 1,
      url: flags.url,
      receipt,
    };
    return receipt.ok
      ? { ok: true, data, lines: [`verified ${flags.url} (${String(receipt.probes.length)} probe(s) ok)`] }
      : { ok: false, message: `Verification failed for ${flags.url}.`, exitCode: 1, data };
  }

  if (!fs.existsSync(configPath)) {
    return { ok: false, message: `No alchemy.run.ts found in ${ctx.rootDir}.`, exitCode: 1 };
  }

  const alchemyBin = resolveBinCommand(ctx.rootDir, "alchemy", "alchemy");
  if (!alchemyBin) {
    return { ok: false, message: "alchemy binary not found in node_modules/.bin. Run pnpm install.", exitCode: 1 };
  }

  const action: DeploySummary["action"] = flags["dry-run"] ? "plan" : flags.destroy ? "destroy" : "deploy";
  const args = ["--fast-distilled", action, "--stage", target.stage, "--config", configPath];
  if (action !== "plan") args.push("--yes", "--no-input");
  if (ctx.json) args.push("--log-format", "json");

  const capture = ctx.json || (flags.verify && !flags.url && action === "deploy");
  const result = await runAlchemy(alchemyBin, args, ctx.rootDir, { capture, tee: capture && !ctx.json, io: ctx.io });

  if (result.error) {
    return { ok: false, message: result.error.message, exitCode: 1 };
  }

  const exitCode = result.exitCode;
  const detectedUrl = flags.url ?? extractDeployedUrl(result.output, process.env.APP_DOMAIN);
  const output = capture ? summarizeOutput(result.output) : undefined;

  if (exitCode !== 0) {
    const data: DeploySummary = {
      action,
      stage: target.stage,
      stageKind: target.kind,
      config: path.relative(ctx.rootDir, configPath),
      exitCode,
      ...(detectedUrl ? { url: detectedUrl } : {}),
      ...(output ? { output } : {}),
    };
    return {
      ok: false,
      message: `alchemy ${action} for stage "${target.stage}" exited with code ${String(exitCode)}.`,
      exitCode,
      data,
    };
  }

  let receipt: DeploymentReceipt | undefined;
  if (flags.verify && action === "deploy") {
    if (!detectedUrl) {
      return {
        ok: false,
        message: "Post-deploy verification requested (--verify), but no deployed URL was detected. Pass --url <url> explicitly.",
        exitCode: 1,
      };
    }
    receipt = await verifyDeploymentEndpoints(
      detectedUrl,
      [{ path: "/", expectedStatus: 200 }],
      { throwOnFailure: false },
    );
  }

  const data: DeploySummary = {
    action,
    stage: target.stage,
    stageKind: target.kind,
    config: path.relative(ctx.rootDir, configPath),
    exitCode,
    ...(detectedUrl ? { url: detectedUrl } : {}),
    ...(receipt ? { receipt } : {}),
    ...(action === "plan" && output ? { output } : {}),
  };

  if (receipt && !receipt.ok) {
    return { ok: false, message: `Post-deploy verification failed for ${detectedUrl}.`, exitCode: 1, data };
  }

  return {
    ok: true,
    data,
    lines: [`alchemy ${action} succeeded for stage ${target.stage}${detectedUrl ? ` (${detectedUrl})` : ""}`],
  };
}
