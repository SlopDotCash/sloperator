// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts pathology-biopsy when cleaning a trace", () => {
  for (const line of ["value pathology_report_record=hunter2secretvalue done", "value biopsy_result_record=hunter2secretvalue done", "value cytology_report_record=hunter2secretvalue done", "value histopathology_record=hunter2secretvalue done", "value pathologyReportRecord=hunter2secretvalue done", JSON.stringify({ "pathology_report_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value lab_name=acme done")).toBe("value lab_name=acme done");
});
