import type { CliContext, CommandResult } from "../runner.ts";

export interface DelegatedIo {
  readonly stdout: (chunk: string) => void;
  readonly stderr: (chunk: string) => void;
}

export interface DelegatedArgsSpec {
  readonly positionals: readonly string[];
  readonly strings?: readonly (readonly [string, string | undefined])[];
  readonly multiStrings?: readonly (readonly [string, readonly string[]])[];
  readonly booleans?: readonly (readonly [string, boolean])[];
  readonly json: boolean;
}

export function buildDelegatedArgs(spec: DelegatedArgsSpec): string[] {
  const args = [...spec.positionals];
  for (const [flag, value] of spec.strings ?? []) {
    if (value !== undefined) args.push(flag, value);
  }
  for (const [flag, values] of spec.multiStrings ?? []) {
    for (const value of values) args.push(flag, value);
  }
  for (const [flag, enabled] of spec.booleans ?? []) {
    if (enabled) args.push(flag);
  }
  if (spec.json) args.push("--json");
  return args;
}

function parseJsonOrUndefined(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    const lines = trimmed.split(/\r?\n/);
    // Noise may precede the JSON (a banner) or follow it (a closing log
    // line), so try every line range that could hold the whole document,
    // longest first.
    for (let length = lines.length - 1; length >= 1; length -= 1) {
      for (let start = 0; start + length <= lines.length; start += 1) {
        const first = (lines[start] ?? "").trimStart();
        const last = (lines[start + length - 1] ?? "").trimEnd();
        if ((!first.startsWith("{") && !first.startsWith("[")) || (!last.endsWith("}") && !last.endsWith("]"))) continue;
        const candidate = lines.slice(start, start + length).join("\n").trim();
        try {
          return JSON.parse(candidate) as unknown;
        } catch {
          continue;
        }
      }
    }
    return undefined;
  }
}

function stripErrorPrefix(message: string): string {
  return message.replace(/^error:\s*/i, "");
}

export async function runDelegatedTool(
  toolName: string,
  positionals: readonly string[],
  args: readonly string[],
  ctx: CliContext,
  invoke: (argv: readonly string[], rootDir: string, io: DelegatedIo) => Promise<number>,
): Promise<CommandResult> {
  const outChunks: string[] = [];
  const errChunks: string[] = [];
  const exitCode = await invoke(args, ctx.rootDir, {
    stdout: (chunk) => {
      outChunks.push(chunk);
    },
    stderr: (chunk) => {
      errChunks.push(chunk);
    },
  });
  const outText = outChunks.join("");
  const errText = errChunks.join("").trim();
  const parsed = ctx.json ? parseJsonOrUndefined(outText) : undefined;
  const trimmedOut = outText.replace(/\n$/, "");
  if (exitCode !== 0) {
    if (!ctx.json && trimmedOut.length > 0) ctx.io.writeOut(`${trimmedOut}\n`);
    const parsedError =
      typeof parsed === "object" && parsed !== null && "error" in parsed && typeof parsed.error === "string"
        ? parsed.error
        : undefined;
    const rawMessage = parsedError ?? (errText || `${toolName} ${positionals[0] ?? ""} exited with code ${String(exitCode)}`.trim());
    return { ok: false, message: stripErrorPrefix(rawMessage), exitCode, ...(parsed !== undefined ? { data: parsed } : {}) };
  }
  if (!ctx.json && errText.length > 0) {
    ctx.io.writeErr(`${errText}\n`);
  }
  return {
    ok: true,
    data: parsed ?? { exitCode, output: trimmedOut },
    lines: trimmedOut.length > 0 ? trimmedOut.split("\n") : [],
  };
}
