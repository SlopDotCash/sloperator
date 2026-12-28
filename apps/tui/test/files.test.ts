// spec/tui/index.md, "Story: Run Sloperator in a terminal"
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Effect, Exit } from "effect";
import { expect, it } from "vitest";
import { filesIn } from "../src/files.ts";

it('Refuses to list or remove through a symlink out of the data folder, as read and write already do (spec/tui/index.md, "Story: Run Sloperator in a terminal")', async () => {
  const base = mkdtempSync(path.join(tmpdir(), "sloperator-files-"));
  try {
    const support = path.join(base, "support");
    const outside = path.join(base, "outside");
    mkdirSync(support);
    mkdirSync(outside);
    writeFileSync(path.join(outside, "victim.txt"), "keep me");
    writeFileSync(path.join(support, "own.txt"), "mine");
    symlinkSync(outside, path.join(support, "link"));
    const files = filesIn(support);

    const listed = await Effect.runPromiseExit(files.list(path.join(support, "link")));
    expect(Exit.isFailure(listed)).toBe(true);

    const removed = await Effect.runPromiseExit(files.remove(path.join(support, "link", "victim.txt")));
    expect(Exit.isFailure(removed)).toBe(true);
    expect(existsSync(path.join(outside, "victim.txt"))).toBe(true);

    await Effect.runPromise(files.remove(path.join(support, "link")));
    expect(existsSync(path.join(support, "link"))).toBe(false);
    expect(existsSync(path.join(outside, "victim.txt"))).toBe(true);

    expect(await Effect.runPromise(files.list(support))).toContain("own.txt");
    await Effect.runPromise(files.remove(path.join(support, "own.txt")));
    expect(existsSync(path.join(support, "own.txt"))).toBe(false);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
