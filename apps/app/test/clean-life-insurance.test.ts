// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts life-insurance when cleaning a trace", () => {
  for (const line of ["value life_insurance_policy_record=hunter2secretvalue done", "value life_insurance_beneficiary_record=hunter2secretvalue done", "value death_benefit_amount=hunter2secretvalue done", "value annuity_policy_record=hunter2secretvalue done", "value lifeInsurancePolicyRecord=hunter2secretvalue done", JSON.stringify({ "life_insurance_policy_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value insurer_name=acme done")).toBe("value insurer_name=acme done");
});
