import { Context, type Fiber, Layer, ManagedRuntime } from "effect";
import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import * as Engine from "./engine.vibe";
import * as SimulatedHost from "./host.sim.vibe";
import * as TauriHost from "./host.tauri.ts";
import * as Loop from "./loop.vibe";
import { desktopStorage } from "./desktop-storage.ts";
import { memoryStorage } from "./sim/storage.ts";
import { simulation } from "./sim/index.ts";
import { Here, type Sloperator } from "./ui/here.ts";
import { App } from "./ui/App.tsx";
import { appended, worldOver } from "./world.ts";

interface Wiring {
  readonly engine: typeof Engine;
  readonly simulated: typeof SimulatedHost;
  readonly tauri: typeof TauriHost;
  readonly loop: typeof Loop;
}

type Saved = { readonly [Part in keyof Wiring]: Readonly<Record<string, unknown>> };

const isWiring = (saved: Saved): saved is Wiring =>
  Context.isKey(saved.engine.World) && typeof saved.simulated.simulatedHost === "function" && Layer.isLayer(saved.tauri.tauriHost) && typeof saved.tauri.inTauri === "boolean" && typeof saved.loop.run === "function";

const isRoot = (value: unknown): value is Root =>
  typeof value === "object" && value !== null && "render" in value && typeof value.render === "function" && "unmount" in value && typeof value.unmount === "function";

const hotData: unknown = import.meta.hot?.data;
const savedRoot: unknown = typeof hotData === "object" && hotData !== null && "root" in hotData ? hotData.root : undefined;
const mount = document.getElementById("root");
if (!mount) throw new Error("Missing #root element");
function unsaved(): void {
  world.directory.edit((directory) => appended(directory, "app", { at: directory.at, text: "Could not save changes on this device. Sloperator will retry while it is open.", tone: "Bad" }));
}
const desktop = TauriHost.inTauri ? await desktopStorage(localStorage, unsaved).catch((error: unknown) => {
  mount.setAttribute("role", "alert");
  mount.textContent = "Sloperator could not open local storage. No jobs were started. Check disk space and restart Sloperator.";
  throw error;
}) : undefined;
const storage = desktop ?? memoryStorage();
if (import.meta.env.MODE === "test" && !TauriHost.inTauri) {
  Object.defineProperty(window, "sloperatorRead", { configurable: true, value: (key: string) => storage.getItem(key) });
}
const world = worldOver(storage);
let sim: ReturnType<typeof simulation> | undefined;
const root: Root = isRoot(savedRoot) ? savedRoot : createRoot(mount);
let wiring: Wiring = { engine: Engine, simulated: SimulatedHost, tauri: TauriHost, loop: Loop };
let running: { readonly here: Sloperator; readonly loop: Fiber.Fiber<unknown, unknown> } | undefined;
let generation = 0;

async function wire(next: Wiring): Promise<void> {
  const token = ++generation;
  const previous = running;
  running = undefined;
  previous?.loop.interruptUnsafe();
  if (previous) await previous.here.engine.dispose().catch(() => undefined);
  if (token !== generation) return;
  const { engine, simulated, tauri, loop } = next;
  const host = tauri.inTauri ? tauri.tauriHost : simulated.simulatedHost((sim ??= simulation()), 300);
  const here: Sloperator = { world, simulated: !tauri.inTauri, engine: ManagedRuntime.make(Layer.mergeAll(Layer.succeed(engine.World, world), host)) };
  wiring = next;
  running = { here, loop: here.engine.runFork(loop.run()) };
  root.render(<StrictMode><Here value={here}><App demo={here.simulated} /></Here></StrictMode>);
}

const flush = () => { world.directory.flush(); };
async function quit(): Promise<void> {
  generation += 1;
  running?.loop.interruptUnsafe();
  await running?.here.engine.dispose().catch(() => undefined);
  flush();
  await desktop?.drain().catch(() => desktop.drain());
  await TauriHost.quitReady();
}
const unsubscribe = desktop && TauriHost.onQuit(() => { void quit().catch(() => undefined); });
addEventListener("pagehide", flush);
void wire(wiring);

import.meta.hot?.dispose((data: Record<string, unknown>) => {
  generation += 1;
  unsubscribe?.();
  removeEventListener("pagehide", flush);
  flush();
  if (desktop) void desktop.drain().then(desktop.close, unsaved);
  data.root = root;
  const previous = running;
  running = undefined;
  previous?.loop.interruptUnsafe();
  void previous?.here.engine.dispose().catch(() => undefined);
});

import.meta.hot?.accept(["./engine.vibe", "./host.sim.vibe", "./host.tauri.ts", "./loop.vibe"], ([engine, simulated, tauri, loop]) => {
  const saved = { engine: engine ?? wiring.engine, simulated: simulated ?? wiring.simulated, tauri: tauri ?? wiring.tauri, loop: loop ?? wiring.loop };
  if (!isWiring(saved)) return import.meta.hot?.invalidate("engine.vibe, host.sim.vibe, host.tauri.ts or loop.vibe no longer exports what main.tsx wires");
  return void wire(saved);
});
