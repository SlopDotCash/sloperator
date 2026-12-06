import { ran, type Part } from "./part.ts";

export interface SimBox {
  id: string;
  name: string;
  type: string;
  state: "running" | "stopped";
  ran: string[];
}

export interface SimBoat {
  installed: boolean;
  who: string;
  account: string;
  full: boolean;
  made: number;
  readonly refused: Map<string, string>;
  readonly boxes: Map<string, SimBox>;
}

export function simBoat(): SimBoat {
  return { installed: true, who: "", account: "ada@analytical.engine", full: false, made: 0, refused: new Map([["xlarge", "needs the $100/month plan or higher"]]), boxes: new Map() };
}

const types = ["small", "default", "large", "xlarge"];
const said = (value: unknown, code = 0) => ran(`${JSON.stringify(value)}\n`, code);
const option = (args: readonly string[], name: string): string => args[args.indexOf(name) + 1] ?? "";

export function boat(state: SimBoat): Part {
  return {
    run: (command) => {
      if (command.program !== "boat" || !state.installed) return undefined;
      const [verb, ...rest] = command.args;
      if (verb === "status") return said({ account: { identifier: state.who, signedIn: state.who !== "" }, api: { healthy: true } });
      if (verb === "login") {
        state.who = state.account;
        return ran(`Signed in as ${state.who}\n`);
      }
      if (verb === "logout") {
        state.who = "";
        return ran();
      }
      if (state.who === "") return ran(`${JSON.stringify({ error: "not signed in: run boat login" })}\n`, 1, "not signed in: run boat login");
      if (verb === "limits") return said({ canStart: !state.full, machineTypes: types.map((type) => ({ type, available: !state.refused.has(type), reason: state.refused.get(type) ?? null })) });
      if (verb === "list") return said([...state.boxes.values()].map(({ id, name, type, state: phase }) => ({ id, name, type, state: phase })));
      if (verb === "new") {
        const type = option(rest, "--type");
        if (state.full) return said({ error: "no_ready_machine: no machine of this type is free" }, 1);
        if (state.refused.has(type)) return said({ error: `${type} ${state.refused.get(type) ?? ""}` }, 1);
        state.made += 1;
        const id = `sbx_${String(state.made).padStart(4, "0")}`;
        state.boxes.set(id, { id, name: option(rest, "--name"), type, state: "running", ran: [] });
        return ran(`${JSON.stringify({ event: "created", id })}\n${JSON.stringify({ event: "ready", id })}\n`);
      }
      const box = state.boxes.get(rest[0] ?? "");
      if (!box) return said({ error: "sandbox not found" }, 1);
      switch (verb) {
        case "info": return said({ id: box.id, name: box.name, type: box.type, state: box.state });
        case "resume":
          if (state.full) return said({ error: "no_ready_machine: no machine of this type is free" }, 1);
          box.state = "running";
          box.type = rest.includes("--type") ? option(rest, "--type") : box.type;
          return said({ event: "ready", id: box.id });
        case "stop":
          box.state = "stopped";
          return ran();
        case "delete":
          state.boxes.delete(box.id);
          return ran();
        case "extend": return ran();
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
