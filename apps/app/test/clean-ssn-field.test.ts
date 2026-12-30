// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts ssn-field when cleaning a trace", () => {
  for (const line of ["value ssn=hunter2secretvalue done", "value social_security_number=hunter2secretvalue done", "value user_ssn=hunter2secretvalue done", JSON.stringify({ "ssn": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value ssn_count=3 done")).toBe("value ssn_count=3 done");
});
