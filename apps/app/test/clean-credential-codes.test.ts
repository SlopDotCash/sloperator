// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts credential-codes when cleaning a trace", () => {
  for (const line of ["value security_code=hunter2secretvalue done", "value verification_code=hunter2secretvalue done", "value recovery_code=hunter2secretvalue done", "value backup_codes=hunter2secretvalue done", "value mfa_code=hunter2secretvalue done", "value access_code=hunter2secretvalue done", "value reset_code=hunter2secretvalue done", "value activation_code=hunter2secretvalue done", "value device_code=hunter2secretvalue done", "value pairing_code=hunter2secretvalue done", JSON.stringify({ "security_code": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value sort_code=123456 done")).toBe("value sort_code=123456 done");
});
