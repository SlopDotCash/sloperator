// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts ptsd-brain-injury when cleaning a trace", () => {
  for (const line of ["value ptsd_treatment_record=hunter2secretvalue done", "value traumatic_brain_injury_record=hunter2secretvalue done", "value spinal_cord_injury_record=hunter2secretvalue done", "value burn_rehabilitation_record=hunter2secretvalue done", "value ptsdTreatmentRecord=hunter2secretvalue done", JSON.stringify({ "ptsd_treatment_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
