// spec/app/maintainer/index.md, "Story: See that it is running"
import { expect, it } from "vitest";
import { appended, lineLimit, worldOver } from "../src/world.ts";

it("does not cut a surrogate pair when capping a log line", () => {
  const held = new Map<string, string>();
  const storage: Storage = {
    get length() { return held.size; },
    clear: () => held.clear(),
    getItem: (key) => held.get(key) ?? null,
    key: (index) => [...held.keys()][index] ?? null,
    removeItem: (key) => { held.delete(key); },
    setItem: (key, value) => { held.set(key, value); },
  };
  const directory = worldOver(storage).directory.get();
  const text = `${"a".repeat(lineLimit - 1)}😀${"b".repeat(10)}`;
  const next = appended(directory, "app", { at: 1, text, tone: "Plain" });
  const capped = next.logs.app?.at(-1)?.text ?? "";
  expect(capped).toBe(`${"a".repeat(lineLimit - 1)}…`);
  expect(capped.isWellFormed()).toBe(true);
});
