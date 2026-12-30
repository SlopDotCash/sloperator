// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts security-clearance when cleaning a trace", () => {
  for (const line of ["value security_clearance=hunter2secretvalue done", "value clearance_level=hunter2secretvalue done", "value security_clearance_level=hunter2secretvalue done", "value securityClearance=hunter2secretvalue done", JSON.stringify({ "security_clearance": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clearance_status=active done")).toBe("value clearance_status=active done");
});
