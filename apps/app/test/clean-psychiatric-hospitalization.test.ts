// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts psychiatric-hospitalization when cleaning a trace", () => {
  for (const line of ["value psychiatric_hospitalization_record=hunter2secretvalue done", "value involuntary_commitment_record=hunter2secretvalue done", "value psychiatric_hold_record=hunter2secretvalue done", "value inpatient_psychiatry_record=hunter2secretvalue done", "value psychiatricHospitalizationRecord=hunter2secretvalue done", JSON.stringify({ "psychiatric_hospitalization_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value hospital_name=acme done")).toBe("value hospital_name=acme done");
});
