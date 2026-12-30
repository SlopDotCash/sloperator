// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts radiology-report when cleaning a trace", () => {
  for (const line of ["value radiology_report_record=hunter2secretvalue done", "value mri_scan_result=hunter2secretvalue done", "value ct_scan_result=hunter2secretvalue done", "value ultrasound_report_record=hunter2secretvalue done", "value radiologyReportRecord=hunter2secretvalue done", JSON.stringify({ "radiology_report_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value imaging_center_name=acme done")).toBe("value imaging_center_name=acme done");
});
