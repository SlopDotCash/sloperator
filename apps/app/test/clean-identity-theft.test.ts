// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts identity-theft when cleaning a trace", () => {
  for (const line of ["value identity_theft_report_record=hunter2secretvalue done", "value credit_freeze_record=hunter2secretvalue done", "value fraud_alert_record=hunter2secretvalue done", "value credit_monitoring_record=hunter2secretvalue done", "value identityTheftReportRecord=hunter2secretvalue done", JSON.stringify({ "identity_theft_report_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
