// spec/tui/index.md, "One terminal works a data folder at a time"
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, linkSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { type System, mayHold } from "../gen/tui.ts";

export function systemOf(platform: string): System | undefined {
  if (platform === "darwin") return "MacOS";
  if (platform === "linux") return "Linux";
  return undefined;
}

export function dataFolder(system: System, env: Readonly<Record<string, string | undefined>>, home: string = homedir()): string {
  const named = env.SLOPERATOR_HOME?.trim() ?? "";
  if (named !== "") return path.resolve(named);
  if (system === "MacOS") return path.join(home, "Library", "Application Support", "Sloperator Terminal");
  const xdg = env.XDG_DATA_HOME?.trim() ?? "";
  return path.join(xdg !== "" && path.isAbsolute(xdg) ? xdg : path.join(home, ".local", "share"), "sloperator");
}

export function privateFolder(folder: string): string {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  chmodSync(folder, 0o700);
  return folder;
}

export function startedAt(pid: number): string {
  try {
    if (process.platform === "linux") {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] ?? "";
    }
    const said = spawnSync("/bin/ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8" });
    return said.status === 0 ? said.stdout.trim() : "";
  } catch {
    return "";
  }
}

function stillRuns(holder: number, started: string): boolean {
  if (holder <= 0) return false;
  try {
    process.kill(holder, 0);
  } catch {
    return false;
  }
  return started !== "" && startedAt(holder) === started;
}

interface Lock {
  readonly holder: number;
  readonly started: string;
  readonly text: string;
}

function lockIn(file: string): Lock | undefined {
  try {
    const text = readFileSync(file, "utf8");
    const [pid = "", ...rest] = text.trim().split(" ");
    const holder = Number.parseInt(pid, 10);
    return { holder: Number.isSafeInteger(holder) && holder > 0 ? holder : 0, started: rest.join(" "), text };
  } catch {
    return undefined;
  }
}

export type Held = { readonly held: true; readonly release: () => void } | { readonly held: false; readonly holder: number };

export function holdFolder(folder: string, me: number = process.pid): Held {
  const file = path.join(folder, "terminal.lock");
  const mine = `${me} ${startedAt(me)}\n`;
  for (let tries = 0; tries < 5; tries += 1) {
    const draft = path.join(folder, `.terminal.lock.${me}.${tries}`);
    writeFileSync(draft, mine, { mode: 0o600 });
    try {
      linkSync(draft, file);
      return { held: true, release: () => { if (lockIn(file)?.text === mine) rmSync(file, { force: true }); } };
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    } finally {
      rmSync(draft, { force: true });
    }
    const found = lockIn(file);
    if (found === undefined) continue;
    if (!mayHold(found.holder, stillRuns(found.holder, found.started), me)) return { held: false, holder: found.holder };
    const taking = path.join(folder, `.terminal.lock.taking.${createHash("sha256").update(found.text).digest("hex").slice(0, 16)}`);
    try {
      mkdirSync(taking, { mode: 0o700 });
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
      const claimed = statSync(taking, { throwIfNoEntry: false });
      if (claimed !== undefined && Date.now() - claimed.mtimeMs < 30_000) return { held: false, holder: found.holder };
      if (claimed !== undefined) rmSync(taking, { recursive: true, force: true });
      continue;
    }
    try {
      if (lockIn(file)?.text === found.text) rmSync(file, { force: true });
    } finally {
      rmSync(taking, { recursive: true, force: true });
    }
  }
  return { held: false, holder: lockIn(file)?.holder ?? 0 };
}
