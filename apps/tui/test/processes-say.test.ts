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

const { started, stopped } = await import("../src/processes.ts");

it("say reports success when stdin applies backpressure to a large write", async () => {
  const running = started({ file: process.execPath, args: ["-e", "setTimeout(() => undefined, 5000)"], env: {}, keepOpen: true });
  await running.spawned;
  expect(running.say("x".repeat(1024 * 1024))).toBe(true);
  expect(running.alive()).toBe(true);
  await stopped(running);
});
