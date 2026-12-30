// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts more-credential-codes when cleaning a trace", () => {
  for (const line of ["value confirmation_code=hunter2secretvalue done", "value login_code=hunter2secretvalue done", "value invite_code=hunter2secretvalue done", "value invitation_code=hunter2secretvalue done", JSON.stringify({ "confirmation_code": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value login_count=3 done")).toBe("value login_count=3 done");
});
