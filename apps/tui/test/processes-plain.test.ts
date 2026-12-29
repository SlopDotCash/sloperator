import { expect, it, vi } from "vitest";
import { plain } from "../src/processes.ts";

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

it("plain strips C1 control characters from process output, like the desktop host", () => {
  expect(plain("a\u009b31mb\u0085c\u009dd")).toBe("a31mbcd");
  expect(plain("\u001b[32mhello\u001b[0m\tworld")).toBe("hello\tworld");
});
