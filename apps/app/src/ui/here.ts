import { Cause, type Effect, Exit, type Fiber, type ManagedRuntime, Option } from "effect";
import { createContext, use, useRef, useState, useSyncExternalStore } from "react";
import { staleAfter } from "../../gen/app__maintainer.ts";
import type { Cli, World as WorldService } from "../engine.vibe";
import type { Host } from "../host.vibe";
import type { Directory, World } from "../world.ts";
import type { Tone } from "./bits.tsx";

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

function alike(one: unknown, other: unknown): boolean {
  if (Object.is(one, other)) return true;
  if (typeof one !== "object" || typeof other !== "object" || one === null || other === null) return false;
  if (Array.isArray(one) !== Array.isArray(other)) return false;
  const ours = Object.entries(one);
  const theirs = new Map(Object.entries(other));
  return ours.length === theirs.size && ours.every(([name, value]) => theirs.has(name) && Object.is(value, theirs.get(name)));
}

export function useDirectory<T>(select: (directory: Directory) => T): T {
  const { world } = useSloperator();
  const last = useRef<{ readonly value: T } | undefined>(undefined);
  return useSyncExternalStore(world.directory.subscribe, () => {
    const next = select(world.directory.get());
    if (last.current && alike(last.current.value, next)) return last.current.value;
    last.current = { value: next };
    return next;
  });
}

interface Failure {
  readonly tag: string;
  readonly why: string;
}

const nothingFailed: Failure = { tag: "", why: "" };
const hostReasons: Record<string, string> = { Missing: "Missing", TimedOut: "TimedOut", Offline: "Offline", Stopped: "" };

function failureOf(cause: Cause.Cause<unknown>): Failure {
  const failure = Option.getOrUndefined(Cause.findErrorOption(cause));
  if (typeof failure !== "object" || failure === null || !("_tag" in failure) || typeof failure._tag !== "string") return Cause.hasInterruptsOnly(cause) ? nothingFailed : { tag: "Unexpected", why: "" };
  const why = "why" in failure && typeof failure.why === "string" ? failure.why : "";
  const reason = failure._tag === "HostFailed" && "reason" in failure && typeof failure.reason === "string" ? hostReasons[failure.reason] : undefined;
  return { tag: reason ?? failure._tag, why };
}

export interface Acting {
  readonly busy: boolean;
  readonly failed: string;
  readonly why: string;
  act<A>(this: void, program: Program<A>): Promise<A | undefined>;
  cancel(this: void): void;
}

export function useAct(): Acting {
  const { engine } = useSloperator();
  const [busy, setBusy] = useState(0);
  const [failed, setFailed] = useState(nothingFailed);
  const [running] = useState(() => new Set<Fiber.Fiber<unknown, unknown>>());
  return {
    busy: busy > 0,
    failed: failed.tag,
    why: failed.why,
    act: async <A,>(program: Program<A>) => {
      setBusy((count) => count + 1);
      const fiber = engine.runFork(program);
      running.add(fiber);
      const exit = await new Promise<Exit.Exit<A, unknown>>((done) => { fiber.addObserver(done); });
      running.delete(fiber);
      setBusy((count) => count - 1);
      setFailed(Exit.isFailure(exit) ? failureOf(exit.cause) : nothingFailed);
      return Exit.isSuccess(exit) ? exit.value : undefined;
    },
    cancel: () => {
      for (const fiber of running) fiber.interruptUnsafe();
    },
  };
}

export const releases = "https://github.com/SlopDotCash/sloperator/releases/latest";

export const installs: Record<Cli, string> = {
  claude: "npm install -g @anthropic-ai/claude-code",
  codex: "npm install -g @openai/codex",
  grok: "curl -fsSL https://x.ai/cli/install.sh | bash",
  gemini: "npm install -g @google/gemini-cli",
  gh: "brew install gh",
  git: "xcode-select --install",
  boat: "curl -fsSL https://boat.dev/install | sh",
};

export const clock = (seconds: number): string => new Date(seconds * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

export function ago(seconds: number): string {
  if (seconds < 90) return `${Math.max(0, seconds)} s ago`;
  return seconds < 5400 ? `${Math.round(seconds / 60)} min ago` : `${Math.round(seconds / 3600)} h ago`;
}

export interface ContributorNow {
  on: boolean;
  held: string;
  at: number;
  now: number;
  current: string;
}

export function contributorShown({ on, held, at, now, current }: ContributorNow): { tone: Tone; said: string } {
  if (!on) return { tone: "Idle", said: "Off" };
  if (held !== "") return { tone: "Warn", said: `Held: ${held}` };
  if (at > 0 && now - at > staleAfter) return { tone: "Bad", said: `Stalled since ${clock(at)}` };
  return current === "" ? { tone: "Ok", said: "Looking for work" } : { tone: "Live", said: `Working on ${current}` };
}
