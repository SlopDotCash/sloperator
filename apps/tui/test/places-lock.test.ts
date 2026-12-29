import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { holdFolder } from "../src/places.ts";

it("a lock naming a live process without a start stamp is not taken over", async () => {
  const support = mkdtempSync(path.join(tmpdir(), "sloperator-lock-"));
  const holder = spawn(process.execPath, ["-e", "setTimeout(() => undefined, 5000)"], { stdio: "ignore" });
  try {
    await new Promise((done) => holder.once("spawn", done));
    writeFileSync(path.join(support, "terminal.lock"), `${holder.pid}\n`);
    const held = holdFolder(support);
    expect(held.held).toBe(false);
    expect(held.held === false && held.holder).toBe(holder.pid);
  } finally {
    holder.kill("SIGKILL");
  }
});
