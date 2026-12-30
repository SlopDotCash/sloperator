// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts hepatitis-treatment when cleaning a trace", () => {
  for (const line of ["value hepatitis_treatment_record=hunter2secretvalue done", "value hepatitis_c_record=hunter2secretvalue done", "value liver_disease_record=hunter2secretvalue done", "value antiviral_treatment_record=hunter2secretvalue done", "value hepatitisTreatmentRecord=hunter2secretvalue done", JSON.stringify({ "hepatitis_treatment_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
