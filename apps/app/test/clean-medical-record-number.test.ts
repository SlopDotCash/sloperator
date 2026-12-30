// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts medical-record-number when cleaning a trace", () => {
  for (const line of ["value medical_record_number=hunter2secretvalue done", "value medical_record_no=hunter2secretvalue done", "value mrn=hunter2secretvalue done", "value patient_record_number=hunter2secretvalue done", "value medicalRecordNumber=hunter2secretvalue done", JSON.stringify({ "medical_record_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value medical_record_count=3 done")).toBe("value medical_record_count=3 done");
});
