import { option, ran, waits, type Part, type Waits } from "./part.ts";
import type { Ran } from "../host.vibe";

export interface SimBox {
  id: string;
  name: string;
  type: string;
  state: "running" | "stopping" | "starting" | "stopped";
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
  resumingTakes: number;
  failing: number;
  readonly asked: string[];
  readonly refused: Map<string, string>;
  readonly boxes: Map<string, SimBox>;
}

export function simBoat(): SimBoat {
  return { installed: true, who: "", account: "ada@analytical.engine", full: false, made: 0, person: "signs", pending: undefined, stopTakes: 0, resumingTakes: 0, failing: 0, asked: [], refused: new Map([["xlarge", "needs the $100/month plan or higher"]]), boxes: new Map() };
}

const types = ["small", "default", "large", "xlarge"];
const linkLasts = 15 * 60_000;
const said = (value: unknown, code = 0) => ran(`${JSON.stringify(value)}\n`, code);
const lasting = (args: readonly string[], at: number): number => {
  const ttl = option(args, "--ttl");
  const seconds = ttl === "" ? 7200 : Number(ttl);
  return at + (Number.isFinite(seconds) && seconds > 0 ? seconds : 7200) * 1000;
};
const shown = ({ id, name, type, state }: SimBox) => ({ id, name, type, state });
const refused = (code: string, status: number, error: string): Ran => said({ code, error, event: "error", status }, 1);
const signedOut = refused("unauthorized", 401, "not signed in, or your session expired. run `boat onboard`");
const notFound = refused("not_found", 404, "not found (404). check the sandbox ID with `boat list` (or use `current` if you created one in this shell)");

function settled(box: SimBox, at: number): SimBox {
  if (box.state === "running" && at >= box.until) box.state = "stopped";
  if (box.state === "stopping" && at >= box.stops) box.state = "stopped";
  if (box.state === "starting" && at >= box.stops) box.state = "running";
  return box;
}

function pending(state: SimBoat, at: number): Pending {
  if (state.pending && state.pending.expires > at) return state.pending;
  const code = `BOAT-${String(1000 + (Math.floor(at / 1000) % 9000))}`;
  state.pending = { code, url: `https://boat.dev/login/device?code=${code}`, expires: at + linkLasts };
  return state.pending;
}

function signingIn(state: SimBoat, args: readonly string[], at: number, heard: (line: string) => void): Ran | Waits {
  if (state.who !== "") return said({ status: "signed_in", identifier: state.who });
  const link = pending(state, at);
  const prompt = JSON.stringify({ status: "login_pending", authMethod: "github", url: link.url, userCode: link.code, expiresAt: new Date(link.expires).toISOString(), nextCommand: "boat login --wait", instruction: `Ask the user to open this URL and complete Boat sign-in. When the browser asks for a code, the user types ${link.code}.` });
  if (!args.includes("--wait")) return ran(`${prompt}\n`);
  if (state.person === "away") return waits([prompt], { ends: { after: link.expires - at, ran: said({ error: "sign-in link expired: run boat login --new" }, 1) } });
  heard(prompt);
  state.who = state.account;
  state.pending = undefined;
  const done = JSON.stringify({ status: "signed_in", identifier: state.who });
  heard(done);
  return ran(`${done}\n`);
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
    run: (command, at, heard) => {
      if (command.program !== "boat" || !state.installed) return undefined;
      const [verb, ...rest] = command.args;
      if (verb === "--version") return ran("boat 0.9.0\n");
      state.asked.push(verb ?? "");
      for (const box of state.boxes.values()) settled(box, at);
      if (state.failing > 0 && verb !== "login" && verb !== "status") {
        state.failing -= 1;
        return said({ error: "could not reach the Boat API: try again" }, 1);
      }
      if (verb === "status") return said({ account: { identifier: state.who === "" ? null : state.who, signedIn: state.who !== "" }, api: { healthy: true, status: "healthy" } });
      if (verb === "login") return signingIn(state, rest, at, heard);
      if (verb === "logout") {
        state.who = "";
        return ran();
      }
      if (state.who === "") return verb === "ssh" || verb === "push" ? said({ error: "not logged in; run boat onboard first", event: "error" }, 1) : signedOut;
      if (verb === "limits") return said({ canStart: !state.full, machineTypes: types.map((type) => ({ type, available: !state.refused.has(type), reason: state.refused.get(type) ?? null })) });
      if (verb === "list") return said({ pageInfo: { hasMore: false, limit: 200, nextCursor: null }, sandboxes: [...state.boxes.values()].map(shown) });
      if (verb === "new") {
        const type = option(rest, "--type") || "default";
        if (state.full) return said({ error: "no_ready_machine: no machine of this type is free" }, 1);
        if (state.refused.has(type)) return said({ error: `${type} ${state.refused.get(type) ?? ""}` }, 1);
        state.made += 1;
        const id = `sbx_${String(state.made).padStart(4, "0")}`;
        state.boxes.set(id, { id, name: option(rest, "--name"), type, state: "running", until: lasting(rest, at), stops: 0, ran: [] });
        return ran(`${JSON.stringify({ event: "created", id })}\n${JSON.stringify({ event: "ready", id })}\n`);
      }
      const box = state.boxes.get(rest[0] ?? "");
      if (!box) return notFound;
      switch (verb) {
        case "info": return said({ sandbox: shown(box) });
        case "resume": {
          if (box.state === "stopping" || box.state === "starting") return said({ error: `sandbox is ${box.state}: try again when it has settled` }, 1);
          const nextType = rest.includes("--type") ? option(rest, "--type") : box.type;
          if (state.full) return said({ error: "no_ready_machine: no machine of this type is free" }, 1);
          if (state.refused.has(nextType)) return said({ error: `${nextType} ${state.refused.get(nextType) ?? ""}` }, 1);
          if (state.resumingTakes > 0) {
            box.state = "starting";
            box.stops = at + state.resumingTakes;
            box.until = lasting(rest, at + state.resumingTakes);
            box.type = nextType;
            return said({ error: "sandbox is starting: wait for it to become ready" }, 1);
          }
          box.state = "running";
          box.until = lasting(rest, at);
          box.type = nextType;
          return said({ event: "ready", id: box.id });
        }
        case "stop": return stopping(state, box, at);
        case "delete":
          state.boxes.delete(box.id);
          return ran();
        case "extend":
          if (box.state !== "running") return said({ error: "sandbox is not running" }, 1);
          box.until = lasting(rest, at);
          return ran();
        case "push": return box.state === "running" ? ran() : ran("", 1, "sandbox is not running");
        case "ssh": {
          if (box.state !== "running") return ran("", 255, "ssh: connect to host: Connection refused");
          const sep = rest.indexOf("--");
          box.ran.push((sep >= 0 ? rest.slice(sep + 1) : rest.slice(1)).join(" "));
          return ran();
        }
        default: return ran("", 2, `unrecognized subcommand '${verb ?? ""}'`);
      }
    },
  };
}
