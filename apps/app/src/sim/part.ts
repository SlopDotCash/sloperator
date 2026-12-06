import type { Answer, Ask, Command, Ran } from "../host.vibe";

export interface Files {
  read(this: void, path: string): string | undefined;
  write(this: void, path: string, text: string): void;
  remove(this: void, path: string): void;
  list(this: void, path: string): string[];
}

export interface Waits {
  readonly waits: true;
  readonly lines: readonly string[];
  readonly ends?: { readonly after: number; readonly ran: Ran };
  readonly said?: (text: string, heard: (line: string) => void) => Ran | undefined;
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

export function sentJson(ask: Ask): unknown {
  try { return JSON.parse(ask.body ?? "null"); } catch { return undefined; }
}

export function filesOver(held: Map<string, string>): Files {
  return {
    read: (path) => held.get(path),
    write: (path, text) => { held.set(path, text); },
    remove: (path) => {
      for (const key of [...held.keys()]) if (key === path || key.startsWith(`${path}/`)) held.delete(key);
    },
    list: (path) => [...new Set([...held.keys()].filter((key) => key.startsWith(`${path}/`)).map((key) => key.slice(path.length + 1).split("/")[0] ?? ""))].sort(),
  };
}
