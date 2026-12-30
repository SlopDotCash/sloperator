// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts health-insurance-member when cleaning a trace", () => {
  for (const line of ["value health_insurance_member_id=hunter2secretvalue done", "value insurance_member_id=hunter2secretvalue done", "value insurance_policy_number=hunter2secretvalue done", "value subscriber_id=hunter2secretvalue done", "value healthInsuranceMemberId=hunter2secretvalue done", JSON.stringify({ "health_insurance_member_id": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value insurance_provider=acme done")).toBe("value insurance_provider=acme done");
});
