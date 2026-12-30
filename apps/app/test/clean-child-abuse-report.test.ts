// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts child-abuse-report when cleaning a trace", () => {
  for (const line of ["value child_abuse_report_record=hunter2secretvalue done", "value child_neglect_report_record=hunter2secretvalue done", "value elder_abuse_report_record=hunter2secretvalue done", "value abuse_investigation_record=hunter2secretvalue done", "value childAbuseReportRecord=hunter2secretvalue done", JSON.stringify({ "child_abuse_report_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
