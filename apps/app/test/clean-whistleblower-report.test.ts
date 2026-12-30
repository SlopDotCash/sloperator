// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts whistleblower-report when cleaning a trace", () => {
  for (const line of ["value whistleblower_report_record=hunter2secretvalue done", "value internal_complaint_record=hunter2secretvalue done", "value hr_investigation_record=hunter2secretvalue done", "value workplace_grievance_record=hunter2secretvalue done", "value whistleblowerReportRecord=hunter2secretvalue done", JSON.stringify({ "whistleblower_report_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value company_name=acme done")).toBe("value company_name=acme done");
});
