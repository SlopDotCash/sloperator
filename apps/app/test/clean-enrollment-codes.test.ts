// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts enrollment-codes when cleaning a trace", () => {
  for (const line of ["value enrollment_code=hunter2secretvalue done", "value claim_code=hunter2secretvalue done", "value registration_code=hunter2secretvalue done", "value provisioning_code=hunter2secretvalue done", JSON.stringify({ "enrollment_code": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value enrollment_count=3 done")).toBe("value enrollment_count=3 done");
});
