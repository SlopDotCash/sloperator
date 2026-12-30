// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts insurance-policy when cleaning a trace", () => {
  for (const line of ["value insurance_policy_number=hunter2secretvalue done", "value auto_insurance_policy=hunter2secretvalue done", "value home_insurance_policy=hunter2secretvalue done", "value life_insurance_policy=hunter2secretvalue done", "value insurancePolicyNumber=hunter2secretvalue done", JSON.stringify({ "insurance_policy_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value insurance_provider=acme done")).toBe("value insurance_provider=acme done");
});
