// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts welfare-benefit when cleaning a trace", () => {
  for (const line of ["value welfare_benefit_amount=hunter2secretvalue done", "value food_stamp_balance=hunter2secretvalue done", "value unemployment_benefit_amount=hunter2secretvalue done", "value public_assistance_record=hunter2secretvalue done", "value welfareBenefitAmount=hunter2secretvalue done", JSON.stringify({ "welfare_benefit_amount": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
