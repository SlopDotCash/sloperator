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

it("typed output keeps a multi-byte character split across chunks", async () => {
  const heard: string[] = [];
  const script = "const b=Buffer.from('héllo\\n','utf8');process.stdout.write(b.subarray(0,2));setTimeout(()=>process.stdout.write(b.subarray(2)),60);";
  const running = started({ file: process.execPath, args: ["-e", script], env: {}, typed: true, heardOut: (line) => heard.push(line) });
  await running.exited;
  await running.drained;
  await stopped(running);
  expect(heard).toEqual(["héllo"]);
  expect(running.out.text()).toBe("héllo\n");
});
