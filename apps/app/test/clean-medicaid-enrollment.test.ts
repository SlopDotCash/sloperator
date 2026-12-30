// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts medicaid-enrollment when cleaning a trace", () => {
  for (const line of ["value medicaid_enrollment_record=hunter2secretvalue done", "value medicare_enrollment_record=hunter2secretvalue done", "value chip_enrollment_record=hunter2secretvalue done", "value health_coverage_eligibility_record=hunter2secretvalue done", "value medicaidEnrollmentRecord=hunter2secretvalue done", JSON.stringify({ "medicaid_enrollment_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
