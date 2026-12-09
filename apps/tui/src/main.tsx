// spec/tui/index.md, "Quitting stops the loops, keeps what was stored, and gives the terminal back"
import { realpathSync } from "node:fs";
import path from "node:path";
import { Effect, Layer, ManagedRuntime } from "effect";
import { render } from "ink";
import { Engine, Here, type Host, type World, appVersion, memoryStorage, runLoops, simulatedHost, simulation, worldOver } from "@repo/app";
import { machine } from "../gen/tui.effect.vibe";
import { board } from "./board.ts";
import { locate, nodeHost, widened } from "./host.node.ts";
import { chooseVault } from "./keeper.ts";
import { dataFolder, holdFolder, privateFolder, systemOf } from "./places.ts";
import { folderStorage } from "./storage.ts";
import { Terminal } from "./ui/Terminal.tsx";

const usage = `Sloperator ${appVersion}: keeps your repositories reviewed and merged, and contributes to funded slop.cash projects, from a terminal.

Usage: sloperator [--demo]

  --demo      run on the simulation: signs in to nothing, runs nothing, stores nothing
  --version   print the version
  --help      print this

Data: ~/Library/Application Support/Sloperator Terminal (macOS), $XDG_DATA_HOME/sloperator or
~/.local/share/sloperator (Linux), or the folder SLOPERATOR_HOME names.
`;

const say = (text: string) => { process.stdout.write(text); };
const complain = (text: string) => {
  process.stderr.write(text);
  process.exitCode = 1;
};

async function main(argv: readonly string[]): Promise<void> {
  if (argv.includes("--help") || argv.includes("-h")) return say(usage);
  if (argv.includes("--version") || argv.includes("-v")) return say(`${appVersion}\n`);
  const unknown = argv.find((arg) => arg !== "--demo");
  if (unknown !== undefined) return complain(`sloperator: unknown option ${unknown}\n\n${usage}`);
  const system = systemOf(process.platform);
  if (!system) return complain(`sloperator runs on macOS and Linux, not ${process.platform}\n`);
  if (!process.stdin.isTTY || !process.stdout.isTTY) return complain("sloperator needs an interactive terminal\n");
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  const demo = argv.includes("--demo");
  const pinned = board();
  let release = () => undefined as void;
  let stopAll = () => undefined as void;
  let support = "";
  let world: World;
  let host: Layer.Layer<Host>;
  if (demo) {
    world = worldOver(memoryStorage());
    host = simulatedHost(simulation(), 300);
  } else {
    support = realpathSync(privateFolder(dataFolder(system, env)));
    const held = holdFolder(support);
    if (!held.held) return complain(`Another Sloperator (process ${held.holder}) is already working ${support}.\nQuit it first, or set SLOPERATOR_HOME to use another folder.\n`);
    release = held.release;
    const choice = await Effect.runPromise(chooseVault(system, support, (program) => locate(program, widened(env.PATH ?? "")), env));
    pinned.kept(choice.status, choice.warning);
    world = worldOver(folderStorage(path.join(support, "state")));
    const made = nodeHost({ system, support, vault: choice.vault, board: pinned, env });
    host = made.layer;
    stopAll = made.stopAll;
  }
  const engine = ManagedRuntime.make(Layer.mergeAll(Layer.succeed(Engine.World, world), host));
  const terminal = ManagedRuntime.make(machine());
  const loops = engine.runFork(runLoops());
  const flushing = engine.runFork(Effect.forever(Effect.andThen(Effect.sleep("30 seconds"), Effect.sync(() => { world.directory.flush(); }))));
  const shown = world;
  process.stdout.write("\u001b[?1049h\u001b[H");
  let quitting: Promise<void> | undefined;
  const quit = () => {
    quitting ??= (async () => {
      app.unmount();
      loops.interruptUnsafe();
      flushing.interruptUnsafe();
      await Promise.race([engine.dispose(), Effect.runPromise(Effect.sleep("5 seconds"))]).catch(() => undefined);
      stopAll();
      shown.directory.flush();
      await terminal.dispose().catch(() => undefined);
      release();
      process.exit(0);
    })();
  };
  const app = render(
    <Here value={{ world, engine, simulated: demo }}>
      <Terminal cell={terminal} board={pinned} support={support} onQuit={quit} />
    </Here>,
    { exitOnCtrlC: false, patchConsole: false, interactive: true },
  );
  process.once("SIGINT", quit);
  process.once("SIGTERM", quit);
  process.once("SIGHUP", quit);
  process.once("exit", () => {
    stopAll();
    release();
    process.stdout.write("\u001b[?1049l");
  });
}

await main(process.argv.slice(2));
