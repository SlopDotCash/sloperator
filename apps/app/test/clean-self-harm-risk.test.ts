// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts self-harm-risk when cleaning a trace", () => {
  for (const line of ["value self_harm_risk_record=hunter2secretvalue done", "value suicide_risk_assessment_record=hunter2secretvalue done", "value crisis_intervention_record=hunter2secretvalue done", "value crisis_safety_plan_record=hunter2secretvalue done", "value selfHarmRiskRecord=hunter2secretvalue done", JSON.stringify({ "self_harm_risk_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
