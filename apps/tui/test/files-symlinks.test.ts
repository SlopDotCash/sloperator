// spec/tui/index.md, "Story: Keep my sign-ins safe on any machine"
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Effect } from "effect";
import { expect, it, vi } from "vitest";
import { filesIn } from "../src/files.ts";

vi.mock("@repo/app", () => ({
  HostFailed: class HostFailed extends Error {
    readonly what: string;
    readonly why: string;
    readonly reason: string;
    constructor(fields: { what: string; why: string; reason: string }) {
      super(fields.why);
      this.what = fields.what;
      this.why = fields.why;
      this.reason = fields.reason;
    }
  },
}));

it("remove and list refuse to traverse a symlinked subfolder of the support folder", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sloperator-files-"));
  try {
    const support = path.join(root, "support");
    const outside = path.join(root, "outside");
    fs.mkdirSync(support);
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, "secret.txt"), "keep me");
    fs.writeFileSync(path.join(support, "own.txt"), "mine");
    fs.symlinkSync(outside, path.join(support, "link"));
    const files = filesIn(support);

    const removed = await Effect.runPromiseExit(files.remove(path.join(support, "link", "secret.txt")));
    expect(removed._tag).toBe("Failure");
    expect(fs.readFileSync(path.join(outside, "secret.txt"), "utf8")).toBe("keep me");

    const listed = await Effect.runPromiseExit(files.list(path.join(support, "link")));
    expect(listed._tag).toBe("Failure");

    expect(await Effect.runPromise(files.list(support))).toEqual(["link", "own.txt"]);
    await Effect.runPromise(files.remove(path.join(support, "own.txt")));
    expect(fs.existsSync(path.join(support, "own.txt"))).toBe(false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
