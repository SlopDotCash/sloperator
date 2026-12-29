import { randomUUID } from "node:crypto";
import { constants, accessSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { Effect, Layer } from "effect";
import { type Command, Engine, Host, type HostFailed, type Ran } from "@repo/app";
// eslint-disable-next-line boundaries/no-unknown-dependencies -- Vite inlines the shell script shared with the native host as plain text.
import ghInstaller from "../../../desktop/src/gh-install.sh?raw";
import type { System } from "../gen/tui.ts";
import type { Board } from "./board.ts";
import type { Vault } from "./keeper.ts";
import { filesIn, inside, noSymlinks, tried } from "./files.ts";
import { everyRunning, failed, macPty, ran, type Running } from "./processes.ts";
import { requester } from "./requests.ts";

const pathMark = "__SLOPERATOR_PATH__";
const environmentNames: readonly string[] = ["HOME", "SSH_CONNECTION", "BASH_ENV"];
const answerWait = 30;
const installTimeout = 300;
const pathRetrySeconds = 60;


export const isAllowedProgram = (program: string): boolean =>
  !program.includes("/") && !program.includes("..") && Engine.clis.some((known) => known === program);




export const isBlockedEnvKey = (key: string): boolean => {
  const upper = key.toUpperCase();
  return upper === "PATH" || upper.startsWith("DYLD_") || upper.startsWith("LD_") || upper === "IFS" || upper === "ENV" || upper === "BASH_ENV";
};

function runs(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

export function locate(program: string, searched: string): string {
  if (program === "" || program.includes("/") || program.includes("..")) return "";
  for (const part of searched.split(":")) {
    if (part === "") continue;
    const file = path.join(part, program);
    if (runs(file)) return file;
  }
  return "";
}

export function widened(found: string, home: string = homedir()): string {
  const near = [".local/bin", ".volta/bin", ".local/share/mise/shims", "Library/pnpm", ".local/share/pnpm", ".fnm/current/bin", ".nvm/current/bin", ".bun/bin", ".grok/bin", ".asdf/shims", ".cargo/bin", ".npm-global/bin", ".linuxbrew/bin", ".ascii/bin"].map((part) => path.join(home, part));
  const far = ["/opt/homebrew/bin", "/home/linuxbrew/.linuxbrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin", "/snap/bin"];
  const parts: string[] = [];
  for (const part of [...found.split(":"), ...near, ...far]) if (part !== "" && !parts.includes(part)) parts.push(part);
  return parts.join(":");
}




export interface NodeHostOptions {
  readonly system: System;
  readonly support: string;
  readonly vault: Vault;
  readonly board: Board;
  readonly env: Readonly<Record<string, string>>;
  readonly home?: string;
}

interface InstallPlan {
  readonly file: string;
  readonly args: readonly string[];
}

const pkexec = "/usr/bin/pkexec";
const gitPackages = [
  { file: "/usr/bin/apt-get", args: ["install", "-y", "--no-remove", "git"], manual: "sudo apt install git" },
  { file: "/usr/bin/dnf", args: ["install", "-y", "git"], manual: "sudo dnf install git" },
  { file: "/usr/bin/pacman", args: ["-S", "--needed", "--noconfirm", "git"], manual: "sudo pacman -S git" },
  { file: "/usr/bin/zypper", args: ["--non-interactive", "install", "git"], manual: "sudo zypper install git" },
] as const;

export function linuxGitPlan(available: readonly string[], desktop: boolean): InstallPlan | HostFailed {
  const manager = gitPackages.find(({ file }) => available.includes(file));
  if (manager && desktop && available.includes(pkexec)) {
    return { file: pkexec, args: ["--disable-internal-agent", manager.file, ...manager.args] };
  }
  const action = manager ? `Run ${manager.manual} in another terminal` : "Install git with your package manager";
  return failed("install git", `${action}, then press c to check again.`, "Missing");
}

export function installPlan(system: System, program: string, searched: string, desktop = false): InstallPlan | HostFailed {
  const brew = locate("brew", searched);
  const npm = locate("npm", searched);
  const curl = (script: string, shell = "/bin/bash"): InstallPlan => ({ file: shell, args: ["-c", script] });
  switch (program) {
    case "gh":
      if (brew !== "") return { file: brew, args: ["install", "gh"] };
      if (locate("curl", searched) !== "" || locate("wget", searched) !== "") return { file: "/bin/sh", args: ["-c", ghInstaller] };
      return failed("install gh", "Install curl or wget, or install gh with your package manager or from https://cli.github.com, then press c.", "Missing");
    case "git":
      if (brew !== "") return { file: brew, args: ["install", "git"] };
      if (system === "MacOS") return { file: "/usr/bin/xcode-select", args: ["--install"] };
      return linuxGitPlan([pkexec, ...gitPackages.map(({ file }) => file)].filter(runs), desktop);
    case "claude": return npm !== "" ? { file: npm, args: ["install", "-g", "@anthropic-ai/claude-code"] } : curl("curl -fsSL https://claude.ai/install.sh | bash");
    case "codex":
      if (npm !== "") return { file: npm, args: ["install", "-g", "@openai/codex"] };
      return brew !== "" ? { file: brew, args: ["install", "--cask", "codex"] } : failed("install codex", "npm or Homebrew is required to install codex", "Missing");
    case "grok": return curl("curl -fsSL https://x.ai/cli/install.sh | bash");
    case "agy": return curl("curl -fsSL https://antigravity.google/cli/install.sh | bash");
    case "boat": return curl("curl -fsSL https://boat.dev/install | sh", "/bin/sh");
    default: return failed(`install ${program}`, `${program} is not an installable program`);
  }
}

export interface NodeHost {
  readonly layer: Layer.Layer<Host>;
  readonly located: (program: string) => Effect.Effect<string>;
  readonly stopAll: () => void;
}

export function nodeHost(options: NodeHostOptions): NodeHost {
  const { system, support, vault, board, env } = options;
  const home = options.home ?? homedir();
  const running = new Map<string, Running>();
  const reserved = new Set<string>();
  let searched: { readonly path: string; readonly at: number; readonly asked: boolean } | undefined;
  let asking: Promise<string> | undefined;

  const shellPath = (shell: string, interactive: boolean): Effect.Effect<string> => {
    const fish = path.basename(shell) === "fish";
    const args = fish
      ? ["-l", ...(interactive ? ["-i"] : []), "-c", `printf '${pathMark}%s${pathMark}' (string join : -- $PATH)`]
      : [interactive ? "-lic" : "-lc", `printf '${pathMark}%s${pathMark}' "$PATH"`];
    return ran({ what: "read PATH", spawn: { file: shell, args, env }, timeout: interactive ? 8 : 5 }).pipe(
      Effect.map((said) => said.out.split(pathMark)[1] ?? ""),
      Effect.catch(() => Effect.succeed("")),
    );
  };

  const loginPath = Effect.gen(function* () {
    const shell = env.SHELL && env.SHELL !== "" ? env.SHELL : system === "MacOS" ? "/bin/zsh" : "/bin/bash";
    for (const interactive of [false, true]) {
      const found = yield* shellPath(shell, interactive);
      if (found !== "") return found;
    }
    return "";
  });

  const pathOf: Effect.Effect<string> = Effect.suspend(() => {
    const now = Date.now();
    if (searched && (searched.asked || now - searched.at < pathRetrySeconds * 1000)) return Effect.succeed(searched.path);
    asking ??= Effect.runPromise(loginPath).then((found) => {
      searched = { path: widened(found !== "" ? found : env.PATH ?? "", home), at: Date.now(), asked: found !== "" };
      asking = undefined;
      return searched.path;
    });
    const pending = asking;
    return Effect.promise(() => pending);
  });

  const forget = () => {
    searched = undefined;
  };

  const cwdFor = (cwd: string): Effect.Effect<string, HostFailed> => Effect.gen(function* () {
    const within = inside(support, cwd);
    if (typeof within === "string") {
      const symlinked = yield* Effect.promise(() => noSymlinks(support, within));
      if (symlinked !== "") return yield* Effect.fail(failed(`use ${cwd}`, symlinked));
      yield* tried(`make ${cwd}`, () => fs.mkdir(within, { recursive: true, mode: 0o700 }));
      return within;
    }
    const found = yield* tried(`use ${cwd}`, () => fs.stat(cwd));
    if (!found.isDirectory()) return yield* Effect.fail(failed(`use ${cwd}`, `${cwd} is not a directory`));
    return cwd;
  });

  const run = (command: Command, heard?: (line: string) => void): Effect.Effect<Ran, HostFailed> => Effect.suspend(() => {
    // Reserve the id synchronously, before any await: a second run under
    // an id in use (a repeated sign-in, say) must not overwrite the
    // registry entry say() talks to, as the desktop host already refuses.
    const id = command.id ?? randomUUID();
    if (reserved.has(id)) return Effect.fail(failed(`run ${command.program}`, `command ${id} is already running`));
    reserved.add(id);
    return runReserved(command, heard, id).pipe(Effect.ensuring(Effect.sync(() => { reserved.delete(id); })));
  });

  const runReserved = (command: Command, heard: ((line: string) => void) | undefined, id: string): Effect.Effect<Ran, HostFailed> => Effect.gen(function* () {
    const what = `run ${command.program}`;
    if (!isAllowedProgram(command.program)) return yield* Effect.fail(failed(what, `${command.program} is not an allowed program`));
    const bashEnv = command.env?.BASH_ENV;
    const bashEnvInside = bashEnv !== undefined && typeof inside(support, bashEnv) === "string" && (yield* Effect.promise(() => noSymlinks(support, bashEnv))) === "";
    const blocked = Object.keys(command.env ?? {}).find((key) => isBlockedEnvKey(key) && !(key === "BASH_ENV" && bashEnvInside));
    if (blocked !== undefined) return yield* Effect.fail(failed(what, `environment variable ${blocked} is not allowed`));
    const searchedPath = yield* pathOf;
    const program = locate(command.program, searchedPath);
    if (program === "") return yield* Effect.fail(failed(what, `${command.program} is not installed`, "Missing"));
    const cwd = command.cwd === undefined ? undefined : yield* cwdFor(command.cwd);
    const waits = command.until !== undefined;
    const left = new Set(command.until ?? []);
    const tty = command.tty === true;
    const quoted = (part: string) => `'${part.replaceAll("'", "'\\''")}'`;
    const userShell = env.SHELL ?? "";
    const quotedLine = `${userShell === "" ? "" : `SHELL=${quoted(userShell)}; export SHELL; `}stty cols 4096 2>/dev/null; exec ${[program, ...command.args].map(quoted).join(" ")}`;
    const file = !tty ? program : system === "MacOS" ? "/bin/bash" : "/usr/bin/script";
    const args = !tty ? command.args : system === "MacOS" ? ["-c", macPty, quotedLine] : ["-qfec", quotedLine, "/dev/null"];
    return yield* ran({
      what,
      timeout: command.timeout ?? (waits ? answerWait : undefined),
      spawn: {
        file,
        args,
        cwd,
        env: { ...env, ...command.env, PATH: searchedPath, ...(tty ? { TERM: "xterm-256color", SHELL: "/bin/sh" } : {}) },
        input: command.input,
        keepOpen: tty || waits,
        typed: tty,
        heardOut: heard,
        heardErr: command.mixed ? heard : undefined,
        answered: waits ? (line) => {
          let found: unknown;
          try { found = JSON.parse(line); } catch { return false; }
          if (typeof found !== "object" || found === null || !("id" in found) || typeof found.id !== "number") return false;
          if (!("result" in found) && !("error" in found)) return false;
          left.delete(found.id);
          return left.size === 0;
        } : undefined,
      },
      registered: (started) => { running.set(id, started); },
      unregistered: () => { running.delete(id); },
    }).pipe(Effect.onInterrupt(() => Effect.sync(() => { running.delete(id); })));
  });

  const install = (program: string, heard?: (line: string) => void): Effect.Effect<Ran, HostFailed> => Effect.gen(function* () {
    const searchedPath = yield* pathOf;
    const plan = installPlan(system, program, searchedPath, Boolean(env.DISPLAY || env.WAYLAND_DISPLAY));
    if (!("file" in plan)) return yield* Effect.fail(plan);
    const installEnv = plan.file === pkexec
      ? { PATH: "/usr/sbin:/usr/bin:/sbin:/bin" }
      : { ...env, PATH: searchedPath, HOMEBREW_NO_AUTO_UPDATE: "1", NONINTERACTIVE: "1" };
    const outcome = yield* ran({
      what: `install ${program}`,
      timeout: installTimeout,
      spawn: { file: plan.file, args: plan.args, env: installEnv, heardOut: heard, heardErr: heard },
    });
    if (plan.file === pkexec && outcome.code === 127) {
      const manual = linuxGitPlan(plan.args, false);
      if ("why" in manual) return yield* Effect.fail(manual);
    }
    return outcome;
  }).pipe(Effect.ensuring(Effect.sync(forget)));

  const say = (id: string, text: string): Effect.Effect<void, HostFailed> => Effect.suspend(() => {
    const found = running.get(id);
    if (!found) return Effect.fail(failed(`say to ${id}`, "that command is not running"));
    return found.say(text) ? Effect.void : Effect.fail(failed(`say to ${id}`, "that command no longer listens"));
  });

  const found = (program: string): Effect.Effect<string> => Effect.map(pathOf, (searchedPath) => (isAllowedProgram(program) ? locate(program, searchedPath) : ""));

  const { readBytes, write, remove, list } = filesIn(support);
  const request = requester(readBytes);

  const open = (url: string): Effect.Effect<void, HostFailed> => Effect.gen(function* () {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return yield* Effect.fail(failed(`open ${url}`, `${url} is not a link`));
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return yield* Effect.fail(failed(`open ${url}`, `${parsed.protocol.replace(":", "")} links are not opened`));
    if (parsed.username !== "" || parsed.password !== "") return yield* Effect.fail(failed("open", "credentials in links are not allowed"));
    board.opened(parsed.toString());
    if (system === "Linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY) return;
    const searchedPath = yield* pathOf;
    const opener = system === "MacOS" ? "/usr/bin/open" : locate("xdg-open", searchedPath);
    if (opener === "") return;
    yield* Effect.ignore(ran({ what: "open browser", spawn: { file: opener, args: [parsed.toString()], env: { ...env, PATH: searchedPath } }, timeout: 15 }));
  });

  const notify = (title: string, body: string): Effect.Effect<void, HostFailed> => Effect.gen(function* () {
    board.notify({ title, body });
    const searchedPath = yield* pathOf;
    if (system === "MacOS") {
      const quoted = (text: string) => `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
      yield* Effect.ignore(ran({ what: "notify", spawn: { file: "/usr/bin/osascript", args: ["-e", `display notification ${quoted(body)} with title ${quoted(title)}`], env }, timeout: 10 }));
      return;
    }
    const sender = locate("notify-send", searchedPath);
    if (sender !== "" && ((env.DISPLAY ?? "") !== "" || (env.WAYLAND_DISPLAY ?? "") !== "" || (env.DBUS_SESSION_BUS_ADDRESS ?? "") !== "")) {
      yield* Effect.ignore(ran({ what: "notify", spawn: { file: sender, args: ["--app-name=Sloperator", title, body], env }, timeout: 10 }));
    }
  });

  const layer = Layer.succeed(Host, Host.of({
    support,
    simulated: false,
    platform: system === "MacOS" ? "macos" : "linux",
    environment: (names: readonly string[]) => Effect.succeed(Object.fromEntries(names.flatMap((name) => {
      const value = environmentNames.includes(name) ? env[name] ?? "" : "";
      return value === "" ? [] : [[name, value] as const];
    }))),
    run,
    install,
    say,
    found,
    request,
    keep: vault.keep,
    recall: vault.recall,
    open,
    write: (file: string, text: string) => write(file, text),
    read: (file: string) => Effect.map(readBytes(file, true), (bytes) => (bytes === undefined ? "" : bytes.toString("utf8"))),
    remove,
    list,
    notify,
    attention: (lines: readonly string[]) => Effect.sync(() => { board.attend(lines); }),
  }));

  return {
    layer,
    located: found,
    stopAll: () => {
      for (const started of everyRunning) started.signal("SIGKILL");
      running.clear();
    },
  };
}
