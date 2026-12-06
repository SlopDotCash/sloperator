import { Channel, invoke } from "@tauri-apps/api/core";
import { Effect, Layer } from "effect";

import { type Answer, type Ask, type Command, Host, HostFailed, type Ran } from "./host.vibe";

export const inTauri: boolean = "__TAURI_INTERNALS__" in globalThis;

const call = <A>(what: string, command: string, args: Record<string, unknown>): Effect.Effect<A, HostFailed> =>
  Effect.tryPromise({
    try: () => invoke<A>(command, args),
    catch: (cause) => new HostFailed({ what, why: cause instanceof Error ? cause.message : String(cause) }),
  });

export const tauriHost: Layer.Layer<Host> = Layer.effect(
  Host,
  Effect.map(
    Effect.promise(() => invoke<string>("host_support")),
    (support) =>
      Host.of({
        support,
        simulated: false,
        run: (command: Command, heard?: (line: string) => void) =>
          call<Ran>(`run ${command.program}`, "host_run", { command, heard: new Channel<string>(heard) }),
        request: (ask: Ask) => call<Answer>(`${ask.method} ${ask.url}`, "host_request", { ask }),
        keep: (name: string, value: string) => call<undefined>(`keep ${name}`, "host_keep", { name, value }),
        recall: (name: string) => call<string>(`recall ${name}`, "host_recall", { name }),
        open: (url: string) => call<undefined>(`open ${url}`, "host_open", { url }),
      }),
  ),
);
