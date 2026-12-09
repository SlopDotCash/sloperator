import { EventEmitter } from "node:events";
import { stripVTControlCharacters } from "node:util";
import { Effect, Layer, ManagedRuntime } from "effect";
import { TestClock } from "effect/testing";
import { render } from "ink";
import type { ReactNode } from "react";
import { expect, vi } from "vitest";
import { Engine, Here, type Sim, memoryStorage, runLoops, simulatedHost, simulation, worldOver } from "@repo/app";
import { machine } from "../gen/tui.effect.vibe";
import { board } from "../src/board.ts";
import { Terminal } from "../src/ui/Terminal.tsx";

class Screen extends EventEmitter {
  readonly isTTY = true;
  columns = 160;
  rows = 48;
  last = "";
  write = (frame: string): boolean => {
    if (stripVTControlCharacters(frame) !== "") this.last = frame;
    return true;
  };
}

class Keyboard extends EventEmitter {
  readonly isTTY = true;
  private held: string | null = null;
  write = (data: string): void => {
    this.held = data;
    this.emit("readable");
    this.emit("data", data);
  };
  read = (): string | null => {
    const data = this.held;
    this.held = null;
    return data;
  };
  setEncoding(): void { return undefined; }
  setRawMode(): void { return undefined; }
  resume(): void { return undefined; }
  pause(): void { return undefined; }
  ref(): void { return undefined; }
  unref(): void { return undefined; }
}

export const keys = {
  up: "\u001b[A",
  down: "\u001b[B",
  enter: "\r",
  esc: "\u001b",
  tab: "\t",
  backspace: "\u007f",
  ctrlC: "\u0003",
  home: "\u001b[H",
} as const;

const plain = (frame: string): string => stripVTControlCharacters(frame);

export function shown(node: ReactNode) {
  const screen = new Screen();
  const keyboard = new Keyboard();
  const instance = render(<>{node}</>, { stdout: screen as unknown as NodeJS.WriteStream, stdin: keyboard as unknown as NodeJS.ReadStream, stderr: new Screen() as unknown as NodeJS.WriteStream, debug: true, exitOnCtrlC: false, patchConsole: false });
  return {
    frame: () => plain(screen.last),
    press: async (key: string) => {
      keyboard.write(key);
      await Effect.runPromise(Effect.sleep("60 millis"));
    },
    close: () => { instance.unmount(); },
  };
}

export function opened(prepare?: (sim: Sim) => void) {
  const sim = simulation();
  prepare?.(sim);
  const world = worldOver(memoryStorage());
  const engine = ManagedRuntime.make(Layer.mergeAll(Layer.succeed(Engine.World, world), simulatedHost(sim, 0), TestClock.layer()));
  const cell = ManagedRuntime.make(machine());
  const pins = board();
  const screen = new Screen();
  const errors = new Screen();
  const keyboard = new Keyboard();
  let quits = 0;
  const instance = render(
    <Here value={{ world, engine, simulated: true }}>
      <Terminal cell={cell} board={pins} support="" onQuit={() => { quits += 1; }} />
    </Here>,
    { stdout: screen as unknown as NodeJS.WriteStream, stdin: keyboard as unknown as NodeJS.ReadStream, stderr: errors as unknown as NodeJS.WriteStream, debug: true, exitOnCtrlC: false, patchConsole: false },
  );
  const frame = () => plain(errors.last === "" ? screen.last : `${screen.last}\n${errors.last}`);
  const sees = (text: string | RegExp, timeout = 3000) => vi.waitFor(() => {
    if (typeof text === "string") expect(frame()).toContain(text);
    else expect(frame()).toMatch(text);
  }, { timeout, interval: 5 });
  const missing = (text: string) => vi.waitFor(() => { expect(frame()).not.toContain(text); }, { timeout: 3000, interval: 5 });
  const settle = (pressed = "") => Effect.runPromise(Effect.sleep(pressed === keys.esc ? "60 millis" : "15 millis"));
  return {
    sim,
    world,
    engine,
    cell,
    pins,
    frame,
    sees,
    missing,
    quits: () => quits,
    press: async (...pressed: readonly string[]) => {
      for (const key of pressed) {
        keyboard.write(key);
        await settle(key);
      }
    },
    type: async (text: string) => {
      for (const letter of text) {
        keyboard.write(letter);
        await settle();
      }
    },
    time: async (duration: `${number} seconds` | `${number} minutes`) => {
      await engine.runPromise(TestClock.adjust(duration));
      await settle();
    },
    loops: () => engine.runFork(runLoops()),
    focusOn: async (text: string) => {
      keyboard.write(keys.home);
      await settle();
      for (let tries = 0; tries < 80; tries += 1) {
        const line = frame().split("\n").find((each) => each.startsWith("›"));
        if (line?.includes(text)) return;
        keyboard.write(keys.down);
        await settle();
      }
      throw new Error(`No row with ${text}:\n${frame()}`);
    },
    close: async () => {
      instance.unmount();
      await engine.dispose();
      await cell.dispose();
    },
  };
}
