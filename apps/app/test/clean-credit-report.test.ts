// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts credit-report when cleaning a trace", () => {
  for (const line of ["value credit_report_record=hunter2secretvalue done", "value credit_history_record=hunter2secretvalue done", "value credit_limit_amount=hunter2secretvalue done", "value credit_utilization_rate=hunter2secretvalue done", "value creditReportRecord=hunter2secretvalue done", JSON.stringify({ "credit_report_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value credit_bureau_name=acme done")).toBe("value credit_bureau_name=acme done");
});
