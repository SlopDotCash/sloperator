// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts diabetes-insulin when cleaning a trace", () => {
  for (const line of ["value diabetes_management_record=hunter2secretvalue done", "value insulin_dose_record=hunter2secretvalue done", "value insulin_pump_record=hunter2secretvalue done", "value diabetic_care_record=hunter2secretvalue done", "value diabetesManagementRecord=hunter2secretvalue done", JSON.stringify({ "diabetes_management_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
