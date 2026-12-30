// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts mammography-screening when cleaning a trace", () => {
  for (const line of ["value mammogram_screening_record=hunter2secretvalue done", "value colonoscopy_screening_record=hunter2secretvalue done", "value endoscopy_procedure_record=hunter2secretvalue done", "value cervical_screening_record=hunter2secretvalue done", "value mammogramScreeningRecord=hunter2secretvalue done", JSON.stringify({ "mammogram_screening_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
