import { Layer, ManagedRuntime } from "effect";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { World } from "./engine.vibe";
import { simulatedHost } from "./host.sim.vibe";
import "./main.css";
import { simulation } from "./sim/index.ts";
import { App } from "./ui/App.tsx";
import { Here, type Sloperator } from "./ui/here.ts";
import { worldOver } from "./world.ts";

const world = worldOver(localStorage);
const here: Sloperator = { world, engine: ManagedRuntime.make(Layer.mergeAll(Layer.succeed(World, world), simulatedHost(simulation(), 300))) };

createRoot(document.getElementById("root")!).render(<StrictMode><Here value={here}><App /></Here></StrictMode>);
