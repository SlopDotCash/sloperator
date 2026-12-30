// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts medical-marijuana-card when cleaning a trace", () => {
  for (const line of ["value medical_marijuana_record=hunter2secretvalue done", "value marijuana_card_record=hunter2secretvalue done", "value cannabis_patient_record=hunter2secretvalue done", "value medical_cannabis_record=hunter2secretvalue done", "value medicalMarijuanaRecord=hunter2secretvalue done", JSON.stringify({ "medical_marijuana_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
