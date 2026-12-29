import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { readJsonRecord } from "../src/workspace.ts";

test("readJsonRecord parses a JSON file that starts with a UTF-8 BOM", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sloperator-workspace-"));
  try {
    const file = path.join(dir, "vibestack.json");
    fs.writeFileSync(file, "\uFEFF{\"name\":\"x\"}");
    expect(readJsonRecord(file)).toEqual({ name: "x" });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
