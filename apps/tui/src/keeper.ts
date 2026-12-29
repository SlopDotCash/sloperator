// spec/tui/index.md, "Sign-ins go to the system's keyring, or to a file only the person can read when there is none"
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Effect } from "effect";
import type { HostFailed } from "@repo/app";
import { type Keeper, type System, keeperFor, keyringOf } from "../gen/tui.ts";
import { failed, ran } from "./processes.ts";

export const serviceOf = (folder: string): string => `cash.slop.sloperator.terminal.${createHash("sha256").update(folder).digest("hex").slice(0, 16)}`;
const probeName = "sloperator-probe";
const encoded = "b64:";

export interface Vault {
  readonly kind: Keeper;
  keep(this: void, name: string, value: string): Effect.Effect<void, HostFailed>;
  recall(this: void, name: string): Effect.Effect<string, HostFailed>;
}

interface Tool {
  readonly file: string;
  readonly service: string;
  readonly env: Readonly<Record<string, string>>;
  readonly patience: number;
}

const told = (tool: Tool, args: readonly string[], input?: string) =>
  ran({ what: `${path.basename(tool.file)} ${args[0] ?? ""}`, spawn: { file: tool.file, args, env: tool.env, input }, timeout: tool.patience });

const plainName = (name: string): boolean => /^[\w./@:+-]+$/.test(name);

function keychain(tool: Tool): Vault {
  const quoted = (text: string) => `"${text}"`;
  return {
    kind: "Keychain",
    keep: (name, value) => Effect.gen(function* () {
      if (!plainName(name)) return yield* Effect.fail(failed(`keep ${name}`, "that name cannot be kept in the keychain"));
      if (value === "") {
        const gone = yield* told(tool, ["delete-generic-password", "-s", tool.service, "-a", name]);
        if (gone.code !== 0 && gone.code !== 44) return yield* Effect.fail(failed(`keep ${name}`, gone.err.trim() || `security exited with ${gone.code}`));
        return;
      }
      const line = ["add-generic-password", "-U", "-s", tool.service, "-a", name, "-w", `${encoded}${Buffer.from(value, "utf8").toString("base64")}`].map(quoted).join(" ");
      const added = yield* told(tool, ["-i"], `${line}\n`);
      if (added.code !== 0 || /error/i.test(added.err)) return yield* Effect.fail(failed(`keep ${name}`, added.err.trim() || `security exited with ${added.code}`));
    }),
    recall: (name) => Effect.gen(function* () {
      const found = yield* told(tool, ["find-generic-password", "-s", tool.service, "-a", name, "-w"]);
      if (found.code === 44) return "";
      if (found.code !== 0) return yield* Effect.fail(failed(`recall ${name}`, found.err.trim() || `security exited with ${found.code}`));
      const text = found.out.replace(/\n$/, "");
      return text.startsWith(encoded) ? Buffer.from(text.slice(encoded.length), "base64").toString("utf8") : text;
    }),
  };
}

function secretService(tool: Tool): Vault {
  const attributes = (name: string) => ["service", tool.service, "account", name];
  return {
    kind: "SecretService",
    keep: (name, value) => Effect.gen(function* () {
      if (value === "") {
        const gone = yield* told(tool, ["clear", ...attributes(name)]);
        if (gone.code !== 0 && gone.err.trim() !== "") return yield* Effect.fail(failed(`keep ${name}`, gone.err.trim()));
        return;
      }
      const stored = yield* told(tool, ["store", "--label", `Sloperator: ${name}`, ...attributes(name)], value);
      if (stored.code !== 0) return yield* Effect.fail(failed(`keep ${name}`, stored.err.trim() || `secret-tool exited with ${stored.code}`));
    }),
    recall: (name) => Effect.gen(function* () {
      const found = yield* told(tool, ["lookup", ...attributes(name)]);
      if (found.code === 0) return found.out;
      if (found.err.trim() === "") return "";
      return yield* Effect.fail(failed(`recall ${name}`, found.err.trim()));
    }),
  };
}

export const secretsFile = (folder: string): string => path.join(folder, "secrets.json");

export function privateFile(folder: string): Vault & { readonly entries: () => Record<string, string> } {
  const file = secretsFile(folder);
  const read = (): Record<string, string> => {
    if (!existsSync(file)) return {};
    const found: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (typeof found !== "object" || found === null || Array.isArray(found) || Object.values(found).some((value) => typeof value !== "string")) throw new Error("Invalid sign-in file. The original has been preserved.");
    return Object.fromEntries(Object.entries(found).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  };
  const write = (all: Record<string, string>) => {
    const draft = path.join(folder, `.secrets.${process.pid}.${randomUUID()}.tmp`);
    writeFileSync(draft, JSON.stringify(all), { mode: 0o600, flag: "wx" });
    try {
      renameSync(draft, file);
    } catch (error) {
      rmSync(draft, { force: true });
      throw error;
    }
    chmodSync(file, 0o600);
  };
  return {
    entries: read,
    kind: "PrivateFile",
    keep: (name, value) => Effect.try({
      try: () => {
        const all = read();
        if (value === "") delete all[name];
        else all[name] = value;
        if (Object.keys(all).length === 0) rmSync(file, { force: true });
        else write(all);
      },
      catch: (cause) => failed(`keep ${name}`, cause instanceof Error ? cause.message : String(cause)),
    }),
    recall: (name) => Effect.try({
      try: () => read()[name] ?? "",
      catch: (cause) => failed(`recall ${name}`, cause instanceof Error ? cause.message : String(cause)),
    }),
  };
}

const answers = (vault: Vault): Effect.Effect<boolean> => Effect.gen(function* () {
  const mark = randomUUID();
  yield* vault.keep(probeName, mark);
  const back = yield* vault.recall(probeName);
  yield* vault.keep(probeName, "");
  return back === mark;
}).pipe(Effect.catch(() => Effect.succeed(false)));

export interface Choice {
  readonly vault: Vault;
  readonly status: string;
  readonly warning: string;
}

const named: Record<Keeper, string> = { NotChosen: "", Keychain: "the macOS login keychain", SecretService: "the Secret Service keyring", PrivateFile: "secrets.json, readable by you alone" };
const keepers: readonly Keeper[] = ["Keychain", "SecretService", "PrivateFile"];

function chosenIn(folder: string): Keeper {
  try {
    const found = readFileSync(path.join(folder, "keeper"), "utf8").trim();
    return keepers.find((each) => each === found) ?? "NotChosen";
  } catch {
    return "NotChosen";
  }
}

function missingTool(kind: Keeper, program: string): Vault {
  const why = `${program} was not found: sign-ins are kept in ${named[kind]} and cannot be used until it is installed again`;
  return {
    kind,
    keep: (name) => Effect.fail(failed(`keep ${name}`, why, "Missing")),
    recall: (name) => Effect.fail(failed(`recall ${name}`, why, "Missing")),
  };
}

const heldInFile = (plain: ReturnType<typeof privateFile>, name: string): boolean => {
  try {
    return name in plain.entries();
  } catch {
    return false;
  }
};

function layered(ring: Vault, plain: ReturnType<typeof privateFile>): Vault {
  return {
    kind: ring.kind,
    keep: (name, value) => Effect.andThen(ring.keep(name, value), Effect.suspend(() => (heldInFile(plain, name) ? plain.keep(name, "") : Effect.void))),
    recall: (name) => Effect.matchEffect(ring.recall(name), {
      onFailure: (error) => (heldInFile(plain, name) ? plain.recall(name) : Effect.fail(error)),
      onSuccess: (found) => (found !== "" ? Effect.succeed(found) : plain.recall(name)),
    }),
  };
}

export const chooseVault = (system: System, folder: string, located: (program: string) => string, env: Readonly<Record<string, string>>): Effect.Effect<Choice> => Effect.gen(function* () {
  const graphical = system === "MacOS" || (env.DISPLAY ?? "") !== "" || (env.WAYLAND_DISPLAY ?? "") !== "";
  const program = system === "MacOS" ? "security" : "secret-tool";
  const file = located(program);
  const ring = file === "" ? undefined : (system === "MacOS" ? keychain : secretService)({ file, service: serviceOf(folder), env, patience: graphical ? 120 : 10 });
  const answered = ring !== undefined && (yield* answers(ring));
  const kind = keeperFor(system, ring !== undefined, answered, chosenIn(folder));
  writeFileSync(path.join(folder, "keeper"), `${kind}\n`, { mode: 0o600 });
  const plain = privateFile(folder);
  if (kind === "PrivateFile") {
    const why = file === "" ? `${program} was not found` : "the system keyring did not answer";
    return { vault: plain, status: `Sign-ins are kept in ${secretsFile(folder)}, readable by you alone: ${why}.`, warning: `Sign-ins are kept in a file, not the keyring: ${why}.` };
  }
  if (ring === undefined) return { vault: layered(missingTool(kind, program), plain), status: `Sign-ins are kept in ${named[kind]}, but ${program} was not found.`, warning: `${program} was not found: sign-ins kept in ${named[kind]} cannot be used until it is installed again.` };
  if (!answered) return { vault: layered(ring, plain), status: `Sign-ins are kept in ${named[kind]}, which did not answer at start.`, warning: `${named[keyringOf(system)]} did not answer at start: sign-ins may fail until it does.` };
  let waiting: [string, string][];
  try {
    waiting = Object.entries(plain.entries());
  } catch {
    return { vault: layered(ring, plain), status: `Sign-ins are kept in ${named[kind]}.`, warning: `${secretsFile(folder)} could not be read and was left as it is; sign-ins in it cannot be used until it is repaired or removed.` };
  }
  for (const [name, value] of waiting) {
    const held = yield* ring.recall(name).pipe(Effect.catch(() => Effect.succeed(undefined)));
    if (held === undefined) continue;
    const kept = held !== "" || (yield* Effect.as(ring.keep(name, value), true).pipe(Effect.catch(() => Effect.succeed(false))));
    if (!kept) continue;
    if (held === "" && (yield* ring.recall(name).pipe(Effect.catch(() => Effect.succeed(undefined)))) !== value) continue;
    yield* plain.keep(name, "").pipe(Effect.ignore);
  }
  let left: number;
  try {
    left = Object.keys(plain.entries()).length;
  } catch {
    left = waiting.length;
  }
  const moved = waiting.length - left;
  const status = waiting.length === 0
    ? `Sign-ins are kept in ${named[kind]}.`
    : left === 0
      ? `Sign-ins are kept in ${named[kind]}; ${moved} moved there from secrets.json, which was deleted.`
      : `Sign-ins are kept in ${named[kind]}; ${left} still in secrets.json are read from there until they move.`;
  return { vault: layered(ring, plain), status, warning: left === 0 ? "" : `${left} sign-ins in secrets.json could not be moved into the keyring yet.` };
});
