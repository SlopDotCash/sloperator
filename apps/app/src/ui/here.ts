import { Cause, type Effect, Exit, type ManagedRuntime, Option } from "effect";
import { createContext, use, useState, useSyncExternalStore } from "react";
import type { World as WorldService } from "../engine.vibe";
import type { Host } from "../host.vibe";
import type { Directory, World } from "../world.ts";

export interface Sloperator {
  readonly world: World;
  readonly engine: ManagedRuntime.ManagedRuntime<WorldService | Host, unknown>;
  readonly simulated: boolean;
}

export type Program<A = unknown> = Effect.Effect<A, unknown, WorldService | Host>;

export const Here = createContext<Sloperator | undefined>(undefined);

export function useSloperator(): Sloperator {
  const here = use(Here);
  if (!here) throw new Error("Sloperator is shown outside its provider");
  return here;
}

export function useDirectory<T>(select: (directory: Directory) => T): T {
  const { world } = useSloperator();
  return useSyncExternalStore(world.directory.subscribe, () => select(world.directory.get()));
}

function tagOf(cause: Cause.Cause<unknown>): string {
  const failure = Option.getOrUndefined(Cause.findErrorOption(cause));
  return typeof failure === "object" && failure !== null && "_tag" in failure && typeof failure._tag === "string" ? failure._tag : "Unexpected";
}

export interface Acting {
  readonly busy: boolean;
  readonly failed: string;
  act<A>(this: void, program: Program<A>): Promise<A | undefined>;
}

export function useAct(): Acting {
  const { engine } = useSloperator();
  const [busy, setBusy] = useState(0);
  const [failed, setFailed] = useState("");
  return {
    busy: busy > 0,
    failed,
    act: async (program) => {
      setBusy((running) => running + 1);
      const exit = await engine.runPromiseExit(program);
      setBusy((running) => running - 1);
      setFailed(Exit.isFailure(exit) ? tagOf(exit.cause) : "");
      return Exit.isSuccess(exit) ? exit.value : undefined;
    },
  };
}
