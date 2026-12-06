import type { Answer, Ask, Command, Ran } from "../host.vibe";

export interface Part {
  readonly run?: (command: Command, at: number, heard: (line: string) => void) => Ran | undefined;
  readonly request?: (ask: Ask, at: number) => Answer | undefined;
}

export const ran = (out = "", code = 0, err = ""): Ran => ({ code, out, err });
export const answered = (value: unknown, status = 200): Answer => ({ status, body: JSON.stringify(value) });
export const sentForm = (ask: Ask): URLSearchParams => new URLSearchParams(ask.body ?? "");
export const bearer = (ask: Ask): string => (ask.headers?.authorization ?? "").replace(/^Bearer /, "");

export function sentJson(ask: Ask): unknown {
  try { return JSON.parse(ask.body ?? "null"); } catch { return undefined; }
}
