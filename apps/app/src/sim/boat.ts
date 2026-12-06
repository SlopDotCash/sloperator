import { ran, waits, type Part, type Waits } from "./part.ts";
import type { Ran } from "../host.vibe";

export interface SimBox {
  id: string;
  name: string;
  type: string;
  state: "running" | "stopping" | "stopped";
  until: number;
  stops: number;
  ran: string[];
}

export interface Pending {
  code: string;
  url: string;
  expires: number;
}

export interface SimBoat {
  installed: boolean;
  who: string;
  account: string;
  full: boolean;
  made: number;
  person: "signs" | "away";
  pending: Pending | undefined;
  stopTakes: number;
  failing: number;
  readonly asked: string[];
  readonly refused: Map<string, string>;
  readonly boxes: Map<string, SimBox>;
}

export function simBoat(): SimBoat {
  return { installed: true, who: "", account: "ada@analytical.engine", full: false, made: 0, person: "signs", pending: undefined, stopTakes: 0, failing: 0, asked: [], refused: new Map([["xlarge", "needs the $100/month plan or higher"]]), boxes: new Map() };
}

const types = ["small", "default", "large", "xlarge"];
const linkLasts = 15 * 60_000;
const said = (value: unknown, code = 0) => ran(`${JSON.stringify(value)}\n`, code);
const option = (args: readonly string[], name: string): string => args[args.indexOf(name) + 1] ?? "";
const lasting = (args: readonly string[], at: number): number => at + Number(option(args, "--ttl") || "7200") * 1000;
const shown = ({ id, name, type, state }: SimBox) => ({ id, name, type, state });

function settled(box: SimBox, at: number): SimBox {
  if (box.state === "running" && at >= box.until) box.state = "stopped";
  if (box.state === "stopping" && at >= box.stops) box.state = "stopped";
  return box;
}

function pending(state: SimBoat, at: number): Pending {
  if (state.pending && state.pending.expires > at) return state.pending;
  const code = `BOAT-${String(1000 + (Math.floor(at / 1000) % 9000))}`;
  state.pending = { code, url: `https://boat.dev/login/device?code=${code}`, expires: at + linkLasts };
  return state.pending;
}

function signingIn(state: SimBoat, args: readonly string[], at: number): Ran | Waits {
  if (state.who !== "") return said({ status: "signed_in", identifier: state.who });
  const link = pending(state, at);
  if (!args.includes("--wait")) {
    return said({ status: "login_pending", authMethod: "github", url: link.url, userCode: link.code, expiresAt: new Date(link.expires).toISOString(), nextCommand: "boat login --wait", instruction: `Ask the user to open this URL and complete Boat sign-in. When the browser asks for a code, the user types ${link.code}.` });
  }
  if (state.person === "away") return waits([], { ends: { after: link.expires - at, ran: said({ error: "sign-in link expired: run boat login --new" }, 1) } });
  state.who = state.account;
  state.pending = undefined;
  return said({ status: "signed_in", identifier: state.who });
}

function stopping(state: SimBoat, box: SimBox, at: number): Ran | Waits {
  if (box.state === "stopped") return ran();
  if (state.stopTakes <= 0) {
    box.state = "stopped";
    return ran();
  }
  box.state = "stopping";
  box.stops = at + state.stopTakes;
  return waits([], { ends: { after: state.stopTakes, ran: ran() } });
}

export function boat(state: SimBoat): Part {
  return {
    run: (command, at) => {
      if (command.program !== "boat" || !state.installed) return undefined;
      const [verb, ...rest] = command.args;
      state.asked.push(verb ?? "");
      for (const box of state.boxes.values()) settled(box, at);
      if (verb === "--version") return ran("boat 0.9.0\n");
      if (state.failing > 0 && verb !== "login" && verb !== "status") {
        state.failing -= 1;
        return said({ error: "could not reach the Boat API: try again" }, 1);
      }
      if (verb === "status") return said({ account: { identifier: state.who, signedIn: state.who !== "" }, api: { healthy: true } });
      if (verb === "login") return signingIn(state, rest, at);
      if (verb === "logout") {
        state.who = "";
        return ran();
      }
      if (state.who === "") return ran(`${JSON.stringify({ error: "not signed in: run boat login" })}\n`, 1, "not signed in: run boat login");
      if (verb === "limits") return said({ canStart: !state.full, machineTypes: types.map((type) => ({ type, available: !state.refused.has(type), reason: state.refused.get(type) ?? null })) });
      if (verb === "list") return said({ pageInfo: { hasMore: false, limit: 200, nextCursor: null }, sandboxes: [...state.boxes.values()].map(shown) });
      if (verb === "new") {
        const type = option(rest, "--type");
        if (state.full) return said({ error: "no_ready_machine: no machine of this type is free" }, 1);
        if (state.refused.has(type)) return said({ error: `${type} ${state.refused.get(type) ?? ""}` }, 1);
        state.made += 1;
        const id = `sbx_${String(state.made).padStart(4, "0")}`;
        state.boxes.set(id, { id, name: option(rest, "--name"), type, state: "running", until: lasting(rest, at), stops: 0, ran: [] });
        return ran(`${JSON.stringify({ event: "created", id })}\n${JSON.stringify({ event: "ready", id })}\n`);
      }
      const box = state.boxes.get(rest[0] ?? "");
      if (!box) return said({ error: "sandbox not found" }, 1);
      switch (verb) {
        case "info": return said(shown(box));
        case "resume":
          if (box.state === "stopping") return said({ error: "sandbox is stopping: try again when it has stopped" }, 1);
          if (state.full) return said({ error: "no_ready_machine: no machine of this type is free" }, 1);
          box.state = "running";
          box.until = lasting(rest, at);
          box.type = rest.includes("--type") ? option(rest, "--type") : box.type;
          return said({ event: "ready", id: box.id });
        case "stop": return stopping(state, box, at);
        case "delete":
          state.boxes.delete(box.id);
          return ran();
        case "extend":
          if (box.state !== "running") return said({ error: "sandbox is not running" }, 1);
          box.until = lasting(rest, at);
          return ran();
        case "push": return box.state === "running" ? ran() : ran("", 1, "sandbox is not running");
        case "ssh":
          if (box.state !== "running") return ran("", 255, "ssh: connect to host: Connection refused");
          box.ran.push(rest.slice(rest.indexOf("--") + 1).join(" "));
          return ran();
        default: return ran("", 2, `unrecognized subcommand '${verb ?? ""}'`);
      }
    },
  };
}
