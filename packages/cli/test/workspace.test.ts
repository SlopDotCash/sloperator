import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { findBin, resolveBinCommand } from "../src/workspace.ts";

test.skipIf(process.platform === "win32")("a non-executable .bin shim does not shadow a working one further up", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cli-workspace-"));
  try {
    const nested = path.join(root, "apps", "app");
    const stale = path.join(nested, "node_modules", ".bin", "alchemy");
    const working = path.join(root, "node_modules", ".bin", "alchemy");
    fs.mkdirSync(path.dirname(stale), { recursive: true });
    fs.mkdirSync(path.dirname(working), { recursive: true });
    // A leftover shim that lost its executable bit (or was truncated by a
    // failed install) cannot be spawned, so the search must continue.
    fs.writeFileSync(stale, "#!/bin/sh\n", { mode: 0o644 });
    fs.writeFileSync(working, "#!/bin/sh\n", { mode: 0o755 });
    expect(findBin(nested, "alchemy")).toBe(working);
    expect(resolveBinCommand(nested, "alchemy")).toEqual({ command: working, prefixArgs: [] });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
