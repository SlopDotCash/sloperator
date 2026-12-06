import { Context, type Fiber, Layer, ManagedRuntime } from "effect";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import * as Engine from "./engine.vibe";
import * as SimulatedHost from "./host.sim.vibe";
import * as TauriHost from "./host.tauri.ts";
import * as Loop from "./loop.vibe";
import "./main.css";
import { simulation } from "./sim/index.ts";
import { App } from "./ui/App.tsx";
import { Here, type Sloperator } from "./ui/here.ts";
import { worldOver } from "./world.ts";

interface Wiring {
  readonly engine: typeof Engine;
  readonly simulated: typeof SimulatedHost;
  readonly tauri: typeof TauriHost;
  readonly loop: typeof Loop;
}

type Saved = { readonly [Part in keyof Wiring]: Readonly<Record<string, unknown>> };

const isWiring = (saved: Saved): saved is Wiring =>
  Context.isKey(saved.engine.World) && typeof saved.simulated.simulatedHost === "function" && Layer.isLayer(saved.tauri.tauriHost) && typeof saved.tauri.inTauri === "boolean" && typeof saved.loop.run === "function";

const world = worldOver(localStorage);
const sim = simulation();
const root = createRoot(document.getElementById("root")!);
let wiring: Wiring = { engine: Engine, simulated: SimulatedHost, tauri: TauriHost, loop: Loop };
let running: { readonly here: Sloperator; readonly loop: Fiber.Fiber<unknown, unknown> } | undefined;

function wire(next: Wiring) {
  const { engine, simulated, tauri, loop } = next;
  const host = tauri.inTauri ? tauri.tauriHost : simulated.simulatedHost(sim, 300);
  const here: Sloperator = { world, simulated: !tauri.inTauri, engine: ManagedRuntime.make(Layer.mergeAll(Layer.succeed(engine.World, world), host)) };
  const previous = running;
  previous?.loop.interruptUnsafe();
  wiring = next;
  running = { here, loop: here.engine.runFork(loop.run()) };
  root.render(<StrictMode><Here value={here}><App /></Here></StrictMode>);
  return previous?.here.engine.dispose();
}

void wire(wiring);
addEventListener("pagehide", () => { world.directory.flush(); });

import.meta.hot?.accept(["./engine.vibe", "./host.sim.vibe", "./host.tauri.ts", "./loop.vibe"], ([engine, simulated, tauri, loop]) => {
  const saved = { engine: engine ?? wiring.engine, simulated: simulated ?? wiring.simulated, tauri: tauri ?? wiring.tauri, loop: loop ?? wiring.loop };
  if (!isWiring(saved)) return import.meta.hot?.invalidate("engine.vibe, host.sim.vibe, host.tauri.ts or loop.vibe no longer exports what main.tsx wires");
  return void wire(saved);
});
