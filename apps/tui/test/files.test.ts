// spec/tui/index.md, "Story: Run Sloperator in a terminal"
import path from "node:path";
import { expect, it } from "vitest";
import { inside } from "../src/files.ts";

it("keeps a file whose name merely starts with two dots inside the data folder", () => {
  const root = path.join(path.sep, "data", "support");
  expect(inside(root, path.join(root, "..hidden", "file.txt"))).toBe(path.join(root, "..hidden", "file.txt"));
  expect(inside(root, path.join(root, "..", "outside.txt"))).not.toBeTypeOf("string");
  expect(inside(root, path.join(path.sep, "data", "support-other", "file.txt"))).not.toBeTypeOf("string");
});
