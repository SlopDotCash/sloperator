// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts medical-diagnosis when cleaning a trace", () => {
  for (const line of ["value medical_diagnosis=hunter2secretvalue done", "value diagnosis_code=hunter2secretvalue done", "value health_condition=hunter2secretvalue done", "value diagnosis=hunter2secretvalue done", "value medicalDiagnosis=hunter2secretvalue done", JSON.stringify({ "medical_diagnosis": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
