// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts alcohol-treatment when cleaning a trace", () => {
  for (const line of ["value alcohol_treatment_record=hunter2secretvalue done", "value detox_program_record=hunter2secretvalue done", "value sober_living_record=hunter2secretvalue done", "value recovery_meeting_attendance_record=hunter2secretvalue done", "value alcoholTreatmentRecord=hunter2secretvalue done", JSON.stringify({ "alcohol_treatment_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
