// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts epilepsy-treatment when cleaning a trace", () => {
  for (const line of ["value epilepsy_treatment_record=hunter2secretvalue done", "value seizure_log_record=hunter2secretvalue done", "value eeg_monitoring_record=hunter2secretvalue done", "value anticonvulsant_record=hunter2secretvalue done", "value epilepsyTreatmentRecord=hunter2secretvalue done", JSON.stringify({ "epilepsy_treatment_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
