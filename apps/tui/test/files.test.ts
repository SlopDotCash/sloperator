import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Effect, Exit } from "effect";
import { expect, it } from "vitest";
import { filesIn } from "../src/files.ts";

it("refuses to list or remove through a symlink out of the data folder (spec/product/prd.md, symlink-safe file I/O)", async () => {
  const base = mkdtempSync(path.join(tmpdir(), "sloperator-files-"));
  try {
    const support = path.join(base, "support");
    const outside = path.join(base, "outside");
    const files = filesIn(support);
    await Effect.runPromise(files.write(path.join(support, "kept.txt"), "kept"));
    writeFileSync(path.join(base, "marker"), "x");
    mkdirSync(outside);
    writeFileSync(path.join(outside, "victim.txt"), "victim");
    symlinkSync(outside, path.join(support, "link"));

    const listed = await Effect.runPromiseExit(files.list(path.join(support, "link")));
    expect(Exit.isFailure(listed)).toBe(true);

    const removed = await Effect.runPromiseExit(files.remove(path.join(support, "link", "victim.txt")));
    expect(Exit.isFailure(removed)).toBe(true);
    expect(existsSync(path.join(outside, "victim.txt"))).toBe(true);

    // Ordinary listing, removing the link itself, and removing a real file still work.
    expect(await Effect.runPromise(files.list(support))).toContain("kept.txt");
    await Effect.runPromise(files.remove(path.join(support, "link")));
    expect(existsSync(path.join(outside, "victim.txt"))).toBe(true);
    await Effect.runPromise(files.remove(path.join(support, "kept.txt")));
    expect(existsSync(path.join(support, "kept.txt"))).toBe(false);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
