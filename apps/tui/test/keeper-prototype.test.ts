import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Effect } from "effect";
import { expect, it, vi } from "vitest";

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

const { privateFile } = await import("../src/keeper.ts");

it("privateFile recalls only names it kept, including prototype names", async () => {
  const vault = privateFile(mkdtempSync(path.join(tmpdir(), "sloperator-keeper-")));
  expect(await Effect.runPromise(vault.recall("toString"))).toBe("");
  expect(await Effect.runPromise(vault.recall("constructor"))).toBe("");
  await Effect.runPromise(vault.keep("__proto__", "kept-value"));
  expect(await Effect.runPromise(vault.recall("__proto__"))).toBe("kept-value");
  await Effect.runPromise(vault.keep("__proto__", ""));
  expect(await Effect.runPromise(vault.recall("__proto__"))).toBe("");
});
