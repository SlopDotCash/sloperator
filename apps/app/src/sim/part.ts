import type { Answer, Ask, Command, Ran } from "../host.vibe";

export interface Files {
  read(this: void, path: string): string | undefined;
  write(this: void, path: string, text: string): void;
  remove(this: void, path: string): void;
  list(this: void, path: string): string[];
}

export interface SimUser {
  readonly env: Readonly<Record<string, string>>;
  readonly files: Set<string>;
  platform: string;
  keyring: boolean;
}

export interface Waits {
  readonly waits: true;
  readonly lines: readonly string[];
  readonly ends?: { readonly after: number; readonly ran: Ran };
  readonly said?: (text: string, heard: (line: string) => void) => Ran | undefined;
  readonly finished?: () => void;
  readonly stopped?: () => void;
}

export interface Part {
  readonly run?: (command: Command, at: number, heard: (line: string) => void, files: Files) => Ran | Waits | undefined;
  readonly request?: (ask: Ask, at: number, files: Files) => Answer | undefined;
}

export const ran = (out = "", code = 0, err = ""): Ran => ({ code, out, err });
export const waits = (lines: readonly string[] = [], more: Omit<Waits, "waits" | "lines"> = {}): Waits => ({ waits: true, lines, ...more });
export const answered = (value: unknown, status = 200, headers: Readonly<Record<string, string>> = {}): Answer => ({ status, body: JSON.stringify(value), headers });
export const sentForm = (ask: Ask): URLSearchParams => new URLSearchParams(ask.body ?? "");
export const bearer = (ask: Ask): string => (ask.headers?.authorization ?? "").replace(/^Bearer /, "");
export const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function option(args: readonly string[], name: string): string {
  const index = args.indexOf(name);
  return index < 0 ? "" : (args[index + 1] ?? "");
}

export function sentJson(ask: Ask): unknown {
  try { return JSON.parse(ask.body ?? "null"); } catch { return undefined; }
}

const trimmed = (path: string): string => (path.length > 1 ? path.replace(/\/+$/, "") : path);

export function filesOver(held: Map<string, string>): Files {
  return {
    read: (path) => held.get(trimmed(path)),
    write: (path, text) => { held.set(trimmed(path), text); },
    remove: (path) => {
      const base = trimmed(path);
      for (const key of [...held.keys()]) if (key === base || key.startsWith(`${base}/`)) held.delete(key);
    },
    list: (path) => {
      const base = trimmed(path);
      return [...new Set([...held.keys()].filter((key) => key.startsWith(`${base}/`)).map((key) => key.slice(base.length + 1).split("/")[0] ?? ""))].sort();
    },
  };
}
