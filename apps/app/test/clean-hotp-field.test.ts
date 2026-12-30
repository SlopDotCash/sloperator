// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts hotp-field when cleaning a trace", () => {
  for (const line of ["value hotp=hunter2secretvalue done", "value hotp_code=hunter2secretvalue done", "value user_hotp=hunter2secretvalue done", JSON.stringify({ "hotp": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value hotpath=/tmp/x done")).toBe("value hotpath=/tmp/x done");
});
