// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts orthodontic-treatment when cleaning a trace", () => {
  for (const line of ["value orthodontic_treatment_record=hunter2secretvalue done", "value braces_treatment_record=hunter2secretvalue done", "value clear_aligner_treatment_record=hunter2secretvalue done", "value retainer_fitting_record=hunter2secretvalue done", "value orthodonticTreatmentRecord=hunter2secretvalue done", JSON.stringify({ "orthodontic_treatment_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
